'use server';

import type { PoolClient } from 'pg';
import { z } from 'zod';
import {
  dbFailure,
  DONE,
  emptyToUndefined,
  fail,
  firstError,
  GENERIC_ERROR,
  refresh,
  requiredInt,
  withSequenceRepair,
} from '@/lib/action-utils';
import { query, withTransaction } from '@/lib/db';
import {
  ACTIVE_STATUSES,
  LIMIT_PERIODS,
  OFFER_CURRENCY_SLOTS,
  OFFER_LINE_SLOTS,
  TRADE_MODES,
  type ActiveStatus,
} from '@/lib/labels';
import type { ActionState } from '@/types/action';

// Trade offers. What an offer asks and gives, and whether it needs approval, cannot be edited
// afterwards: switch it off and make a new one. The exception is its currency, asked and paid: every
// trade stores its own terms, so changing it leaves past trades and waiting requests as they were.
// Its stock, limit, dates and name can change too.
//
// An edit of the stock does not take the offer's row lock first, so a request filed in the same
// instant can slip under it; the remaining stock then simply reads as zero.

const optionalWhole = (message: string, min: number) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce.number({ error: message }).int(message).min(min, message).optional()
  );

const optionalDate = z.preprocess(emptyToUndefined, z.iso.date('თარიღი არასწორია').optional());

const termsShape = {
  title: z
    .string()
    .trim()
    .max(120, 'სათაური მაქსიმუმ 120 სიმბოლოა')
    .transform((v) => v || null),
  stockTotal: optionalWhole('მარაგი უნდა იყოს მთელი რიცხვი, 0 ან მეტი', 0),
  perUserLimit: optionalWhole('ლიმიტი უნდა იყოს მთელი რიცხვი, 1 ან მეტი', 1),
  limitPeriod: z.preprocess(emptyToUndefined, z.enum(LIMIT_PERIODS).optional()),
  startsOn: optionalDate,
  endsOn: optionalDate,
  sortOrder: z.preprocess(
    (v) => emptyToUndefined(v) ?? 10,
    z.coerce.number({ error: 'რიგი უნდა იყოს მთელი რიცხვი' }).int('რიგი უნდა იყოს მთელი რიცხვი')
  ),
};

type Terms = {
  perUserLimit?: number;
  limitPeriod?: string;
  startsOn?: string;
  endsOn?: string;
};

// the table's own checks, said in words before the database says them in code
function checkTerms(terms: Terms, ctx: z.RefinementCtx) {
  if ((terms.perUserLimit === undefined) !== (terms.limitPeriod === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'ლიმიტს სჭირდება რაოდენობაც და პერიოდიც, ან არცერთი' });
  }
  if (terms.startsOn && terms.endsOn && terms.startsOn > terms.endsOn) {
    ctx.addIssue({ code: 'custom', message: 'დასრულების თარიღი დაწყებამდეა' });
  }
}

type Line = { side: 'cost' | 'reward'; itemId: number; quantity: number };

const quantityError = 'რაოდენობა უნდა იყოს მთელი რიცხვი, 1 ან მეტი';
const lineSchema = z.object({
  itemId: z.coerce.number().int().positive(),
  quantity: z.preprocess(
    (v) => emptyToUndefined(v) ?? 1,
    z.coerce.number({ error: quantityError }).int(quantityError).min(1, quantityError)
  ),
});

/** The filled rows of one side of the form; a row without an item is skipped. */
function formLines(formData: FormData, side: Line['side']): Line[] | string {
  const lines: Line[] = [];
  for (let slot = 0; slot < OFFER_LINE_SLOTS; slot++) {
    const itemId = formData.get(`${side}Item${slot}`);
    if (!itemId) continue;

    const parsed = lineSchema.safeParse({ itemId, quantity: formData.get(`${side}Quantity${slot}`) });
    if (!parsed.success) return firstError(parsed.error);
    lines.push({ side, ...parsed.data });
  }
  return lines;
}

type CurrencyLine = { side: 'cost' | 'reward'; currencyId: number; amount: number };

const amountError = 'ვალუტის რაოდენობა უნდა იყოს მთელი რიცხვი, 1 ან მეტი';
const currencyLineSchema = z.object({
  currencyId: z.coerce.number().int().positive(),
  amount: z.preprocess(
    (v) => emptyToUndefined(v) ?? 1,
    z.coerce.number({ error: amountError }).int(amountError).min(1, amountError)
  ),
});

/** The filled currency rows of one side of the form; a row without a currency is skipped. */
function formCurrencyLines(formData: FormData, side: CurrencyLine['side']): CurrencyLine[] | string {
  const lines: CurrencyLine[] = [];
  for (let slot = 0; slot < OFFER_CURRENCY_SLOTS; slot++) {
    const currencyId = formData.get(`${side}Currency${slot}`);
    if (!currencyId) continue;

    const parsed = currencyLineSchema.safeParse({ currencyId, amount: formData.get(`${side}CurrencyAmount${slot}`) });
    if (!parsed.success) return firstError(parsed.error);
    lines.push({ side, ...parsed.data });
  }
  return lines;
}

/** A currency must exist and be switched on, and appears once in the whole offer. */
async function checkCurrencyLines(lines: CurrencyLine[]): Promise<string | null> {
  if (lines.length === 0) return null;
  if (new Set(lines.map((l) => l.currencyId)).size !== lines.length) {
    return 'ერთი ვალუტა შეთავაზებაში მხოლოდ ერთხელ შეიძლება';
  }

  const res = await query<{ id: number }>(
    `select id from currencies where id = any($1::int[]) and status = 'active'`,
    [lines.map((l) => l.currencyId)]
  );
  return res.rows.length === lines.length ? null : 'ვალუტა ვერ მოიძებნა ან გამორთულია';
}

/**
 * What would make an offer unusable. The app hides such an offer without a word, so it is
 * refused here, where there is someone to tell.
 */
async function checkLines(lines: Line[]): Promise<string | null> {
  if (new Set(lines.map((l) => l.itemId)).size !== lines.length) {
    return 'ერთი ნივთი შეთავაზებაში მხოლოდ ერთხელ შეიძლება';
  }

  const res = await query<{ id: number; name: string; tradable: boolean; stackable: boolean; status: string }>(
    `select id, name, tradable, stackable, status from items where id = any($1::int[])`,
    [lines.map((l) => l.itemId)]
  );
  const items = new Map(res.rows.map((i) => [i.id, i]));

  for (const line of lines) {
    const item = items.get(line.itemId);
    if (!item || item.status !== 'active') return 'ნივთი ვერ მოიძებნა ან გამორთულია';
    if (line.side === 'cost' && !item.tradable) {
      return `„${item.name}“ არ არის მონიშნული გასაცვლელად (ნივთების გვერდზე)`;
    }
    if (!item.stackable && line.quantity !== 1) {
      return `„${item.name}“ არ გროვდება, ამიტომ რაოდენობა მხოლოდ 1 შეიძლება იყოს`;
    }
  }
  return null;
}

const xpError = 'გამოცდილება უნდა იყოს მთელი რიცხვი, 0 ან მეტი';

const createSchema = z
  .object({
    ...termsShape,
    characterId: requiredInt('აირჩიე პერსონაჟი'),
    status: z.enum(ACTIVE_STATUSES, { error: 'აირჩიე სტატუსი' }),
    mode: z.enum(TRADE_MODES, { error: 'აირჩიე გაცვლის ტიპი' }),
    realReward: z
      .string()
      .trim()
      .max(200, 'რეალური ჯილდო მაქსიმუმ 200 სიმბოლოა')
      .transform((v) => v || null),
    realCost: z
      .string()
      .trim()
      .max(200, 'რეალური გადასახდელი მაქსიმუმ 200 სიმბოლოა')
      .transform((v) => v || null),
    xpReward: z.preprocess(
      (v) => emptyToUndefined(v) ?? 0,
      z.coerce.number({ error: xpError }).int(xpError).min(0, xpError)
    ),
  })
  .superRefine(checkTerms)
  .superRefine((offer, ctx) => {
    // somebody has to hand a real thing over, or take one
    if (offer.realReward && offer.mode !== 'manual') {
      ctx.addIssue({ code: 'custom', message: 'რეალური ჯილდო მხოლოდ დასადასტურებელ შეთავაზებას შეიძლება ჰქონდეს' });
    }
    if (offer.realCost && offer.mode !== 'manual') {
      ctx.addIssue({
        code: 'custom',
        message: 'რეალური გადასახდელი მხოლოდ დასადასტურებელ შეთავაზებას შეიძლება ჰქონდეს',
      });
    }
    // experience can be farmed: it needs a cap per person
    if (offer.xpReward > 0 && offer.perUserLimit === undefined) {
      ctx.addIssue({ code: 'custom', message: 'გამოცდილების მქონე შეთავაზებას ლიმიტი სჭირდება' });
    }
  });

export async function createOffer(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = createSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(firstError(parsed.error));
  const offer = parsed.data;

  const costs = formLines(formData, 'cost');
  if (typeof costs === 'string') return fail(costs);
  const rewards = formLines(formData, 'reward');
  if (typeof rewards === 'string') return fail(rewards);
  const currencyCosts = formCurrencyLines(formData, 'cost');
  if (typeof currencyCosts === 'string') return fail(currencyCosts);
  const currencyRewards = formCurrencyLines(formData, 'reward');
  if (typeof currencyRewards === 'string') return fail(currencyRewards);
  if (costs.length === 0 && currencyCosts.length === 0 && !offer.realCost) {
    return fail('მიუთითე, რას აძლევს მომხმარებელი');
  }
  if (
    rewards.length === 0 &&
    currencyRewards.length === 0 &&
    offer.xpReward === 0 &&
    !offer.realReward
  ) {
    return fail('მიუთითე, რას იღებს მომხმარებელი');
  }

  try {
    const lines = [...costs, ...rewards];
    const problem = (await checkLines(lines)) ?? (await checkCurrencyLines([...currencyCosts, ...currencyRewards]));
    if (problem) return fail(problem);

    await withSequenceRepair(['trade_offers', 'trade_offer_lines', 'trade_offer_currency_lines'], () =>
      withTransaction(async (client) => {
        const inserted = await client.query<{ id: number }>(
          `insert into trade_offers (character_id, title, status, stock_total, per_user_limit,
                                     limit_period, starts_on, ends_on, sort_order, mode, real_reward,
                                     real_cost, xp_reward)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
          [
            offer.characterId,
            offer.title,
            offer.status,
            offer.stockTotal ?? null,
            offer.perUserLimit ?? null,
            offer.limitPeriod ?? null,
            offer.startsOn ?? null,
            offer.endsOn ?? null,
            offer.sortOrder,
            offer.mode,
            offer.realReward,
            offer.realCost,
            offer.xpReward,
          ]
        );

        for (const [index, line] of lines.entries()) {
          await client.query(
            `insert into trade_offer_lines (offer_id, side, item_id, quantity, sort_order)
             values ($1, $2, $3, $4, $5)`,
            [inserted.rows[0].id, line.side, line.itemId, line.quantity, index]
          );
        }

        for (const [index, line] of [...currencyCosts, ...currencyRewards].entries()) {
          await client.query(
            `insert into trade_offer_currency_lines (offer_id, side, currency_id, amount, sort_order)
             values ($1, $2, $3, $4, $5)`,
            [inserted.rows[0].id, line.side, line.currencyId, line.amount, index]
          );
        }
      })
    );
  } catch (err) {
    return dbFailure(err);
  }

  refresh();
  return DONE;
}

const updateSchema = z
  .object({ ...termsShape, offerId: requiredInt(GENERIC_ERROR) })
  .superRefine(checkTerms);

/** An edit that would leave the offer broken; thrown so that the whole edit is undone. */
class Refused extends Error {}

/**
 * Puts the offer's currency, both sides, as the form has it. An unchanged side is not checked, so a
 * currency switched off on it does not block editing the other.
 */
async function writeCurrencies(
  client: PoolClient,
  offerId: number,
  costs: CurrencyLine[],
  rewards: CurrencyLine[]
) {
  const current = await client.query<{ side: string; currency_id: number; amount: number }>(
    `select side, currency_id, amount from trade_offer_currency_lines
     where offer_id = $1 order by sort_order, id`,
    [offerId]
  );
  const changed = (side: CurrencyLine['side'], lines: CurrencyLine[]) => {
    const before = current.rows.filter((l) => l.side === side);
    return (
      before.length !== lines.length ||
      before.some((l, i) => l.currency_id !== lines[i].currencyId || l.amount !== lines[i].amount)
    );
  };
  const costsChanged = changed('cost', costs);
  const rewardsChanged = changed('reward', rewards);
  if (!costsChanged && !rewardsChanged) return;

  const lines = [...costs, ...rewards];
  if (new Set(lines.map((l) => l.currencyId)).size !== lines.length) {
    throw new Refused('ერთი ვალუტა შეთავაზებაში მხოლოდ ერთხელ შეიძლება');
  }
  const problem = await checkCurrencyLines([...(costsChanged ? costs : []), ...(rewardsChanged ? rewards : [])]);
  if (problem) throw new Refused(problem);

  // an offer still has to ask for something and give something
  const other = await client.query<{ has_cost: boolean; has_reward: boolean }>(
    `select o.real_cost is not null or exists (
              select 1 from trade_offer_lines l where l.offer_id = o.id and l.side = 'cost'
            ) as has_cost,
            o.xp_reward > 0 or o.real_reward is not null or exists (
              select 1 from trade_offer_lines l where l.offer_id = o.id and l.side = 'reward'
            ) as has_reward
     from trade_offers o where o.id = $1`,
    [offerId]
  );
  if (costs.length === 0 && !other.rows[0].has_cost) throw new Refused('მიუთითე, რას აძლევს მომხმარებელი');
  if (rewards.length === 0 && !other.rows[0].has_reward) throw new Refused('მიუთითე, რას იღებს მომხმარებელი');

  await client.query(`delete from trade_offer_currency_lines where offer_id = $1`, [offerId]);
  for (const [index, line] of lines.entries()) {
    await client.query(
      `insert into trade_offer_currency_lines (offer_id, side, currency_id, amount, sort_order)
       values ($1, $2, $3, $4, $5)`,
      [offerId, line.side, line.currencyId, line.amount, index]
    );
  }
}

/** Changes an offer's name, stock, limit, dates, order and currency. The rest stays. */
export async function updateOffer(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = updateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(firstError(parsed.error));
  const offer = parsed.data;

  const currencyCosts = formCurrencyLines(formData, 'cost');
  if (typeof currencyCosts === 'string') return fail(currencyCosts);
  const currencyRewards = formCurrencyLines(formData, 'reward');
  if (typeof currencyRewards === 'string') return fail(currencyRewards);

  try {
    await withSequenceRepair(['trade_offer_currency_lines'], () =>
      withTransaction(async (client) => {
        // The condition is part of the write, so a trade landing meanwhile cannot slip under it.
        // The write also holds the offer's row, so no trade reads the currency half changed.
        const res = await client.query(
          `update trade_offers o
           set title = $2, stock_total = $3, per_user_limit = $4, limit_period = $5,
               starts_on = $6, ends_on = $7, sort_order = $8
           where id = $1 and ($3::int is null or $3::int >= o.stock_used + (
             select coalesce(sum(p.quantity), 0) from trades p
             where p.offer_id = o.id and p.status = 'pending' and p.expires_at > now()
           ))`,
          [
            offer.offerId,
            offer.title,
            offer.stockTotal ?? null,
            offer.perUserLimit ?? null,
            offer.limitPeriod ?? null,
            offer.startsOn ?? null,
            offer.endsOn ?? null,
            offer.sortOrder,
          ]
        );
        if (res.rowCount === 0) {
          throw new Refused('მარაგი ვერ იქნება გაცვლილისა და დაჯავშნილის ჯამზე ნაკლები');
        }

        await writeCurrencies(client, offer.offerId, currencyCosts, currencyRewards);
      })
    );
  } catch (err) {
    if (err instanceof Refused) return fail(err.message);
    // the table's own check: an offer that pays experience keeps its limit
    if ((err as { constraint?: string }).constraint === 'trade_offers_xp_reward_check') {
      return fail('გამოცდილების მქონე შეთავაზებას ლიმიტი სჭირდება');
    }
    return dbFailure(err);
  }

  refresh();
  return DONE;
}

export async function setOfferStatus(offerId: number, status: ActiveStatus): Promise<ActionState> {
  if (!Number.isInteger(offerId) || !ACTIVE_STATUSES.includes(status)) return fail(GENERIC_ERROR);

  try {
    await query(`update trade_offers set status = $2 where id = $1`, [offerId, status]);
  } catch (err) {
    return dbFailure(err);
  }

  refresh();
  return DONE;
}
