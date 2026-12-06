import { Text, View } from 'react-native';
import {
  formatCurrencyAmount,
  formatReservedAmount,
  WALLET_LABEL,
  type WalletBalanceType,
} from '@/types/currency';
import { CurrencyIcon } from './CurrencyIcon';

/**
 * The viewer's own balances, one chip per currency. Mirrors web
 * src/components/currency/wallet-strip.tsx.
 */
export function WalletStrip({ wallet }: { wallet: WalletBalanceType[] }) {
  if (wallet.length === 0) return null;

  return (
    <View className="flex-row flex-wrap items-center gap-2 mb-3" accessibilityLabel={WALLET_LABEL}>
      <Text className="text-xs text-zinc-500 dark:text-zinc-400">{WALLET_LABEL}</Text>
      {wallet.map((balance) => (
        <View
          key={balance.alias}
          className="flex-row items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 py-1 pl-1.5 pr-3"
        >
          <CurrencyIcon iconUrl={balance.iconUrl} size={20} />
          <Text className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">
            {formatCurrencyAmount(balance.amount)}
          </Text>
          <Text className="text-sm text-zinc-500 dark:text-zinc-400">{balance.name}</Text>
          {balance.reserved > 0 && (
            <Text className="text-xs text-amber-600 dark:text-amber-400">({formatReservedAmount(balance.reserved)})</Text>
          )}
        </View>
      ))}
    </View>
  );
}
