import Link from 'next/link';
import { createOffer, setOfferStatus, updateOffer } from '@/actions/offers';
import ActionForm from '@/components/action-form';
import CreateModal from '@/components/create-modal';
import ItemIcon from '@/components/item-icon';
import {
  OfferCurrencyFields,
  OfferLineFields,
  OfferModeFields,
  OfferTermFields,
} from '@/components/offer-fields';
import StatusToggle from '@/components/status-toggle';
import { DataGrid, Field, inputClass, PageHeader } from '@/components/ui';
import { formatDateTime } from '@/lib/dates';
import { getCharacterOptions } from '@/lib/inventory';
import {
  ACTIVE_STATUS_LABELS,
  itemQualityColor,
  LIMIT_PERIOD_LABELS,
  TRADE_MODE_LABELS,
  type ActiveStatus,
  type LimitPeriod,
  type TradeMode,
} from '@/lib/labels';
import {
  getOfferCurrencyOptions,
  getOfferItemOptions,
  getOffers,
  type OfferCurrencyRow,
  type OfferLineRow,
  type OfferRow,
} from '@/lib/offers';

export const dynamic = 'force-dynamic';

function linesCell(lines: OfferLineRow[], showHolders: boolean) {
  return (
    <ul className="space-y-1">
      {lines.map((l) => (
        <li key={l.item_id} className="flex items-center gap-2">
          <ItemIcon url={l.item_icon_url} name={l.item_name} />
          <div className="text-xs">
            <div className="font-medium" style={{ color: itemQualityColor(l.item_quality) }}>
              {l.item_name} × {l.quantity}
            </div>
            {showHolders && <div className="text-zinc-500 dark:text-zinc-400">მფლობელი: {l.holders}</div>}
            {(l.item_status !== 'active' || (showHolders && !l.tradable)) && (
              <div className="text-red-600 dark:text-red-400">შეთავაზება დამალულია: ნივთი ვეღარ გაიცვლება</div>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function currencyLinesCell(lines: OfferCurrencyRow[]) {
  return lines.map((l) => (
    <div key={l.currency_id} className="text-xs font-medium text-amber-600 dark:text-amber-400">
      {l.currency_name} × {l.amount.toLocaleString()}
      {l.currency_status !== 'active' && (
        <span className="block text-red-600 dark:text-red-400">შეთავაზება დამალულია: ვალუტა გამორთულია</span>
      )}
    </div>
  ));
}

function stockUse(o: OfferRow) {
  return (
    <div className="text-xs text-zinc-500 dark:text-zinc-400">
      <div>გაცვლილი: {o.stock_used}</div>
      {o.stock_waiting > 0 && <div>დაჯავშნილი: {o.stock_waiting}</div>}
    </div>
  );
}

/** Exchanges left, with a warning when more people hold the price than can still be served. */
function stockCell(o: OfferRow) {
  if (o.stock_total === null) {
    return (
      <div>
        <div>ულიმიტო</div>
        {stockUse(o)}
      </div>
    );
  }

  const remaining = Math.max(0, o.stock_total - o.stock_used - o.stock_waiting);
  const holders = Math.max(0, ...o.costs.map((c) => c.holders));
  return (
    <div>
      <div className="font-medium">
        {remaining} / {o.stock_total}
      </div>
      {stockUse(o)}
      {holders > remaining && (
        <div className="text-xs text-amber-600 dark:text-amber-400">მფლობელი მეტია, ვიდრე დარჩენილი მარაგი</div>
      )}
    </div>
  );
}

function datesText(o: OfferRow): string {
  if (o.starts_on && o.ends_on) return `${o.starts_on} → ${o.ends_on}`;
  if (o.starts_on) return `${o.starts_on}-დან`;
  if (o.ends_on) return `${o.ends_on}-მდე`;
  return '-';
}

export default async function OffersPage() {
  const [offers, characters, items, currencies] = await Promise.all([
    getOffers(),
    getCharacterOptions(),
    getOfferItemOptions(),
    getOfferCurrencyOptions(),
  ]);

  return (
    <>
      <PageHeader title="გაცვლის შეთავაზებები" count={offers.length}>
        <CreateModal label="დამატება" title="ახალი შეთავაზება">
          <ActionForm action={createOffer}>
            <Field label="პერსონაჟი" required>
              <select name="characterId" required defaultValue="" className={inputClass}>
                <option value="" disabled>
                  აირჩიე პერსონაჟი
                </option>
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.zone_name} » {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <OfferLineFields side="cost" legend="მომხმარებელი აძლევს" items={items} currencies={currencies} />
            <OfferLineFields side="reward" legend="მომხმარებელი იღებს" items={items} currencies={currencies} />
            <OfferModeFields />
            <OfferTermFields />
            <Field label="სტატუსი" required>
              <select name="status" defaultValue="active" className={inputClass}>
                {(Object.keys(ACTIVE_STATUS_LABELS) as ActiveStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {ACTIVE_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </Field>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              ნივთები, გამოცდილება, ტიპი და რეალური ჯილდო/გადასახდელი შექმნის შემდეგ აღარ იცვლება. შესაცვლელად გამორთე და
              შექმენი ახალი.
            </p>
          </ActionForm>
        </CreateModal>
      </PageHeader>

      <DataGrid
        rows={offers}
        rowKey={(o) => o.id}
        columns={[
          { header: 'ID', cell: (o) => o.id },
          {
            header: 'პერსონაჟი',
            cell: (o) => (
              <div>
                <div className="font-medium">{o.character_name}</div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">{o.zone_name}</div>
                {o.place_count === 0 && (
                  <Link href="/characters" className="text-xs text-red-600 dark:text-red-400 underline">
                    რუკაზე ადგილი არ აქვს
                  </Link>
                )}
              </div>
            ),
          },
          { header: 'სათაური', cell: (o) => o.title ?? '-' },
          {
            header: 'აძლევს',
            cell: (o) => (
              <div className="space-y-1">
                {linesCell(o.costs, true)}
                {currencyLinesCell(o.currency_costs)}
                {o.real_cost && (
                  <div className="max-w-xs text-xs font-medium text-amber-600 dark:text-amber-400">
                    რეალური: {o.real_cost}
                  </div>
                )}
              </div>
            ),
          },
          {
            header: 'იღებს',
            cell: (o) => (
              <div className="space-y-1">
                {linesCell(o.rewards, false)}
                {currencyLinesCell(o.currency_rewards)}
                {o.xp_reward > 0 && (
                  <div className="text-xs font-medium text-violet-600 dark:text-violet-400">
                    {o.xp_reward.toLocaleString()} გმ
                  </div>
                )}
                {o.real_reward && (
                  <div className="max-w-xs text-xs font-medium text-amber-600 dark:text-amber-400">
                    რეალური: {o.real_reward}
                  </div>
                )}
              </div>
            ),
          },
          {
            header: 'ტიპი',
            cell: (o) => (
              <div>
                {TRADE_MODE_LABELS[o.mode as TradeMode] ?? o.mode}
                {o.mode === 'manual' && (
                  <Link href="/approvers" className="block text-xs underline underline-offset-2">
                    დამდასტურებლები
                  </Link>
                )}
              </div>
            ),
          },
          { header: 'მარაგი', cell: stockCell },
          {
            header: 'ლიმიტი',
            cell: (o) =>
              o.per_user_limit === null
                ? '-'
                : `${o.per_user_limit} ${LIMIT_PERIOD_LABELS[o.limit_period as LimitPeriod]}`,
            className: 'whitespace-nowrap',
          },
          { header: 'ვადა', cell: datesText, className: 'whitespace-nowrap' },
          {
            header: 'სტატუსი',
            cell: (o) => (
              <StatusToggle
                label={`შეთავაზება ${o.id}`}
                status={o.status}
                action={setOfferStatus.bind(null, o.id)}
              />
            ),
          },
          {
            header: 'გაცვლები',
            cell: (o) => (
              <Link href={`/trades?offer=${o.id}`} className="underline underline-offset-2">
                {o.trade_count} ({o.trader_count} ადამიანი)
              </Link>
            ),
            className: 'whitespace-nowrap',
          },
          { header: 'რიგითობა', cell: (o) => o.sort_order },
          { header: 'თარიღი', cell: (o) => formatDateTime(o.created_at), className: 'whitespace-nowrap' },
          {
            header: 'მოქმედებები',
            cell: (o) => (
              <CreateModal edit label="რედაქტირება" title={`შეთავაზება ${o.id}`}>
                <ActionForm action={updateOffer}>
                  <input type="hidden" name="offerId" value={o.id} />
                  <OfferCurrencyFields offer={o} currencies={currencies} />
                  <OfferTermFields offer={o} />
                </ActionForm>
              </CreateModal>
            ),
          },
        ]}
      />
    </>
  );
}
