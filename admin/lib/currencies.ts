import { query } from '@/lib/db';

// Read side of the currency catalog. Writes live in actions/currencies.ts.

export type CurrencyRow = {
  id: number;
  alias: string;
  name: string;
  status: string;
  sort_order: number;
  created_at: Date;
  /** users with a balance row, spent down to 0 or not */
  holder_count: number;
  /** everything held right now, summed over users */
  in_circulation: string;
  /** offers that price or pay in it */
  offer_count: number;
};

export async function getCurrencies(): Promise<CurrencyRow[]> {
  const res = await query<CurrencyRow>(
    `select c.id, c.alias, c.name, c.status, c.sort_order, c.created_at,
            (select count(*)::int from user_currencies uc where uc.currency_id = c.id) as holder_count,
            (select coalesce(sum(uc.amount), 0)::text from user_currencies uc where uc.currency_id = c.id) as in_circulation,
            (select count(distinct l.offer_id)::int from trade_offer_currency_lines l where l.currency_id = c.id) as offer_count
     from currencies c
     order by c.sort_order, c.id`
  );
  return res.rows;
}
