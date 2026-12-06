import CurrencyIcon from '@/components/currency/currency-icon';
import {
  formatCurrencyAmount,
  formatReservedAmount,
  WALLET_LABEL,
  type WalletBalanceType,
} from '@/types/currency';

/**
 * The viewer's own balances, one chip per currency. Only ever rendered from their own data:
 * the bag is private, and a balance is shown nowhere else.
 */
export default function WalletStrip({ wallet }: { wallet: WalletBalanceType[] }) {
  if (wallet.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2" aria-label={WALLET_LABEL}>
      <span className="text-xs text-zinc-500 dark:text-zinc-400">{WALLET_LABEL}</span>
      {wallet.map((balance) => (
        <span
          key={balance.alias}
          className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 py-1 pl-1.5 pr-3 text-sm text-zinc-800 dark:text-zinc-100"
        >
          <CurrencyIcon iconUrl={balance.iconUrl} name={balance.name} />
          <span className="font-semibold tabular-nums">{formatCurrencyAmount(balance.amount)}</span>
          <span className="text-zinc-500 dark:text-zinc-400">{balance.name}</span>
          {balance.reserved > 0 && (
            <span className="text-xs text-amber-600 dark:text-amber-400">({formatReservedAmount(balance.reserved)})</span>
          )}
        </span>
      ))}
    </div>
  );
}
