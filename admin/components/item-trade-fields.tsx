import { Field, inputClass } from '@/components/ui';
import type { CharacterOption } from '@/lib/inventory';

/**
 * An item's trade settings, shared by the create form and the edit one: tradable, the
 * per-user lifetime limit and where the bag says to take it. Field names match
 * `tradeSettingsShape` in actions/inventory.ts.
 */
export default function ItemTradeFields({
  characters,
  tradable = false,
  lifetimeLimit = null,
  selectedIds = [],
}: {
  characters: CharacterOption[];
  tradable?: boolean;
  lifetimeLimit?: number | null;
  selectedIds?: number[];
}) {
  return (
    <fieldset className="space-y-3 rounded-md border border-zinc-200 dark:border-zinc-700 p-3">
      <legend className="px-1 text-sm font-medium text-zinc-700 dark:text-zinc-200">გაცვლა</legend>

      <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-200">
        <input name="tradable" type="checkbox" defaultChecked={tradable} />
        შეიძლება გაცვლა
      </label>

      <Field
        label="ლიმიტი ერთ მომხმარებელზე"
        hint="რამდენის მიღება შეუძლია მომხმარებელს სულ. ცარიელი: ულიმიტო, 1: მხოლოდ ერთხელ"
      >
        <input
          name="lifetimeLimit"
          type="number"
          min={1}
          step={1}
          defaultValue={lifetimeLimit ?? ''}
          className={inputClass}
        />
      </Field>

      {characters.length > 0 && (
        <Field
          label="სად იცვლება"
          hint="არასავალდებულო. ინვენტარში ჩანს მხოლოდ გასაცვლელ ნივთზე. რამდენიმეს მისანიშნად ან მოსახსნელად Ctrl + დაწკაპუნება"
        >
          <select
            name="characterIds"
            multiple
            size={Math.min(characters.length, 6)}
            defaultValue={selectedIds.map(String)}
            className={inputClass}
          >
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.zone_name} » {c.name}
              </option>
            ))}
          </select>
        </Field>
      )}
    </fieldset>
  );
}
