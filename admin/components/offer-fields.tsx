import { Field, inputClass } from '@/components/ui';
import {
  LIMIT_PERIOD_LABELS,
  LIMIT_PERIODS,
  OFFER_CURRENCY_SLOTS,
  OFFER_LINE_SLOTS,
  TRADE_MODE_LABELS,
  TRADE_MODES,
} from '@/lib/labels';
import type { OfferCurrencyOption, OfferCurrencyRow, OfferItemOption, OfferRow } from '@/lib/offers';

/** One side of an offer: a few rows of item and quantity. Field names match actions/offers.ts. */
export function OfferLineFields({
  side,
  legend,
  items,
  currencies,
}: {
  side: 'cost' | 'reward';
  legend: string;
  items: OfferItemOption[];
  currencies: OfferCurrencyOption[];
}) {
  // only a tradable item can be asked for
  const choices = side === 'cost' ? items.filter((i) => i.tradable) : items;

  return (
    <fieldset className="space-y-2 rounded-md border border-zinc-200 dark:border-zinc-700 p-3">
      <legend className="px-1 text-sm font-medium text-zinc-700 dark:text-zinc-200">{legend}</legend>
      {Array.from({ length: OFFER_LINE_SLOTS }, (_, slot) => (
        <div key={slot} className="grid grid-cols-[1fr_6rem] gap-2">
          <select name={`${side}Item${slot}`} defaultValue="" aria-label={`${legend}: ნივთი`} className={inputClass}>
            <option value="">-</option>
            {choices.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({i.alias}){i.stackable ? '' : ' · ერთეული'}
              </option>
            ))}
          </select>
          <input
            name={`${side}Quantity${slot}`}
            type="number"
            min={1}
            step={1}
            defaultValue={1}
            aria-label={`${legend}: რაოდენობა`}
            className={inputClass}
          />
        </div>
      ))}
      <CurrencyRows side={side} legend={legend} currencies={currencies} />
      {side === 'cost' && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          სიაში მხოლოდ გასაცვლელად მონიშნული ნივთებია
        </p>
      )}
    </fieldset>
  );
}

/** The currency rows of one side, filled with what the offer has now when it is being edited. */
function CurrencyRows({
  side,
  legend,
  currencies,
  lines = [],
}: {
  side: 'cost' | 'reward';
  legend: string;
  currencies: OfferCurrencyOption[];
  lines?: OfferCurrencyRow[];
}) {
  return Array.from({ length: OFFER_CURRENCY_SLOTS }, (_, slot) => {
    const line = lines[slot];
    // a switched-off currency is not among the choices, but saving must not silently drop it
    const missing = line && !currencies.some((c) => c.id === line.currency_id);

    return (
      <div key={`currency-${slot}`} className="grid grid-cols-[1fr_6rem] gap-2">
        <select
          name={`${side}Currency${slot}`}
          defaultValue={line?.currency_id ?? ''}
          aria-label={`${legend}: ვალუტა`}
          className={inputClass}
        >
          <option value="">-</option>
          {missing && <option value={line.currency_id}>{line.currency_name}</option>}
          {currencies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.alias})
            </option>
          ))}
        </select>
        <input
          name={`${side}CurrencyAmount${slot}`}
          type="number"
          min={1}
          step={1}
          defaultValue={line?.amount ?? 1}
          aria-label={`${legend}: ვალუტის რაოდენობა`}
          className={inputClass}
        />
      </div>
    );
  });
}

/** An existing offer's price and payout in currency, the parts of the exchange that can be edited. */
export function OfferCurrencyFields({ offer, currencies }: { offer: OfferRow; currencies: OfferCurrencyOption[] }) {
  const sides = [
    { side: 'cost', legend: 'მომხმარებელი აძლევს', lines: offer.currency_costs },
    { side: 'reward', legend: 'მომხმარებელი იღებს', lines: offer.currency_rewards },
  ] as const;

  return sides.map(({ side, legend, lines }) => (
    <fieldset key={side} className="space-y-2 rounded-md border border-zinc-200 dark:border-zinc-700 p-3">
      <legend className="px-1 text-sm font-medium text-zinc-700 dark:text-zinc-200">{legend}</legend>
      <CurrencyRows side={side} legend={legend} currencies={currencies} lines={lines} />
    </fieldset>
  ));
}

/** Whether an approver is needed, and the real thing given. Both are fixed once created. */
export function OfferModeFields() {
  return (
    <>
      <Field
        label="გაცვლის ტიპი"
        required
        hint="დასადასტურებელი: ნივთები გადაეცემა მხოლოდ დამდასტურებლის თანხმობის შემდეგ"
      >
        <select name="mode" defaultValue="auto" className={inputClass}>
          {TRADE_MODES.map((m) => (
            <option key={m} value={m}>
              {TRADE_MODE_LABELS[m]}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label="რეალური ჯილდო"
        hint="არასავალდებულო, მაგ. 50 ლარიანი ვაუჩერი. მხოლოდ დასადასტურებელ შეთავაზებაზე"
      >
        <input name="realReward" maxLength={200} className={inputClass} />
      </Field>
      <Field
        label="რეალური გადასახდელი"
        hint="არასავალდებულო, მაგ. პლასტმასის ბოთლი. მომხმარებელი მას დამდასტურებელს გადასცემს. მხოლოდ დასადასტურებელ შეთავაზებაზე"
      >
        <input name="realCost" maxLength={200} className={inputClass} />
      </Field>
      <Field
        label="გამოცდილება (გმ)"
        hint="არასავალდებულო, ერთ გაცვლაზე. საჭიროებს ლიმიტს ქვემოთ"
      >
        <input name="xpReward" type="number" min={0} step={1} defaultValue={0} className={inputClass} />
      </Field>
    </>
  );
}

/** Everything about an offer that can still change after it exists. */
export function OfferTermFields({ offer }: { offer?: OfferRow }) {
  return (
    <>
      <Field label="სათაური" hint="არასავალდებულო. ჩანს გაცვლის ფანჯარაში">
        <input name="title" maxLength={120} defaultValue={offer?.title ?? ''} className={inputClass} />
      </Field>

      <Field
        label="მარაგი (რამდენი გაცვლა)"
        hint={
          offer
            ? `უკვე გაცვლილია ${offer.stock_used}, დაჯავშნილია ${offer.stock_waiting}. ცარიელი: ულიმიტო`
            : 'ცარიელი: ულიმიტო'
        }
      >
        <input
          name="stockTotal"
          type="number"
          min={offer ? offer.stock_used + offer.stock_waiting : 0}
          step={1}
          defaultValue={offer?.stock_total ?? ''}
          className={inputClass}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="ლიმიტი ერთ მომხმარებელზე">
          <input
            name="perUserLimit"
            type="number"
            min={1}
            step={1}
            defaultValue={offer?.per_user_limit ?? ''}
            className={inputClass}
          />
        </Field>
        <Field label="ლიმიტის პერიოდი">
          <select name="limitPeriod" defaultValue={offer?.limit_period ?? ''} className={inputClass}>
            <option value="">-</option>
            {LIMIT_PERIODS.map((p) => (
              <option key={p} value={p}>
                {LIMIT_PERIOD_LABELS[p]}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="თარიღიდან">
          <input name="startsOn" type="date" defaultValue={offer?.starts_on ?? ''} className={inputClass} />
        </Field>
        <Field label="თარიღამდე (ჩათვლით)">
          <input name="endsOn" type="date" defaultValue={offer?.ends_on ?? ''} className={inputClass} />
        </Field>
      </div>

      <Field label="რიგითობა">
        <input name="sortOrder" type="number" step={1} defaultValue={offer?.sort_order ?? 10} className={inputClass} />
      </Field>
    </>
  );
}
