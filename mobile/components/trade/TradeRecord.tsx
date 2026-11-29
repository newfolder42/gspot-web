import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { ItemIcon } from '@/components/inventory/ItemIcon';
import { itemQualityColor } from '@/types/item';
import {
  formatTradeDeadline,
  TRADE_SHOW_CODE_TEXT,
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

      <View className="mt-2 flex-row gap-3">
        <View className="flex-1 gap-1.5">
          <Text className="text-[11px] uppercase text-zinc-500">{view === 'mine' ? 'აძლევ' : 'აძლევს'}</Text>
          <Lines lines={record.costs} quantity={record.quantity} textClass={textClass} />
        </View>
        <View className="flex-1 gap-1.5">
          <Text className="text-[11px] uppercase text-zinc-500">{view === 'mine' ? 'იღებ' : 'იღებს'}</Text>
          <Lines lines={record.rewards} quantity={record.quantity} textClass={textClass} />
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
