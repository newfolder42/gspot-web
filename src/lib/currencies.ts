// Server-only: a user's balances and the writes that change them. Not a "use server" module,
// for the same reason as inventory.ts: everything here takes an explicit userId, and a server
// action would let any client mint money into any account.
import { query } from '@/lib/db';
import type { RunQuery } from '@/lib/inventory';
import { logerror } from '@/lib/logger';
import { waitingCurrencyCte } from '@/lib/tradeSql';
import type { WalletBalanceType } from '@/types/currency';

/**
 * The viewer's balances, in the catalog's order. Currencies they have never held are not
 * listed, a disabled one is hidden, and `reserved` is what their waiting trade requests have
 * set aside. Never throws: a failed lookup reads as an empty wallet, not as a broken bag.
 */
export async function getWalletForUser(userId: number): Promise<WalletBalanceType[]> {
  try {
    const res = await query(
      `with ${waitingCurrencyCte('$1')}
       select c.alias, c.name, c.icon_url, uc.amount, coalesce(w.units, 0) as reserved
       from user_currencies uc
       join currencies c on c.id = uc.currency_id
       left join waiting_currency w on w.currency_id = uc.currency_id
       where uc.user_id = $1 and c.status = 'active'
       order by c.sort_order, c.id`,
      [userId]
    );

    return res.rows.map((r: any) => {
      const amount = Number(r.amount);
      return {
        alias: r.alias,
        name: r.name,
        iconUrl: r.icon_url ?? null,
        amount,
        reserved: Math.min(amount, Number(r.reserved)),
      };
    });
  } catch (err) {
    await logerror('getWalletForUser error', [err]);
    return [];
  }
}

/** Holds a user's balance rows still between reading them and writing them. */
export async function lockWalletRows(run: RunQuery, userId: number, currencyIds: number[]): Promise<void> {
  if (currencyIds.length === 0) return;
  await run(
    `select 1 from user_currencies where user_id = $1 and currency_id = any($2::int[])
     order by currency_id for update`,
    [userId, currencyIds]
  );
}

type Movement = {
  userId: number;
  currencyId: number;
  amount: number;
  tradeId: number;
};

/**
 * Takes an amount out of a balance and writes the ledger line. false, and nothing written,
 * when the balance is short. A balance emptied to 0 stays as a row.
 */
export async function spendCurrency(run: RunQuery, { userId, currencyId, amount, tradeId }: Movement): Promise<boolean> {
  const taken = await run(
    `update user_currencies set amount = amount - $3, updated_at = now()
     where user_id = $1 and currency_id = $2 and amount >= $3
     returning amount`,
    [userId, currencyId, amount]
  );
  if (taken.rowCount !== 1) return false;

  await run(
    `insert into currency_transactions (user_id, currency_id, delta, balance_after, reason, trade_id)
     values ($1, $2, $3, $4, 'trade', $5)`,
    [userId, currencyId, -amount, taken.rows[0].amount, tradeId]
  );
  return true;
}

/** Adds an amount to a balance, opening it when it is the first, and writes the ledger line. */
export async function grantCurrency(run: RunQuery, { userId, currencyId, amount, tradeId }: Movement): Promise<void> {
  const added = await run(
    `insert into user_currencies (user_id, currency_id, amount) values ($1, $2, $3)
     on conflict (user_id, currency_id) do update
       set amount = user_currencies.amount + excluded.amount, updated_at = now()
     returning amount`,
    [userId, currencyId, amount]
  );

  await run(
    `insert into currency_transactions (user_id, currency_id, delta, balance_after, reason, trade_id)
     values ($1, $2, $3, $4, 'trade', $5)`,
    [userId, currencyId, amount, added.rows[0].amount, tradeId]
  );
}
