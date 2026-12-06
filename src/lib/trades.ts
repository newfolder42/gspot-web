// Server-only: the trade window, trades, requests and their review. Not a "use server"
// module — everything here takes an explicit userId, which must never come from a client.
import { randomInt } from 'crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { query, withTransaction } from '@/lib/db';
import { schedulePresence, type SchedulePeriod } from '@/lib/characterSchedule';
import { grantCurrency, lockWalletRows, spendCurrency } from '@/lib/currencies';
import { eventBus } from '@/lib/eventBus';
import { haversineMeters } from '@/lib/gpsPhotoGuessScore';
import { addToBag, type RunQuery } from '@/lib/inventory';
import { logerror, loginfo } from '@/lib/logger';
import { evaluateOffer, MAX_TRADE_QUANTITY, refusalFor, type OfferState } from '@/lib/tradeRules';
import { isLivePendingSql, waitingCurrencyCte, waitingUnitsCte } from '@/lib/tradeSql';
import type { ItemQuality } from '@/types/item';
import type { TradeCompletedEvent } from '@/types/events/trade-completed';
import type { TradeRequestedEvent } from '@/types/events/trade-requested';
import type { TradeReviewedEvent } from '@/types/events/trade-reviewed';
import {
  TRADE_REJECT_REASON_MAX,
  TRADE_REQUEST_HOURS,
  type ReviewDecision,
  type ReviewRefusal,
  type ReviewResult,
  type TradeCurrencyLineType,
  type TradeLimitPeriod,
  type TradeLineType,
  type TradeListsType,
  type TradeOfferType,
  type TradeRecordType,
  type TradeRefusal,
  type TradeRequest,
  type TradeResult,
  type TradeWindowType,
} from '@/types/trade';

/** How many of a user's own trades the history shows. */
const HISTORY_LIMIT = 50;

// An offer's own conditions: switched on and, on the Tbilisi calendar, within its dates.
const OFFER_IS_OPEN_SQL = `o.status = 'active'
  and (o.starts_on is null or o.starts_on <= (now() at time zone 'Asia/Tbilisi')::date)
  and (o.ends_on is null or o.ends_on >= (now() at time zone 'Asia/Tbilisi')::date)`;

// When the current limit period began: Tbilisi midnight, this Monday, or the beginning of time.
const PERIOD_START_SQL = `case o.limit_period
  when 'day' then date_trunc('day', now() at time zone 'Asia/Tbilisi') at time zone 'Asia/Tbilisi'
  when 'week' then date_trunc('week', now() at time zone 'Asia/Tbilisi') at time zone 'Asia/Tbilisi'
  else '-infinity'::timestamptz
end`;

// Exchanges that count against a user's limit: done ones, and requests still waiting.
const COUNTS_FOR_LIMIT_SQL = `(t.status = 'completed' or ${isLivePendingSql('t')})
  and t.created_at >= ${PERIOD_START_SQL}`;

const OFFER_COLUMNS = `o.id, o.title, o.mode, o.real_reward, o.real_cost, o.xp_reward, o.stock_total, o.stock_used,
  o.per_user_limit, o.limit_period, to_char(o.ends_on, 'YYYY-MM-DD') as ends_on,
  (select coalesce(sum(p.quantity), 0)::int from trades p
    where p.offer_id = o.id and ${isLivePendingSql('p')}) as waiting_units`;

type LineRow = {
  offerId: number;
  side: 'cost' | 'reward';
  itemId: number;
  quantity: number;
  line: TradeLineType;
  tradable: boolean;
  active: boolean;
  /** what the bag holds, requests aside */
  held: number;
  /** units of this item the user's waiting requests will bring */
  incoming: number;
  lifetimeCount: number;
  lifetimeLimit: number | null;
};

/** The lines of some offers, each with its item and the viewer's standing with it. */
async function getLines(run: RunQuery, offerIds: number[], userId: number): Promise<LineRow[]> {
  const res = await run(
    `with ${waitingUnitsCte('$2')}
     select l.offer_id, l.side, l.item_id, l.quantity,
            i.alias, i.name, i.description, i.icon_url, i.quality, i.stackable,
            i.tradable, i.status as item_status, i.lifetime_limit,
            coalesce(ui.count, 0) as held, coalesce(ui.lifetime_count, 0) as lifetime_count,
            coalesce(aside.units, 0) as reserved, coalesce(coming.units, 0) as incoming
     from trade_offer_lines l
     join items i on i.id = l.item_id
     left join user_items ui on ui.item_id = l.item_id and ui.user_id = $2
     left join waiting aside on aside.side = 'cost' and aside.item_id = l.item_id
     left join waiting coming on coming.side = 'reward' and coming.item_id = l.item_id
     where l.offer_id = any($1::int[])
     order by l.offer_id, l.sort_order, l.id`,
    [offerIds, userId]
  );

  return res.rows.map((r: any) => {
    const held = Number(r.held);
    const reserved = Math.min(held, Number(r.reserved));
    return {
      offerId: Number(r.offer_id),
      side: r.side,
      itemId: Number(r.item_id),
      quantity: Number(r.quantity),
      line: {
        item: {
          alias: r.alias,
          name: r.name,
          description: r.description ?? null,
          iconUrl: r.icon_url ?? null,
          quality: (r.quality ?? 'common') as ItemQuality,
          stackable: Boolean(r.stackable),
        },
        quantity: Number(r.quantity),
        held: held - reserved,
        reserved,
      },
      tradable: Boolean(r.tradable),
      active: r.item_status === 'active',
      held,
      incoming: Number(r.incoming),
      lifetimeCount: Number(r.lifetime_count),
      lifetimeLimit: r.lifetime_limit === null ? null : Number(r.lifetime_limit),
    };
  });
}

type CurrencyLineRow = {
  offerId: number;
  side: 'cost' | 'reward';
  currencyId: number;
  amount: number;
  line: TradeCurrencyLineType;
  active: boolean;
};

/** The currency lines of some offers, each with the viewer's balance in it. */
async function getCurrencyLines(run: RunQuery, offerIds: number[], userId: number): Promise<CurrencyLineRow[]> {
  const res = await run(
    `with ${waitingCurrencyCte('$2')}
     select l.offer_id, l.side, l.currency_id, l.amount, c.alias, c.name, c.icon_url,
            c.status as currency_status,
            coalesce(uc.amount, 0) as held, coalesce(w.units, 0) as reserved
     from trade_offer_currency_lines l
     join currencies c on c.id = l.currency_id
     left join user_currencies uc on uc.currency_id = l.currency_id and uc.user_id = $2
     left join waiting_currency w on w.currency_id = l.currency_id
     where l.offer_id = any($1::int[])
     order by l.offer_id, l.sort_order, l.id`,
    [offerIds, userId]
  );

  return res.rows.map((r: any) => {
    const held = Number(r.held);
    const reserved = Math.min(held, Number(r.reserved));
    return {
      offerId: Number(r.offer_id),
      side: r.side,
      currencyId: Number(r.currency_id),
      amount: Number(r.amount),
      line: {
        currency: { alias: r.alias, name: r.name, iconUrl: r.icon_url ?? null },
        amount: Number(r.amount),
        held: held - reserved,
        reserved,
      },
      active: r.currency_status === 'active',
    };
  });
}

/** What `tradeRules` needs to know about one offer for one user. */
function offerState(offer: any, lines: LineRow[], currencyLines: CurrencyLineRow[], usedByUser: number): OfferState {
  return {
    currencyCosts: currencyLines
      .filter((l) => l.side === 'cost')
      .map((l) => ({ amount: l.amount, held: l.line.held, active: l.active })),
    currencyRewards: currencyLines.filter((l) => l.side === 'reward').map((l) => ({ active: l.active })),
    xpReward: Number(offer.xp_reward),
    hasRealCost: offer.real_cost !== null,
    costs: lines
      .filter((l) => l.side === 'cost')
      .map((l) => ({ quantity: l.quantity, held: l.line.held, tradable: l.tradable })),
    rewards: lines
      .filter((l) => l.side === 'reward')
      .map((l) => ({
        quantity: l.quantity,
        active: l.active,
        stackable: l.line.item.stackable,
        held: l.held + l.incoming,
        lifetimeCount: l.lifetimeCount + l.incoming,
        lifetimeLimit: l.lifetimeLimit,
      })),
    hasRealReward: offer.real_reward !== null,
    stockRemaining:
      offer.stock_total === null
        ? null
        : Math.max(0, Number(offer.stock_total) - Number(offer.stock_used) - Number(offer.waiting_units)),
    userRemaining:
      offer.per_user_limit === null ? null : Math.max(0, Number(offer.per_user_limit) - usedByUser),
  };
}

// ---------------------------------------------------------------------------------------
// Reading trades and requests

/** One side of a trade's stored terms, with each item as it looks today. */
const termLinesSql = (side: 'costs' | 'rewards') => `coalesce((
  select json_agg(json_build_object(
           'quantity', (l.value->>'quantity')::int,
           'item', json_build_object(
             'alias', coalesce(i.alias, l.value->>'alias'),
             'name', coalesce(i.name, l.value->>'name'),
             'description', i.description,
             'iconUrl', i.icon_url,
             'quality', coalesce(i.quality, 'common'),
             'stackable', coalesce(i.stackable, true)
           )
         ) order by l.ord)
  from jsonb_array_elements(t.terms->'${side}') with ordinality as l(value, ord)
  left join items i on i.id = (l.value->>'itemId')::int
), '[]'::json)`;

/** One side of a trade's stored currency terms, each currency as it looks today. */
const termCurrenciesSql = (side: 'costs' | 'rewards') => `coalesce((
  select json_agg(json_build_object(
           'amount', (l.value->>'amount')::int,
           'currency', json_build_object(
             'alias', coalesce(c.alias, l.value->>'alias'),
             'name', coalesce(c.name, l.value->>'name'),
             'iconUrl', c.icon_url
           )
         ) order by l.ord)
  from jsonb_array_elements(t.terms->'currencies'->'${side}') with ordinality as l(value, ord)
  left join currencies c on c.id = (l.value->>'currencyId')::int
), '[]'::json)`;

/**
 * Whether a user may decide on a request: an active member of its zone who is its owner or
 * admin, or is on the character's approver list — and is not the one asking.
 */
const canReviewSql = (t: string, userParam: string) => `(${t}.user_id <> ${userParam} and exists (
  select 1 from zone_members m
  where m.zone_id = ${t}.zone_id and m.user_id = ${userParam} and m.status = 'active'
    and (m.role in ('owner', 'admin') or exists (
      select 1 from character_approvers a
      where a.character_id = ${t}.character_id and a.user_id = m.user_id
    ))
))`;

/** `tail` is the where, order and limit; it and `params` are this module's own, never input. */
async function selectRecords(tail: string, params: unknown[]): Promise<TradeRecordType[]> {
  const res = await query(
    `select t.id, t.quantity, t.created_at, t.expires_at, t.reject_reason,
            case when t.status = 'pending' and t.expires_at <= now() then 'expired' else t.status end as status,
            case when ${isLivePendingSql('t')} then t.code end as code,
            t.terms->>'real' as real_reward, t.terms->>'realCost' as real_cost,
            coalesce((t.terms->>'xp')::int, 0) as xp_reward, u.alias as user_alias,
            zc.name as character_name, z.name as zone_name,
            ${termLinesSql('costs')} as costs,
            ${termLinesSql('rewards')} as rewards,
            ${termCurrenciesSql('costs')} as currency_costs,
            ${termCurrenciesSql('rewards')} as currency_rewards
     from trades t
     join users u on u.id = t.user_id
     left join zone_quest_characters zc on zc.id = t.character_id
     left join zones z on z.id = t.zone_id
     ${tail}`,
    params
  );

  return res.rows.map((r: any) => ({
    id: Number(r.id),
    status: r.status,
    quantity: Number(r.quantity),
    createdAt: new Date(r.created_at).toISOString(),
    expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
    code: r.code ?? null,
    rejectReason: r.reject_reason ?? null,
    characterName: r.character_name ?? null,
    zoneName: r.zone_name ?? null,
    userAlias: r.user_alias,
    costs: r.costs,
    rewards: r.rewards,
    currencyCosts: r.currency_costs,
    currencyRewards: r.currency_rewards,
    xpReward: Number(r.xp_reward),
    realReward: r.real_reward ?? null,
    realCost: r.real_cost ?? null,
  }));
}

/**
 * The viewer's own trades, newest first, and the requests waiting for their decision, oldest
 * first. Throws when the lookup fails.
 */
export async function getTradeLists(userId: number): Promise<TradeListsType> {
  const [mine, approvals, approver] = await Promise.all([
    selectRecords(`where t.user_id = $1 order by t.created_at desc, t.id desc limit ${HISTORY_LIMIT}`, [
      userId,
    ]),
    selectRecords(
      `where ${isLivePendingSql('t')} and ${canReviewSql('t', '$1')} order by t.created_at, t.id`,
      [userId]
    ),
    query(
      `select exists (
         select 1 from character_approvers a
         join zone_quest_characters zc on zc.id = a.character_id
         join zone_members m on m.zone_id = zc.zone_id and m.user_id = a.user_id and m.status = 'active'
         where a.user_id = $1
       ) or exists (
         select 1 from zone_members m
         join zone_quest_characters zc on zc.zone_id = m.zone_id
         join trade_offers o on o.character_id = zc.id and o.mode = 'manual'
         where m.user_id = $1 and m.status = 'active' and m.role in ('owner', 'admin')
       ) as is_approver`,
      [userId]
    ),
  ]);

  return { mine, approvals, canApprove: approvals.length > 0 || Boolean(approver.rows[0]?.is_approver) };
}

/**
 * A character's trade window for one user, or null when they cannot see the character (it does
 * not exist, its zone is not active, or the zone is private and they are not in it). Whether
 * the character is out right now, and whether the user is close enough, is asked at the trade
 * itself. Throws when the lookup fails, so a failure is never shown as an empty shop.
 */
export async function getTradeWindow(userId: number, characterId: number): Promise<TradeWindowType | null> {
  const characterRes = await query(
    `select zc.id, zc.name, zc.avatar_url, z.id as zone_id, z.slug as zone_slug, z.name as zone_name,
            z.join_policy, m.status as member_status
     from zone_quest_characters zc
     join zones z on z.id = zc.zone_id
     left join zone_members m on m.zone_id = z.id and m.user_id = $2
     where zc.id = $1 and z.state = 'active'
       and (z.visibility = 'public' or m.status = 'active')`,
    [characterId, userId]
  );
  const character = characterRes.rows[0];
  if (!character) return null;

  const [offersRes, requests] = await Promise.all([
    query(
      `select ${OFFER_COLUMNS},
              (select coalesce(sum(t.quantity), 0)::int from trades t
                where t.offer_id = o.id and t.user_id = $2 and ${COUNTS_FOR_LIMIT_SQL}) as used_by_user
       from trade_offers o
       where o.character_id = $1 and ${OFFER_IS_OPEN_SQL}
       order by o.sort_order, o.id`,
      [characterId, userId]
    ),
    selectRecords(
      `where t.character_id = $1 and t.user_id = $2 and ${isLivePendingSql('t')}
       order by t.created_at desc, t.id desc`,
      [characterId, userId]
    ),
  ]);

  const offerIds = offersRes.rows.map((o: any) => Number(o.id));
  const [lines, currencyLines] = offerIds.length
    ? await Promise.all([getLines(query, offerIds, userId), getCurrencyLines(query, offerIds, userId)])
    : [[], []];

  const offers = offersRes.rows.flatMap((o: any): TradeOfferType[] => {
    const own = lines.filter((l) => l.offerId === Number(o.id));
    const ownCurrencies = currencyLines.filter((l) => l.offerId === Number(o.id));
    const state = offerState(o, own, ownCurrencies, Number(o.used_by_user));
    const { maxQuantity, block } = evaluateOffer(state);
    // a half-built or broken offer is the curator's business, not a row in the shop
    if (block === 'unavailable') return [];

    return [
      {
        id: Number(o.id),
        title: o.title ?? null,
        mode: o.mode,
        costs: own.filter((l) => l.side === 'cost').map((l) => l.line),
        rewards: own.filter((l) => l.side === 'reward').map((l) => l.line),
        currencyCosts: ownCurrencies.filter((l) => l.side === 'cost').map((l) => l.line),
        currencyRewards: ownCurrencies.filter((l) => l.side === 'reward').map((l) => l.line),
        xpReward: Number(o.xp_reward),
        realReward: o.real_reward ?? null,
        realCost: o.real_cost ?? null,
        stockRemaining: state.stockRemaining,
        limit:
          state.userRemaining === null
            ? null
            : {
                max: Number(o.per_user_limit),
                period: o.limit_period as TradeLimitPeriod,
                remaining: state.userRemaining,
              },
        endsOn: o.ends_on ?? null,
        maxQuantity,
        block,
      },
    ];
  });

  return {
    character: {
      id: Number(character.id),
      name: character.name,
      avatarUrl: character.avatar_url ?? null,
      zoneId: Number(character.zone_id),
      zoneSlug: character.zone_slug,
      zoneName: character.zone_name,
    },
    membership: { status: character.member_status ?? null, joinPolicy: character.join_policy },
    offers,
    requests,
  };
}

// ---------------------------------------------------------------------------------------
// Trading

/** A `TradeRequest` as it arrives from outside, from the web action and the API alike. */
export const TradeRequestSchema = z.object({
  offerId: z.number().int().positive(),
  locationId: z.number().int().positive(),
  quantity: z.number().int().min(1).max(MAX_TRADE_QUANTITY),
  requestKey: z.uuid(),
  position: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracy: z.number().nonnegative().nullish(),
    mocked: z.boolean().optional(),
  }),
});

/** Thrown inside the transaction: nothing of a refused trade may stay written. */
class Refused extends Error {
  constructor(readonly reason: TradeRefusal) {
    super(reason);
  }
}

/** One trade at a time per user, held until the transaction ends. */
async function lockUserTrades(client: PoolClient, userId: number): Promise<void> {
  await client.query(`select pg_advisory_xact_lock(hashtext('gspot:trade'), $1::int)`, [userId]);
}

/**
 * Locks an offer, queueing everyone after the same stock. A statement of its own: what is read
 * after it sees everything the earlier holders of the lock wrote, requests included.
 */
async function lockOffer(client: PoolClient, offerId: number): Promise<void> {
  await client.query(`select 1 from trade_offers where id = $1 for update`, [offerId]);
}

/** Holds the user's bag rows still between reading them and writing them. */
async function lockBagRows(client: PoolClient, userId: number, itemIds: number[]): Promise<void> {
  await client.query(
    `select 1 from user_items where user_id = $1 and item_id = any($2::int[]) order by item_id for update`,
    [userId, itemIds]
  );
}

/** Takes the price out of a bag. An emptied row stays, at 0: it remembers the item was had. */
async function takeFromBag(client: PoolClient, userId: number, itemId: number, units: number): Promise<boolean> {
  const taken = await client.query(
    `update user_items set count = count - $3
     where user_id = $1 and item_id = $2 and count >= $3`,
    [userId, itemId, units]
  );
  return taken.rowCount === 1;
}

/** A four-digit code no other waiting request is using. */
async function newTradeCode(client: PoolClient): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = String(randomInt(0, 10_000)).padStart(4, '0');
    const taken = await client.query(`select 1 from trades where status = 'pending' and code = $1`, [code]);
    if ((taken.rowCount ?? 0) === 0) return code;
  }
  throw new Error('no free trade code');
}

type Outcome = {
  tradeId: number;
  offerId: number;
  /** set while the trade waits for an approver */
  pending: { code: string; expiresAt: string } | null;
  /** false when an earlier request with the same key had already done this */
  fresh: boolean;
};

/** The trade itself, over locked rows. */
async function runTrade(
  client: PoolClient,
  userId: number,
  clientKind: 'android' | 'web',
  request: TradeRequest
): Promise<Outcome> {
  const { offerId, locationId, quantity, requestKey, position } = request;
  const run: RunQuery = (text, params) => client.query(text, params);

  // Two taps cannot spend the same items, and the repeat of a request waits for the first to
  // finish and then finds its row.
  await lockUserTrades(client, userId);

  const repeat = await client.query(
    `select id, offer_id, status, code, expires_at from trades where user_id = $1 and request_key = $2`,
    [userId, requestKey]
  );
  const earlier = repeat.rows[0];
  if (earlier) {
    if (earlier.status !== 'pending' && earlier.status !== 'completed') throw new Refused('unavailable');
    return {
      tradeId: Number(earlier.id),
      offerId,
      pending:
        earlier.status === 'pending'
          ? { code: earlier.code, expiresAt: new Date(earlier.expires_at).toISOString() }
          : null,
      fresh: false,
    };
  }

  // first come, first served
  await lockOffer(client, offerId);
  const offerRes = await client.query(
    `select ${OFFER_COLUMNS}, o.character_id, z.id as zone_id
     from trade_offers o
     join zone_quest_characters zc on zc.id = o.character_id
     join zones z on z.id = zc.zone_id
     where o.id = $1 and z.state = 'active' and ${OFFER_IS_OPEN_SQL}`,
    [offerId]
  );
  const offer = offerRes.rows[0];
  if (!offer) throw new Refused('unavailable');

  const member = await client.query(
    `select 1 from zone_members where zone_id = $1 and user_id = $2 and status = 'active'`,
    [offer.zone_id, userId]
  );
  if ((member.rowCount ?? 0) === 0) throw new Refused('not_member');

  const locationRes = await client.query(
    `select l.latitude, l.longitude, l.range_m,
            coalesce((
              select json_agg(json_build_object(
                       'startsOn', to_char(p.starts_on, 'YYYY-MM-DD'),
                       'endsOn', to_char(p.ends_on, 'YYYY-MM-DD'),
                       'weekdays', p.weekdays,
                       'fromTime', to_char(p.from_time, 'HH24:MI'),
                       'toTime', to_char(p.to_time, 'HH24:MI')
                     ))
              from character_location_periods p
              where p.location_id = l.id
            ), '[]'::json) as periods
     from character_locations l
     where l.id = $1 and l.character_id = $2 and l.status = 'active'`,
    [locationId, offer.character_id]
  );
  const location = locationRes.rows[0];
  if (!location || !schedulePresence(location.periods as SchedulePeriod[]).present) {
    throw new Refused('character_away');
  }

  if (position.mocked) throw new Refused('mocked_location');
  const distance = haversineMeters(position, {
    latitude: Number(location.latitude),
    longitude: Number(location.longitude),
  });
  if (distance > Number(location.range_m)) throw new Refused('out_of_range');

  const itemIds = await client.query(`select item_id from trade_offer_lines where offer_id = $1`, [offerId]);
  await lockBagRows(client, userId, itemIds.rows.map((r: any) => Number(r.item_id)));
  const currencyIds = await client.query(
    `select currency_id from trade_offer_currency_lines where offer_id = $1`,
    [offerId]
  );
  await lockWalletRows(run, userId, currencyIds.rows.map((r: any) => Number(r.currency_id)));

  const lines = await getLines(run, [offerId], userId);
  const currencyLines = await getCurrencyLines(run, [offerId], userId);
  const used = await client.query(
    `select coalesce(sum(t.quantity), 0)::int as used
     from trade_offers o
     join trades t on t.offer_id = o.id and t.user_id = $2
     where o.id = $1 and ${COUNTS_FOR_LIMIT_SQL}`,
    [offerId, userId]
  );

  const refusal = refusalFor(offerState(offer, lines, currencyLines, Number(used.rows[0].used)), quantity);
  if (refusal) throw new Refused(refusal);

  const termsOf = (side: 'cost' | 'reward') =>
    lines
      .filter((l) => l.side === side)
      .map((l) => ({ itemId: l.itemId, alias: l.line.item.alias, name: l.line.item.name, quantity: l.quantity }));
  const currencyTermsOf = (side: 'cost' | 'reward') =>
    currencyLines
      .filter((l) => l.side === side)
      .map((l) => ({
        currencyId: l.currencyId,
        alias: l.line.currency.alias,
        name: l.line.currency.name,
        amount: l.amount,
      }));
  const terms = {
    costs: termsOf('cost'),
    rewards: termsOf('reward'),
    currencies: { costs: currencyTermsOf('cost'), rewards: currencyTermsOf('reward') },
    xp: Number(offer.xp_reward),
    real: offer.real_reward ?? null,
    realCost: offer.real_cost ?? null,
  };

  // A manual offer stops here: the row alone sets the price, the stock and the limit aside.
  const manual = offer.mode === 'manual';
  const code = manual ? await newTradeCode(client) : null;

  const inserted = await client.query(
    `insert into trades (user_id, offer_id, character_id, zone_id, location_id, quantity, terms,
                         request_key, client, latitude, longitude, accuracy_m, distance_m,
                         status, code, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13,
             $14, $15, case when $15::varchar is null then null
                            else now() + make_interval(hours => $16::int) end)
     returning id, expires_at`,
    [
      userId,
      offerId,
      offer.character_id,
      offer.zone_id,
      locationId,
      quantity,
      JSON.stringify(terms),
      requestKey,
      clientKind,
      position.latitude,
      position.longitude,
      position.accuracy ?? null,
      distance,
      manual ? 'pending' : 'completed',
      code,
      TRADE_REQUEST_HOURS,
    ]
  );
  const tradeId = Number(inserted.rows[0].id);

  if (code !== null) {
    const expiresAt = new Date(inserted.rows[0].expires_at).toISOString();
    return { tradeId, offerId, pending: { code, expiresAt }, fresh: true };
  }

  for (const cost of lines.filter((l) => l.side === 'cost')) {
    if (!(await takeFromBag(client, userId, cost.itemId, cost.quantity * quantity))) {
      throw new Refused('not_enough_items');
    }
  }

  for (const cost of currencyLines.filter((l) => l.side === 'cost')) {
    const spent = await spendCurrency(run, {
      userId,
      currencyId: cost.currencyId,
      amount: cost.amount * quantity,
      tradeId,
    });
    if (!spent) throw new Refused('not_enough_currency');
  }
  for (const reward of currencyLines.filter((l) => l.side === 'reward')) {
    await grantCurrency(run, { userId, currencyId: reward.currencyId, amount: reward.amount * quantity, tradeId });
  }

  for (const reward of lines.filter((l) => l.side === 'reward')) {
    const count = await addToBag(run, {
      userId,
      itemId: reward.itemId,
      quantity: reward.quantity * quantity,
      source: 'trade',
      sourceDetails: { tradeId, offerId },
      stackable: reward.line.item.stackable,
      lifetimeLimit: reward.lifetimeLimit,
    });
    // a find landing between the check and here can fill the only free place
    if (count === null) throw new Refused('cannot_receive');
  }

  await client.query(`update trade_offers set stock_used = stock_used + $2 where id = $1`, [
    offerId,
    quantity,
  ]);

  return { tradeId, offerId, pending: null, fresh: true };
}

/**
 * Trades with a character, or files the request when the offer is manual: checks everything
 * again and writes it all in one transaction. The device's position is believed as reported,
 * apart from Android's own mocked-location flag.
 */
export async function executeTrade(
  userId: number,
  clientKind: 'android' | 'web',
  request: TradeRequest
): Promise<TradeResult> {
  try {
    const { tradeId, offerId, pending, fresh } = await withTransaction((client) =>
      runTrade(client, userId, clientKind, request)
    );

    if (fresh) {
      await loginfo(pending ? 'trade requested' : 'trade completed', {
        userId,
        tradeId,
        offerId,
        quantity: request.quantity,
      });
      if (pending) {
        // gspot-services tells the approvers
        await eventBus.publish<TradeRequestedEvent>('trade', 'requested', { userId, tradeId });
      } else {
        // gspot-services recounts the collected-items achievement from the bag
        await eventBus.publish<TradeCompletedEvent>('trade', 'completed', { userId, tradeId, offerId });
      }
    }

    return { success: true, pending: pending ? { tradeId, ...pending } : null };
  } catch (err) {
    if (err instanceof Refused) return { success: false, reason: err.reason };
    await logerror('executeTrade error', [err]);
    return { success: false, reason: 'error' };
  }
}

// ---------------------------------------------------------------------------------------
// Waiting requests

/** The asker takes a request back, which frees what it had set aside. */
export async function cancelTrade(userId: number, tradeId: number): Promise<boolean> {
  try {
    const res = await query(
      `update trades t set status = 'cancelled', reviewed_at = now()
       where t.id = $1 and t.user_id = $2 and ${isLivePendingSql('t')}`,
      [tradeId, userId]
    );
    return res.rowCount === 1;
  } catch (err) {
    await logerror('cancelTrade error', [err]);
    return false;
  }
}

export const TradeReviewSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().max(TRADE_REJECT_REASON_MAX).optional(),
});

class ReviewRefused extends Error {
  constructor(readonly reason: ReviewRefusal) {
    super(reason);
  }
}

type StoredTerms = {
  costs: { itemId: number; quantity: number }[];
  rewards: { itemId: number; quantity: number }[];
  /** absent on a request filed before currencies existed */
  currencies?: {
    costs: { currencyId: number; amount: number }[];
    rewards: { currencyId: number; amount: number }[];
  };
};

type Reviewed = { userId: number; offerId: number | null };

/**
 * One decision, over locked rows. An accepted request is carried out on its own stored terms:
 * edits to the offer since, or its being switched off, change nothing.
 */
async function runReview(
  client: PoolClient,
  approverId: number,
  tradeId: number,
  decision: ReviewDecision,
  reason: string | null
): Promise<Reviewed> {
  const head = await client.query(`select user_id, offer_id from trades where id = $1`, [tradeId]);
  if (!head.rows[0]) throw new ReviewRefused('not_found');

  // the same order of locks as a trade takes them in: the user, the offer, then the rows
  await lockUserTrades(client, Number(head.rows[0].user_id));
  if (head.rows[0].offer_id !== null) await lockOffer(client, Number(head.rows[0].offer_id));

  const res = await client.query(
    `select t.user_id, t.offer_id, t.zone_id, t.quantity, t.terms, t.status,
            t.expires_at <= now() as overdue, ${canReviewSql('t', '$2')} as allowed
     from trades t
     where t.id = $1
     for update`,
    [tradeId, approverId]
  );
  const trade = res.rows[0];
  if (!trade) throw new ReviewRefused('not_found');
  if (!trade.allowed) throw new ReviewRefused('forbidden');
  if (trade.status !== 'pending') {
    throw new ReviewRefused(trade.status === 'expired' ? 'expired' : 'not_pending');
  }
  if (trade.overdue) throw new ReviewRefused('expired');

  const userId = Number(trade.user_id);
  const offerId = trade.offer_id === null ? null : Number(trade.offer_id);
  const quantity = Number(trade.quantity);

  if (decision === 'reject') {
    await client.query(
      `update trades set status = 'rejected', reviewed_by = $2, reviewed_at = now(), reject_reason = $3
       where id = $1`,
      [tradeId, approverId, reason]
    );
    return { userId, offerId };
  }

  const member = await client.query(
    `select 1 from zone_members where zone_id = $1 and user_id = $2 and status = 'active'`,
    [trade.zone_id, userId]
  );
  if ((member.rowCount ?? 0) === 0) throw new ReviewRefused('not_member');

  const { costs, rewards, currencies } = trade.terms as StoredTerms;
  const currencyCosts = currencies?.costs ?? [];
  const currencyRewards = currencies?.rewards ?? [];
  await lockBagRows(client, userId, [...costs, ...rewards].map((line) => line.itemId));
  await lockWalletRows(
    (text, params) => client.query(text, params),
    userId,
    [...currencyCosts, ...currencyRewards].map((line) => line.currencyId)
  );

  for (const cost of costs) {
    if (!(await takeFromBag(client, userId, cost.itemId, cost.quantity * quantity))) {
      throw new ReviewRefused('not_enough_items');
    }
  }

  const run: RunQuery = (text, params) => client.query(text, params);

  for (const cost of currencyCosts) {
    const spent = await spendCurrency(run, {
      userId,
      currencyId: cost.currencyId,
      amount: cost.amount * quantity,
      tradeId,
    });
    if (!spent) throw new ReviewRefused('not_enough_currency');
  }
  for (const reward of currencyRewards) {
    const currencyRes = await client.query(`select 1 from currencies where id = $1 and status = 'active'`, [
      reward.currencyId,
    ]);
    if ((currencyRes.rowCount ?? 0) === 0) throw new ReviewRefused('unavailable');
    await grantCurrency(run, { userId, currencyId: reward.currencyId, amount: reward.amount * quantity, tradeId });
  }

  for (const reward of rewards) {
    const itemRes = await client.query(
      `select stackable, lifetime_limit from items where id = $1 and status = 'active'`,
      [reward.itemId]
    );
    const item = itemRes.rows[0];
    if (!item) throw new ReviewRefused('unavailable');

    const units = reward.quantity * quantity;
    if (!item.stackable && units > 1) throw new ReviewRefused('cannot_receive');

    const count = await addToBag(run, {
      userId,
      itemId: reward.itemId,
      quantity: units,
      source: 'trade',
      sourceDetails: { tradeId, ...(offerId === null ? {} : { offerId }) },
      stackable: Boolean(item.stackable),
      lifetimeLimit: item.lifetime_limit === null ? null : Number(item.lifetime_limit),
    });
    if (count === null) throw new ReviewRefused('cannot_receive');
  }

  if (offerId !== null) {
    await client.query(`update trade_offers set stock_used = stock_used + $2 where id = $1`, [
      offerId,
      quantity,
    ]);
  }
  await client.query(
    `update trades set status = 'completed', reviewed_by = $2, reviewed_at = now() where id = $1`,
    [tradeId, approverId]
  );

  return { userId, offerId };
}

/** An approver accepts or rejects a waiting request. There is no undoing an acceptance. */
export async function reviewTrade(
  approverId: number,
  tradeId: number,
  decision: ReviewDecision,
  reason?: string
): Promise<ReviewResult> {
  try {
    const { userId, offerId } = await withTransaction((client) =>
      runReview(client, approverId, tradeId, decision, reason || null)
    );

    await loginfo('trade reviewed', { approverId, tradeId, decision });
    // gspot-services tells the user how it went
    await eventBus.publish<TradeReviewedEvent>('trade', 'reviewed', { tradeId });
    if (decision === 'approve') {
      await eventBus.publish<TradeCompletedEvent>('trade', 'completed', { userId, tradeId, offerId });
    }
    return { success: true };
  } catch (err) {
    if (err instanceof ReviewRefused) return { success: false, reason: err.reason };
    await logerror('reviewTrade error', [err]);
    return { success: false, reason: 'error' };
  }
}
