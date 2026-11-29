'use client';

import { useCallback, useEffect, useState } from 'react';
import { cancelTradeAction, loadTradeListsAction, reviewTradeAction } from '@/actions/trades';
import TradeRecord from '@/components/trade/trade-record';
import {
  REVIEW_REFUSAL_LABELS,
  TRADE_REJECT_REASON_MAX,
  type ReviewDecision,
  type TradeListsType,
  type TradeRecordType,
} from '@/types/trade';

/** How often a waiting list asks again while the page is in view. */
const REFRESH_MS = 30_000;

export type TradeTab = 'mine' | 'approvals';

const buttonClass = 'cursor-pointer rounded-md px-3 py-1.5 text-sm disabled:opacity-50';

/** The approver's side of one request: accept, or reject with an optional reason. */
function ReviewButtons({
  record,
  busy,
  onReview,
}: {
  record: TradeRecordType;
  busy: boolean;
  onReview: (decision: ReviewDecision, reason?: string) => void;
}) {
  const [asking, setAsking] = useState<ReviewDecision | null>(null);
  const [reason, setReason] = useState('');

  if (asking === null) {
    return (
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setAsking('reject')}
          disabled={busy}
          className={`${buttonClass} bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200`}
        >
          უარყოფა
        </button>
        <button
          type="button"
          onClick={() => setAsking('approve')}
          disabled={busy}
          className={`${buttonClass} bg-teal-600 font-semibold text-white hover:bg-teal-700`}
        >
          დადასტურება
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {asking === 'approve' ? (
        <p className="text-sm">
          შეადარე კოდი {record.code}. დადასტურების შემდეგ ნივთები ჩამოეჭრება და გაუქმება ვეღარ მოხდება.
        </p>
      ) : (
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={TRADE_REJECT_REASON_MAX}
          placeholder="მიზეზი (არასავალდებულო)"
          aria-label="უარყოფის მიზეზი"
          className="w-full h-9 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-sm"
        />
      )}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setAsking(null)}
          disabled={busy}
          className={`${buttonClass} text-zinc-600 dark:text-zinc-300`}
        >
          უკან
        </button>
        <button
          type="button"
          onClick={() => onReview(asking, reason)}
          disabled={busy}
          className={`${buttonClass} font-semibold text-white ${asking === 'approve' ? 'bg-teal-600 hover:bg-teal-700' : 'bg-red-600 hover:bg-red-700'}`}
        >
          {asking === 'approve' ? 'ვადასტურებ' : 'უარვყოფ'}
        </button>
      </div>
    </div>
  );
}

/** My trades and requests, and for approvers the requests waiting for them. */
export default function TradeLists({ initial, initialTab }: { initial: TradeListsType; initialTab: TradeTab }) {
  const [lists, setLists] = useState(initial);
  const [tab, setTab] = useState<TradeTab>(initialTab);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // a failed reload keeps what is on screen
  const load = useCallback(
    () =>
      loadTradeListsAction().then(
        (next) => {
          if (next) setLists(next);
        },
        () => {},
      ),
    [],
  );

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  async function act(work: () => Promise<string | null>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setError(await work());
      await load();
    } catch {
      setError(REVIEW_REFUSAL_LABELS.error);
    } finally {
      setBusy(false);
    }
  }

  const cancel = (tradeId: number) => {
    if (!window.confirm('გავაუქმო მოთხოვნა?')) return;
    void act(async () => ((await cancelTradeAction(tradeId)) ? null : 'მოთხოვნა უკვე აღარ ელოდება'));
  };

  const review = (tradeId: number, decision: ReviewDecision, reason?: string) =>
    void act(async () => {
      const result = await reviewTradeAction(tradeId, decision, reason);
      return result.success ? null : REVIEW_REFUSAL_LABELS[result.reason];
    });

  const shown: TradeTab = lists.canApprove ? tab : 'mine';
  const wanted = code.trim();
  const approvals = wanted ? lists.approvals.filter((r) => r.code?.startsWith(wanted)) : lists.approvals;

  const tabButton = (id: TradeTab, label: string) => (
    <button
      type="button"
      onClick={() => {
        setTab(id);
        setError(null);
      }}
      aria-pressed={shown === id}
      className={`cursor-pointer rounded-full border px-4 py-1.5 text-sm font-medium ${
        shown === id
          ? 'border-teal-600 bg-teal-600 text-white'
          : 'border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-3">
      {lists.canApprove && (
        <div className="flex flex-wrap gap-2">
          {tabButton('mine', 'ჩემი გაცვლები')}
          {tabButton('approvals', `დასადასტურებელი (${lists.approvals.length})`)}
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {shown === 'mine' ? (
        lists.mine.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500">ჯერ არცერთი გაცვლა არ გაქვს</p>
        ) : (
          <ul className="space-y-2">
            {lists.mine.map((record) => (
              <TradeRecord key={record.id} record={record} view="mine">
                {record.status === 'pending' && (
                  <button
                    type="button"
                    onClick={() => cancel(record.id)}
                    disabled={busy}
                    className="cursor-pointer text-sm text-red-600 dark:text-red-400 hover:underline disabled:opacity-50"
                  >
                    მოთხოვნის გაუქმება
                  </button>
                )}
              </TradeRecord>
            ))}
          </ul>
        )
      ) : (
        <>
          <input
            type="search"
            inputMode="numeric"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="კოდით ძებნა"
            aria-label="მოთხოვნის კოდით ძებნა"
            className="h-9 w-44 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-sm text-zinc-900 dark:text-zinc-100"
          />
          {approvals.length === 0 ? (
            <p className="py-6 text-center text-sm text-zinc-500">
              {wanted ? 'ასეთი კოდით მოთხოვნა არ არის' : 'დასადასტურებელი არაფერია'}
            </p>
          ) : (
            <ul className="space-y-2">
              {approvals.map((record) => (
                <TradeRecord key={record.id} record={record} view="approval">
                  <ReviewButtons
                    record={record}
                    busy={busy}
                    onReview={(decision, reason) => review(record.id, decision, reason)}
                  />
                </TradeRecord>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
