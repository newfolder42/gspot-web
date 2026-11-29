import { Field, inputClass } from '@/components/ui';
import { WEEKDAY_LABELS } from '@/lib/labels';

/** One schedule row's fields. An empty one does not narrow when the character is there. */
export default function ScheduleFields() {
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field label="თარიღიდან">
          <input name="startsOn" type="date" className={inputClass} />
        </Field>
        <Field label="თარიღამდე (ჩათვლით)">
          <input name="endsOn" type="date" className={inputClass} />
        </Field>
      </div>

      <fieldset className="space-y-1">
        <legend className="text-sm font-medium text-zinc-700 dark:text-zinc-200">კვირის დღეები</legend>
        <div className="flex flex-wrap gap-3">
          {WEEKDAY_LABELS.map((label, index) => (
            <label key={label} className="flex items-center gap-1 text-sm text-zinc-700 dark:text-zinc-200">
              <input type="checkbox" name="weekdays" value={index + 1} />
              {label}
            </label>
          ))}
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">არცერთი მონიშნული: ყველა დღე</p>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <Field label="საათიდან">
          <input name="fromTime" type="time" className={inputClass} />
        </Field>
        <Field label="საათამდე">
          <input name="toTime" type="time" className={inputClass} />
        </Field>
      </div>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        თბილისის დრო. ორივე ცარიელი: მთელი დღე. თუ დასრულება დაწყებაზე ადრეა, საათები შუაღამეს გადადის, ხოლო
        თარიღი და დღე დაწყების დღეს ეხება.
      </p>
    </>
  );
}
