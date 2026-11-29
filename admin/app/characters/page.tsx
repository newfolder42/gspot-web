import { createCharacterLocation, createCharacterPeriod, setCharacterLocationStatus } from '@/actions/characters';
import ActionForm from '@/components/action-form';
import CreateModal from '@/components/create-modal';
import DeletePeriodButton from '@/components/delete-period-button';
import ScheduleFields from '@/components/schedule-fields';
import StatusToggle from '@/components/status-toggle';
import { DataGrid, Field, inputClass, PageHeader } from '@/components/ui';
import { getCharacterLocations, type CharacterLocationRow, type CharacterPeriod } from '@/lib/characters';
import { formatDateTime } from '@/lib/dates';
import { getCharacterOptions } from '@/lib/inventory';
import { ACTIVE_STATUS_LABELS, WEEKDAY_LABELS, type ActiveStatus } from '@/lib/labels';

export const dynamic = 'force-dynamic';

/** One schedule row in words, from whichever fields it fills in. */
function periodText(p: CharacterPeriod): string {
  const parts: string[] = [];

  if (p.startsOn && p.endsOn) parts.push(`${p.startsOn} → ${p.endsOn}`);
  else if (p.startsOn) parts.push(`${p.startsOn}-დან`);
  else if (p.endsOn) parts.push(`${p.endsOn}-მდე`);

  if (p.weekdays) parts.push(p.weekdays.map((d) => WEEKDAY_LABELS[d - 1]).join(', '));

  if (p.fromTime && p.toTime) {
    const overnight = p.toTime < p.fromTime ? ' (შუაღამის გადაცილებით)' : '';
    parts.push(`${p.fromTime} - ${p.toTime}${overnight}`);
  }

  return parts.join(' · ') || 'ყოველთვის';
}

function characterCell(l: CharacterLocationRow) {
  return (
    <div>
      <div className="font-medium">{l.character_name}</div>
      <div className="text-xs text-zinc-500 dark:text-zinc-400">
        {l.zone_name} ({l.zone_slug})
      </div>
      {l.zone_visibility === 'private' && (
        <div className="text-xs text-amber-600 dark:text-amber-400">დახურული საბზონა: ჩანს მხოლოდ წევრებს</div>
      )}
      {l.zone_state !== 'active' && (
        <div className="text-xs text-red-600 dark:text-red-400">საბზონა არააქტიურია</div>
      )}
    </div>
  );
}

function placeCell(l: CharacterLocationRow) {
  return (
    <div>
      <div>{l.name}</div>
      <a
        href={`https://www.google.com/maps/search/?api=1&query=${l.latitude},${l.longitude}`}
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs underline underline-offset-2 text-zinc-500 dark:text-zinc-400"
      >
        {l.latitude}, {l.longitude}
      </a>
      <div className="text-xs text-zinc-500 dark:text-zinc-400">{l.range_m} მ</div>
    </div>
  );
}

function scheduleCell(l: CharacterLocationRow) {
  return (
    <div className="space-y-2">
      {l.periods.length === 0 ? (
        <span className="text-xs text-zinc-500 dark:text-zinc-400">ყოველთვის</span>
      ) : (
        <ul className="text-xs space-y-0.5">
          {l.periods.map((p) => (
            <li key={p.id} className="flex items-start gap-1">
              <span>{periodText(p)}</span>
              <DeletePeriodButton periodId={p.id} isLast={l.periods.length === 1} />
            </li>
          ))}
        </ul>
      )}
      <CreateModal label="განრიგის დამატება" title={`განრიგი - ${l.character_name}, ${l.name}`}>
        <ActionForm action={createCharacterPeriod}>
          <input type="hidden" name="locationId" value={l.id} />
          <ScheduleFields />
        </ActionForm>
      </CreateModal>
    </div>
  );
}

export default async function CharactersPage() {
  const [locations, characters] = await Promise.all([getCharacterLocations(), getCharacterOptions()]);

  return (
    <>
      <PageHeader title="პერსონაჟები რუკაზე" count={locations.length}>
        <CreateModal label="დამატება" title="პერსონაჟის ახალი ლოკაცია">
          <ActionForm action={createCharacterLocation}>
            <Field
              label="პერსონაჟი"
              required
              hint={characters.length === 0 ? 'ჯერ პერსონაჟი შექმენი საიტზე, საბზონის მისიებში' : undefined}
            >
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
            <Field label="ადგილის სახელი" required hint="მხოლოდ ადმინში ჩანს">
              <input name="name" required maxLength={120} className={inputClass} />
            </Field>
            <Field
              label="კოორდინატები (განედი, გრძედი)"
              required
              hint="Google Maps-ზე წერტილზე მარჯვენა დაწკაპუნებით კოპირდება ზუსტად ეს ფორმატი"
            >
              <input name="coordinates" required placeholder="41.7151, 44.8271" className={inputClass} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="რადიუსი (მ)" required>
                <input name="rangeM" type="number" min={1} step={1} defaultValue={30} className={inputClass} />
              </Field>
              <Field label="სტატუსი" required>
                <select name="status" defaultValue="active" className={inputClass}>
                  {(Object.keys(ACTIVE_STATUS_LABELS) as ActiveStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {ACTIVE_STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              განრიგის გარეშე პერსონაჟი ამ ადგილზე ყოველთვის ჩანს რუკაზე. განრიგი ცხრილიდან ემატება.
            </p>
          </ActionForm>
        </CreateModal>
      </PageHeader>

      <DataGrid
        rows={locations}
        rowKey={(l) => l.id}
        columns={[
          { header: 'ID', cell: (l) => l.id },
          { header: 'პერსონაჟი', cell: characterCell },
          { header: 'ადგილი', cell: placeCell },
          {
            header: 'სტატუსი',
            cell: (l) => (
              <StatusToggle
                label={`ლოკაცია: ${l.name}`}
                status={l.status}
                action={setCharacterLocationStatus.bind(null, l.id)}
              />
            ),
          },
          { header: 'განრიგი', cell: scheduleCell },
          {
            header: 'ახლა რუკაზე',
            cell: (l) =>
              l.on_map ? (
                <span className="font-medium text-emerald-700 dark:text-emerald-300">კი</span>
              ) : (
                <span className="text-zinc-500 dark:text-zinc-400">არა</span>
              ),
          },
          { header: 'თარიღი', cell: (l) => formatDateTime(l.created_at), className: 'whitespace-nowrap' },
        ]}
      />
    </>
  );
}
