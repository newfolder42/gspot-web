import { query } from '@/lib/db';

// Read side of the trading tables. Writes live in actions/offers.ts.

export type OfferLineRow = {
  item_id: number;
  item_name: string;
  item_icon_url: string | null;
  item_quality: string;
  item_status: string;
  tradable: boolean;
  quantity: number;
  /** users holding at least one of the item now */
  holders: number;
};

export type OfferCurrencyRow = {
  currency_id: number;
  currency_name: string;
  currency_status: string;
  amount: number;
};

export type OfferRow = {
  id: number;
  character_name: string;
  zone_name: string;
  /** the character's switched-on places; with none the offer can be reached by nobody */
  place_count: number;
  title: string | null;
  status: string;
  mode: string;
  /** something handed over outside the app, in words */
  real_reward: string | null;
  /** something the user hands the approver in person, in words */
  real_cost: string | null;
  /** experience paid per exchange */
  xp_reward: number;
  stock_total: number | null;
  stock_used: number;
  /** exchanges held by requests still waiting; they come out of the stock too */
  stock_waiting: number;
  per_user_limit: number | null;
  limit_period: string | null;
  starts_on: string | null;
  ends_on: string | null;
  sort_order: number;
  created_at: Date;
  costs: OfferLineRow[];
  rewards: OfferLineRow[];
  currency_costs: OfferCurrencyRow[];
  currency_rewards: OfferCurrencyRow[];
  trade_count: number;
  trader_count: number;
};

const linesJson = (side: 'cost' | 'reward') => `coalesce((
  select json_agg(json_build_object(
           'item_id', i.id, 'item_name', i.name, 'item_icon_url', i.icon_url,
           'item_quality', i.quality, 'item_status', i.status, 'tradable', i.tradable,
           'quantity', l.quantity,
           'holders', (select count(*) from user_items ui where ui.item_id = i.id and ui.count > 0)
         ) order by l.sort_order, l.id)
  from trade_offer_lines l
  join items i on i.id = l.item_id
  where l.offer_id = o.id and l.side = '${side}'
), '[]'::json)`;

const currencyLinesJson = (side: 'cost' | 'reward') => `coalesce((
  select json_agg(json_build_object(
           'currency_id', c.id, 'currency_name', c.name, 'currency_status', c.status,
           'amount', l.amount
         ) order by l.sort_order, l.id)
  from trade_offer_currency_lines l
  join currencies c on c.id = l.currency_id
  where l.offer_id = o.id and l.side = '${side}'
), '[]'::json)`;

export async function getOffers(): Promise<OfferRow[]> {
  const res = await query<OfferRow>(
    `select o.id, zc.name as character_name, z.name as zone_name,
            (select count(*)::int from character_locations cl
              where cl.character_id = o.character_id and cl.status = 'active') as place_count,
            o.title, o.status, o.mode, o.real_reward, o.real_cost, o.xp_reward, o.stock_total, o.stock_used,
            (select coalesce(sum(p.quantity), 0)::int from trades p
              where p.offer_id = o.id and p.status = 'pending' and p.expires_at > now()) as stock_waiting,
            o.per_user_limit, o.limit_period,
            to_char(o.starts_on, 'YYYY-MM-DD') as starts_on,
            to_char(o.ends_on, 'YYYY-MM-DD') as ends_on,
            o.sort_order, o.created_at,
            ${linesJson('cost')} as costs,
            ${linesJson('reward')} as rewards,
            ${currencyLinesJson('cost')} as currency_costs,
            ${currencyLinesJson('reward')} as currency_rewards,
            (select count(*)::int from trades t
              where t.offer_id = o.id and t.status = 'completed') as trade_count,
            (select count(distinct t.user_id)::int from trades t
              where t.offer_id = o.id and t.status = 'completed') as trader_count
     from trade_offers o
     join zone_quest_characters zc on zc.id = o.character_id
     join zones z on z.id = zc.zone_id
     order by o.id desc`
  );
  return res.rows;
}

export type OfferItemOption = {
  id: number;
  alias: string;
  name: string;
  tradable: boolean;
  stackable: boolean;
};

/** Items an offer can be built from. Disabled ones are left out. */
export async function getOfferItemOptions(): Promise<OfferItemOption[]> {
  const res = await query<OfferItemOption>(
    `select id, alias, name, tradable, stackable from items where status = 'active' order by name`
  );
  return res.rows;
}

export type OfferCurrencyOption = { id: number; alias: string; name: string };

/** Currencies an offer can be built from. Disabled ones are left out. */
export async function getOfferCurrencyOptions(): Promise<OfferCurrencyOption[]> {
  const res = await query<OfferCurrencyOption>(
    `select id, alias, name from currencies where status = 'active' order by sort_order, id`
  );
  return res.rows;
}

export type TradeTerm = { itemId: number; alias: string; name: string; quantity: number };
export type TradeCurrencyTerm = { currencyId: number; alias: string; name: string; amount: number };

export type TradeRow = {
  id: number;
  created_at: Date;
  user_id: number;
  user_alias: string;
  offer_id: number | null;
  offer_title: string | null;
  character_name: string | null;
  zone_name: string | null;
  quantity: number;
  /** the terms as they were, per single exchange */
  terms: {
    costs: TradeTerm[];
    rewards: TradeTerm[];
    /** absent on a trade made before currencies existed */
    currencies?: { costs: TradeCurrencyTerm[]; rewards: TradeCurrencyTerm[] };
    xp?: number;
    real?: string | null;
    realCost?: string | null;
  };
  /** `expired` also for a waiting row past its deadline that the job has not settled yet */
  status: string;
  code: string | null;
  expires_at: Date | null;
  reviewer_alias: string | null;
  reviewed_at: Date | null;
  reject_reason: string | null;
  client: string;
  distance_m: number;
  accuracy_m: number | null;
};

export const TRADES_LIMIT = 500;

const TRADE_STATUS_SQL = `case when t.status = 'pending' and t.expires_at <= now() then 'expired' else t.status end`;

/** Trades and requests, newest first; optionally one user's, one offer's or one status. */
export async function getTrades(
  userId: number | null,
  offerId: number | null,
  status: string | null
): Promise<TradeRow[]> {
  const res = await query<TradeRow>(
    `select t.id::int as id, t.created_at, t.user_id::int as user_id, u.alias as user_alias,
            t.offer_id, o.title as offer_title, zc.name as character_name, z.name as zone_name,
            t.quantity, t.terms, ${TRADE_STATUS_SQL} as status, t.code, t.expires_at,
            r.alias as reviewer_alias, t.reviewed_at, t.reject_reason,
            t.client, t.distance_m, t.accuracy_m
     from trades t
     join users u on u.id = t.user_id
     left join users r on r.id = t.reviewed_by
     left join trade_offers o on o.id = t.offer_id
     left join zone_quest_characters zc on zc.id = t.character_id
     left join zones z on z.id = t.zone_id
     where ($1::bigint is null or t.user_id = $1)
       and ($2::int is null or t.offer_id = $2)
       and ($3::text is null or ${TRADE_STATUS_SQL} = $3)
     order by t.created_at desc, t.id desc
     limit ${TRADES_LIMIT}`,
    [userId, offerId, status]
  );
  return res.rows;
}

export type ApproverUser = { user_id: number; alias: string; active: boolean };

export type CharacterApproversRow = {
  id: number;
  name: string;
  zone_name: string;
  manual_offers: number;
  waiting: number;
  /** listed for this character; one who is no longer an active member cannot decide */
  approvers: ApproverUser[];
  /** the zone's owner and admins, who can always decide */
  staff: string[];
};

/** Every character with who may accept its requests. Those with manual offers come first. */
export async function getCharacterApprovers(): Promise<CharacterApproversRow[]> {
  const res = await query<CharacterApproversRow>(
    `select zc.id::int as id, zc.name, z.name as zone_name,
            (select count(*)::int from trade_offers o
              where o.character_id = zc.id and o.mode = 'manual' and o.status = 'active') as manual_offers,
            (select count(*)::int from trades t
              where t.character_id = zc.id and t.status = 'pending' and t.expires_at > now()) as waiting,
            coalesce((
              select json_agg(json_build_object(
                       'user_id', u.id, 'alias', u.alias,
                       'active', exists (
                         select 1 from zone_members m
                         where m.zone_id = zc.zone_id and m.user_id = u.id and m.status = 'active'
                       )
                     ) order by u.alias)
              from character_approvers a
              join users u on u.id = a.user_id
              where a.character_id = zc.id
            ), '[]'::json) as approvers,
            coalesce((
              select json_agg(u.alias order by u.alias)
              from zone_members m
              join users u on u.id = m.user_id
              where m.zone_id = zc.zone_id and m.status = 'active' and m.role in ('owner', 'admin')
            ), '[]'::json) as staff
     from zone_quest_characters zc
     join zones z on z.id = zc.zone_id
     order by manual_offers desc, z.name, zc.name, zc.id`
  );
  return res.rows;
}
