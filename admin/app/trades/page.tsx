import Link from 'next/link';
import { DataGrid, inputClass, PageHeader, primaryButtonClass } from '@/components/ui';
import { findUser } from '@/lib/activities';
import { formatDateTime } from '@/lib/dates';
import { TRADE_STATUS_LABELS, TRADE_STATUSES, type TradeStatus } from '@/lib/labels';
import { accountUrl } from '@/lib/links';
import { getTrades, TRADES_LIMIT, type TradeCurrencyTerm, type TradeRow, type TradeTerm } from '@/lib/offers';

export const dynamic = 'force-dynamic';

/** One side of a trade, multiplied out by how many exchanges were taken. */
function termsCell(
  terms: TradeTerm[],
  quantity: number,
  real?: string | null,
  currencies: TradeCurrencyTerm[] = [],
  xp = 0
) {
  return (
    <ul className="text-xs space-y-0.5">
      {terms.map((t) => (
        <li key={t.itemId}>
          {t.name} × {t.quantity * quantity}
        </li>
      ))}
      {currencies.map((c) => (
        <li key={c.currencyId} className="text-amber-600 dark:text-amber-400">
          {c.name} × {(c.amount * quantity).toLocaleString()}
        </li>
      ))}
      {xp > 0 && <li className="text-violet-600 dark:text-violet-400">{(xp * quantity).toLocaleString()} გმ</li>}
      {real && (
        <li className="max-w-xs font-medium text-amber-600 dark:text-amber-400">
          {real}
          {quantity > 1 && ` × ${quantity}`}
        </li>
      )}
    </ul>
  );
}

/** Where it stands, and for a request who decided and when, or the code it still waits with. */
function statusCell(t: TradeRow) {
  return (
    <div className="space-y-0.5">
      <div className="whitespace-nowrap">{TRADE_STATUS_LABELS[t.status as TradeStatus] ?? t.status}</div>
      <div className="text-xs text-zinc-500 dark:text-zinc-400">
        {t.status === 'pending' && (
          <div>
            კოდი {t.code} · ვადა {formatDateTime(t.expires_at)}
          </div>
        )}
        {t.reviewer_alias && (
          <div>
            &apos;{t.reviewer_alias} · {formatDateTime(t.reviewed_at)}
          </div>
        )}
        {t.reject_reason && <div className="max-w-xs">მიზეზი: {t.reject_reason}</div>}
      </div>
    </div>
  );
}

function characterCell(t: TradeRow) {
  return (
    <div>
      <div>{t.character_name ?? '-'}</div>
      <div className="text-xs text-zinc-500 dark:text-zinc-400">{t.zone_name}</div>
    </div>
  );
}

export default async function TradesPage({
  searchParams,
}: {
  searchParams: Promise<{ user?: string; offer?: string; status?: string }>;
}) {
  const { user: term = '', offer = '', status: wanted = '' } = await searchParams;
  const status = (TRADE_STATUSES as readonly string[]).includes(wanted) ? wanted : null;
  const userTerm = term.trim();
  const user = userTerm ? await findUser(userTerm) : null;
  const unknownUser = userTerm !== '' && user === null;
  const offerId = /^\d+$/.test(offer) ? Number(offer) : null;
  const rows = unknownUser ? [] : await getTrades(user?.id ?? null, offerId, status);

  return (
    <>
      <PageHeader title="გაცვლები" count={rows.length}>
        {offerId !== null && (
          <Link href="/trades" className="text-sm underline underline-offset-2 text-zinc-600 dark:text-zinc-300">
            ყველა შეთავაზება
          </Link>
        )}
      </PageHeader>

      <form method="get" className="flex flex-wrap items-end gap-3 mb-4">
        {offerId !== null && <input type="hidden" name="offer" value={offerId} />}
        <label className="block space-y-1">
          <span className="block text-sm font-medium text-zinc-700 dark:text-zinc-200">მომხმარებელი</span>
          <input name="user" defaultValue={userTerm} placeholder="სახელი ან ID" className={`${inputClass} w-56`} />
        </label>
        <label className="block space-y-1">
          <span className="block text-sm font-medium text-zinc-700 dark:text-zinc-200">სტატუსი</span>
          <select name="status" defaultValue={status ?? ''} className={`${inputClass} w-56`}>
            <option value="">ყველა</option>
            {TRADE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {TRADE_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={primaryButtonClass}>
          ძებნა
        </button>
      </form>

      {unknownUser && <p className="mb-4 text-sm text-red-600 dark:text-red-400">მომხმარებელი ვერ მოიძებნა</p>}
      {rows.length >= TRADES_LIMIT && (
        <p className="mb-4 text-sm text-zinc-500 dark:text-zinc-400">ნაჩვენებია უახლესი {TRADES_LIMIT}</p>
      )}

      <DataGrid
        rows={rows}
        rowKey={(t) => t.id}
        columns={[
          { header: 'ID', cell: (t) => t.id },
          { header: 'დრო', cell: (t) => formatDateTime(t.created_at), className: 'whitespace-nowrap' },
          {
            header: 'მომხმარებელი',
            cell: (t) => (
              <span>
                <a
                  href={accountUrl(t.user_alias)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 hover:opacity-80"
                >
                  &apos;{t.user_alias}
                </a>{' '}
                <span className="text-zinc-400">#{t.user_id}</span>
              </span>
            ),
          },
          { header: 'პერსონაჟი', cell: characterCell },
          {
            header: 'შეთავაზება',
            cell: (t) => (t.offer_id === null ? 'წაშლილი' : `#${t.offer_id} ${t.offer_title ?? ''}`),
          },
          { header: 'სტატუსი', cell: statusCell },
          { header: 'რაოდენობა', cell: (t) => t.quantity },
          {
            header: 'ფასი',
            cell: (t) => termsCell(t.terms.costs, t.quantity, t.terms.realCost, t.terms.currencies?.costs),
          },
          {
            header: 'ჯილდო',
            cell: (t) =>
              termsCell(t.terms.rewards, t.quantity, t.terms.real, t.terms.currencies?.rewards, t.terms.xp),
          },
          { header: 'საიდან', cell: (t) => t.client },
          {
            header: 'მანძილი',
            cell: (t) =>
              `${t.distance_m} მ${t.accuracy_m === null ? '' : ` (სიზუსტე ${Math.round(t.accuracy_m)} მ)`}`,
            className: 'whitespace-nowrap',
          },
        ]}
      />
    </>
  );
}
