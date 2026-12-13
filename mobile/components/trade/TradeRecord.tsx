import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { CurrencyIcon } from '@/components/currency/CurrencyIcon';
import { ItemIcon } from '@/components/inventory/ItemIcon';
import { formatCurrencyAmount, type CurrencyType } from '@/types/currency';
import { itemQualityColor } from '@/types/item';
import {
  formatTradeDeadline,
  TRADE_REAL_COST_HINT,
  TRADE_SHOW_CODE_TEXT,
  TRADE_XP_UNIT,
  TRADE_STATUS_LABELS,
  type TradeItemAmount,
  type TradeRecordType,
  type TradeStatus,
} from '@/types/trade';

/** Mirrors web src/components/trade/trade-record.tsx. */

const SLOT_BG = 'rgba(0,0,0,0.6)';
const REAL_COLOR = '#f59e0b';

/** Something an approver hands over outside the app, in the words of whoever set the offer up. */
export function RealReward({ text, quantity }: { text: string; quantity: number }) {
  return (
    <View className="flex-row items-center gap-2">
      <View
        className="w-11 h-11 rounded items-center justify-center"
        style={{ borderWidth: 2, borderColor: REAL_COLOR, backgroundColor: SLOT_BG }}
      >
        <Feather name="gift" size={20} color={REAL_COLOR} />
      </View>
      <Text className="flex-1 text-xs font-medium" style={{ color: REAL_COLOR }}>
        {text}
        {quantity > 1 ? ` × ${quantity}` : ''}
      </Text>
    </View>
  );
}

const CURRENCY_COLOR = '#fbbf24';
const XP_COLOR = '#a78bfa';

/** An amount of a currency, laid out like an item line. `held` adds the balance to the icon. */
export function CurrencyLine({
  currency,
  amount,
  held,
  reserved = 0,
  large = false,
}: {
  currency: CurrencyType;
  amount: number;
  /** the price side shows how much the viewer has */
  held?: number;
  reserved?: number;
  large?: boolean;
}) {
  return (
    <View className="flex-row items-center gap-2">
      <View
        className={`${large ? 'w-11 h-11' : 'w-9 h-9'} rounded items-center justify-center`}
        style={{ borderWidth: 2, borderColor: CURRENCY_COLOR, backgroundColor: SLOT_BG }}
      >
        <CurrencyIcon iconUrl={currency.iconUrl} size={large ? 28 : 20} />
        {held !== undefined && reserved > 0 && (
          <View className="absolute bottom-0 left-0">
            <Feather name="lock" size={11} color="#fcd34d" />
          </View>
        )}
        {held !== undefined && held + reserved > 0 && (
          <Text
            className="absolute bottom-0 right-0.5 text-[11px] font-semibold text-white"
            style={{ textShadowColor: 'rgba(0,0,0,0.9)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 }}
          >
            {formatCurrencyAmount(held + reserved)}
          </Text>
        )}
      </View>
      <Text className="flex-1 text-xs font-medium" style={{ color: CURRENCY_COLOR }}>
        {currency.name} × {formatCurrencyAmount(amount)}
      </Text>
    </View>
  );
}

/** Experience an exchange pays. */
export function XpLine({ xp, large = false }: { xp: number; large?: boolean }) {
  return (
    <View className="flex-row items-center gap-2">
      <View
        className={`${large ? 'w-11 h-11' : 'w-9 h-9'} rounded items-center justify-center`}
        style={{ borderWidth: 2, borderColor: XP_COLOR, backgroundColor: SLOT_BG }}
      >
        <Text className="text-xs font-bold" style={{ color: XP_COLOR }}>
          {TRADE_XP_UNIT}
        </Text>
      </View>
      <Text className="flex-1 text-xs font-medium" style={{ color: XP_COLOR }}>
        {formatCurrencyAmount(xp)} {TRADE_XP_UNIT}
      </Text>
    </View>
  );
}

/** A real thing the user hands the approver, with the reminder of whom to give it to. */
export function RealCost({ text, quantity }: { text: string; quantity: number }) {
  return (
    <View>
      <RealReward text={text} quantity={quantity} />
      <Text className="mt-0.5 text-[11px] text-zinc-400" style={{ paddingLeft: 52 }}>
        {TRADE_REAL_COST_HINT}
      </Text>
    </View>
  );
}

function Lines({ lines, quantity, textClass }: { lines: TradeItemAmount[]; quantity: number; textClass: string }) {
  return (
    <>
      {lines.map((line) => (
        <View key={line.item.alias} className="flex-row items-center gap-2">
          <View
            className="w-9 h-9 rounded items-center justify-center"
            style={{ borderWidth: 2, borderColor: itemQualityColor(line.item.quality), backgroundColor: SLOT_BG }}
          >
            <ItemIcon iconUrl={line.item.iconUrl} size={24} />
          </View>
          <Text className={`flex-1 text-xs font-medium ${textClass}`}>
            {line.item.name} × {line.quantity * quantity}
          </Text>
        </View>
      ))}
    </>
  );
}

const STATUS_CLASSES: Record<TradeStatus, string> = {
  pending: 'text-amber-500',
  completed: 'text-teal-500',
  rejected: 'text-red-500',
  cancelled: 'text-zinc-500',
  expired: 'text-zinc-500',
};

/**
 * One trade or request: who, where, what moves and where it stands. The asker's own waiting
 * request shows its code large; `children` are the buttons of whoever is looking.
 */
export function TradeRecord({
  record,
  view,
  frame = false,
  children,
}: {
  record: TradeRecordType;
  view: 'mine' | 'approval';
  /** inside the trade window, which is dark in every theme */
  frame?: boolean;
  children?: ReactNode;
}) {
  const textClass = frame ? 'text-zinc-100' : 'text-zinc-900 dark:text-zinc-100';

  return (
    <View
      className={frame ? 'rounded-lg p-3' : 'rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3'}
      style={frame ? { borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.05)' } : undefined}
    >
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1">
          <Text className={`text-sm font-semibold ${textClass}`}>
            {view === 'approval' ? `'${record.userAlias}` : (record.characterName ?? 'გაცვლა')}
          </Text>
          <Text className="text-xs text-zinc-500">
            {[view === 'approval' ? record.characterName : null, record.zoneName].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Text className={`text-xs font-medium ${STATUS_CLASSES[record.status]}`}>
          {TRADE_STATUS_LABELS[record.status]}
        </Text>
      </View>

      {!!record.code && (
        <View className="mt-2 items-center">
          <Text className={`text-3xl font-bold ${textClass}`} style={{ letterSpacing: 8 }}>
            {record.code}
          </Text>
          {view === 'mine' && <Text className="text-xs text-zinc-500">{TRADE_SHOW_CODE_TEXT}</Text>}
        </View>
      )}

      <View className="mt-2 flex-row items-center gap-2">
        <View className="flex-1 gap-1.5">
          <Lines lines={record.costs} quantity={record.quantity} textClass={textClass} />
          {record.currencyCosts.map((line) => (
            <CurrencyLine key={line.currency.alias} currency={line.currency} amount={line.amount * record.quantity} />
          ))}
          {!!record.realCost && <RealCost text={record.realCost} quantity={record.quantity} />}
        </View>
        <Feather name="arrow-right" size={16} color="#71717a" />
        <View className="flex-1 gap-1.5">
          <Lines lines={record.rewards} quantity={record.quantity} textClass={textClass} />
          {record.currencyRewards.map((line) => (
            <CurrencyLine key={line.currency.alias} currency={line.currency} amount={line.amount * record.quantity} />
          ))}
          {record.xpReward > 0 && <XpLine xp={record.xpReward * record.quantity} />}
          {!!record.realReward && <RealReward text={record.realReward} quantity={record.quantity} />}
        </View>
      </View>

      {!!record.rejectReason && <Text className={`mt-2 text-xs ${textClass}`}>მიზეზი: {record.rejectReason}</Text>}
      <Text className="mt-2 text-[11px] text-zinc-500">
        {formatTradeDeadline(record.createdAt)}
        {record.status === 'pending' && record.expiresAt ? ` · ვადა ${formatTradeDeadline(record.expiresAt)}` : ''}
      </Text>

      {children ? <View className="mt-2">{children}</View> : null}
    </View>
  );
}
