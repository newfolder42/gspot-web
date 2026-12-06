'use client';

import type { ReactNode } from 'react';
import CurrencyIcon from '@/components/currency/currency-icon';
import { GiftIcon } from '@/components/icons';
import ItemIcon from '@/components/inventory/item-icon';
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

/** Something an approver hands over outside the app, in the words of whoever set the offer up. */
export function RealReward({ text, quantity }: { text: string; quantity: number }) {
  return (
    <span className="flex items-center gap-2">
      <span className="shrink-0 w-11 h-11 rounded flex items-center justify-center bg-black/60 border-2 border-amber-400 text-amber-300">
        <GiftIcon className="w-6 h-6" />
      </span>
      <span className="min-w-0 text-xs font-medium leading-tight break-words text-amber-500 dark:text-amber-300">
        {text}
        {quantity > 1 && ` × ${quantity}`}
      </span>
    </span>
  );
}

/** An amount of a currency, laid out like an item line. `held` adds how much the viewer has. */
export function CurrencyLine({
  currency,
  amount,
  held,
  reserved = 0,
  large = false,
}: {
  currency: CurrencyType;
  amount: number;
  /** the price side says how much the viewer has */
  held?: number;
  reserved?: number;
  large?: boolean;
}) {
  return (
    <span className="flex items-center gap-2">
      <span
        className={`shrink-0 rounded flex items-center justify-center bg-black/60 border-2 border-amber-400 ${large ? 'w-11 h-11' : 'w-9 h-9'}`}
      >
        <CurrencyIcon iconUrl={currency.iconUrl} name={currency.name} className={large ? 'w-7 h-7' : 'w-5 h-5'} />
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-medium leading-tight break-words text-amber-500 dark:text-amber-300">
          {currency.name} × {formatCurrencyAmount(amount)}
        </span>
        {held !== undefined && (
          <span className={`block text-[11px] ${held >= amount ? 'text-zinc-400' : 'text-red-400'}`}>
            გაქვს {formatCurrencyAmount(held)}
            {reserved > 0 && ` (დაჯავშნილი ${formatCurrencyAmount(reserved)})`}
          </span>
        )}
      </span>
    </span>
  );
}

/** Experience an exchange pays. */
export function XpLine({ xp, large = false }: { xp: number; large?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span
        className={`shrink-0 rounded flex items-center justify-center bg-black/60 border-2 border-violet-400 text-xs font-bold text-violet-300 ${large ? 'w-11 h-11' : 'w-9 h-9'}`}
      >
        {TRADE_XP_UNIT}
      </span>
      <span className="min-w-0 text-xs font-medium break-words text-violet-500 dark:text-violet-300">
        {formatCurrencyAmount(xp)} {TRADE_XP_UNIT}
      </span>
    </span>
  );
}

/** A real thing the user hands the approver, with the reminder of whom to give it to. */
export function RealCost({ text, quantity }: { text: string; quantity: number }) {
  return (
    <span className="block">
      <RealReward text={text} quantity={quantity} />
      <span className="mt-0.5 block pl-[3.25rem] text-[11px] text-zinc-400">{TRADE_REAL_COST_HINT}</span>
    </span>
  );
}

function Lines({ lines, quantity }: { lines: TradeItemAmount[]; quantity: number }) {
  return (
    <>
      {lines.map((line) => (
        <span key={line.item.alias} className="flex items-center gap-2">
          <span
            className="shrink-0 w-9 h-9 rounded flex items-center justify-center bg-black/60"
            style={{ border: `2px solid ${itemQualityColor(line.item.quality)}` }}
          >
            <ItemIcon iconUrl={line.item.iconUrl} name={line.item.name} className="w-6 h-6" />
          </span>
          <span className="min-w-0 text-xs font-medium break-words">
            {line.item.name} × {line.quantity * quantity}
          </span>
        </span>
      ))}
    </>
  );
}

const STATUS_COLORS: Record<TradeStatus, string> = {
  pending: 'text-amber-600 dark:text-amber-300',
  completed: 'text-teal-600 dark:text-teal-300',
  rejected: 'text-red-600 dark:text-red-400',
  cancelled: 'text-zinc-500',
  expired: 'text-zinc-500',
};

/**
 * One trade or request: who, where, what moves and where it stands. The asker's own waiting
 * request shows its code large; `children` are the buttons of whoever is looking.
 */
export default function TradeRecord({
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
  const surface = frame
    ? 'border-white/10 bg-white/5 text-zinc-100'
    : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100';

  return (
    <li className={`rounded-md border p-3 ${surface}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold break-words">
            {view === 'approval' ? `'${record.userAlias}` : (record.characterName ?? 'გაცვლა')}
          </p>
          <p className="text-xs text-zinc-500 break-words">
            {[view === 'approval' ? record.characterName : null, record.zoneName].filter(Boolean).join(' · ')}
          </p>
        </div>
        <p className={`shrink-0 text-xs font-medium ${STATUS_COLORS[record.status]}`}>
          {TRADE_STATUS_LABELS[record.status]}
        </p>
      </div>

      {record.code && (
        <div className="mt-2 text-center">
          <p className="text-3xl font-bold tracking-[0.3em] tabular-nums">{record.code}</p>
          {view === 'mine' && <p className="text-xs text-zinc-500">{TRADE_SHOW_CODE_TEXT}</p>}
        </div>
      )}

      <div className="mt-2 grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <p className="text-[11px] uppercase text-zinc-500">{view === 'mine' ? 'აძლევ' : 'აძლევს'}</p>
          <Lines lines={record.costs} quantity={record.quantity} />
          {record.currencyCosts.map((line) => (
            <CurrencyLine key={line.currency.alias} currency={line.currency} amount={line.amount * record.quantity} />
          ))}
          {record.realCost && <RealCost text={record.realCost} quantity={record.quantity} />}
        </div>
        <div className="space-y-1.5">
          <p className="text-[11px] uppercase text-zinc-500">{view === 'mine' ? 'იღებ' : 'იღებს'}</p>
          <Lines lines={record.rewards} quantity={record.quantity} />
          {record.currencyRewards.map((line) => (
            <CurrencyLine key={line.currency.alias} currency={line.currency} amount={line.amount * record.quantity} />
          ))}
          {record.xpReward > 0 && <XpLine xp={record.xpReward * record.quantity} />}
          {record.realReward &&<RealReward text={record.realReward} quantity={record.quantity} />}
        </div>
      </div>

      {record.rejectReason && <p className="mt-2 text-xs break-words">მიზეზი: {record.rejectReason}</p>}
      <p className="mt-2 text-[11px] text-zinc-500">
        {formatTradeDeadline(record.createdAt)}
        {record.status === 'pending' && record.expiresAt && ` · ვადა ${formatTradeDeadline(record.expiresAt)}`}
      </p>

      {children && <div className="mt-2">{children}</div>}
    </li>
  );
}
