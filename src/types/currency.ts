/**
 * Currencies: balances kept apart from items. A row of `currencies` is a kind of money (ქულა is
 * the first), a user's balance in it is theirs alone and is never shown to anyone else.
 * Mirrored in mobile/types/currency.ts.
 */

/** A row of `currencies`, as far as the client needs it. */
export type CurrencyType = {
  alias: string;
  name: string;
  /** null: the app draws its own coin */
  iconUrl: string | null;
};

/** One of the viewer's balances. Only the owner ever receives these. */
export type WalletBalanceType = CurrencyType & {
  amount: number;
  /** how much of `amount` is set aside by trade requests waiting for approval */
  reserved: number;
};

/** The bag's heading over the viewer's balances. */
export const WALLET_LABEL = 'საფულე';

/** The bag's line about an amount a waiting trade request has set aside. */
export function formatReservedAmount(reserved: number): string {
  return `დაჯავშნილი ${reserved.toLocaleString()}`;
}

/** An amount the way it is written next to a currency name. */
export function formatCurrencyAmount(amount: number): string {
  return amount.toLocaleString();
}
