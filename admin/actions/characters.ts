'use server';

import { z } from 'zod';
import {
  dbFailure,
  DONE,
  emptyToUndefined,
  fail,
  firstError,
  formIds,
  GENERIC_ERROR,
  nameField,
  refresh,
  requiredInt,
  withSequenceRepair,
} from '@/lib/action-utils';
import { query } from '@/lib/db';
import { ACTIVE_STATUSES, type ActiveStatus } from '@/lib/labels';
import { inGeorgia } from '@/lib/location-json';
import type { ActionState } from '@/types/action';

// Where and when zone characters can be met on the map. Characters themselves are created in
// the main app; here they are only placed.

const COORDINATES_ERROR = 'კოორდინატები უნდა იყოს ფორმატით: განედი, გრძედი';
const RANGE_ERROR = 'რადიუსი უნდა იყოს მთელი რიცხვი, 1 ან მეტი';

// One field for both numbers, in the "41.7151, 44.8271" form Google Maps copies.
const coordinatesField = z.string().transform((value, ctx) => {
  const match = value.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) {
    ctx.addIssue({ code: 'custom', message: COORDINATES_ERROR });
    return z.NEVER;
  }

  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  if (!inGeorgia(longitude, latitude)) {
    ctx.addIssue({ code: 'custom', message: 'კოორდინატები საქართველოს გარეთაა: ჯერ განედი, შემდეგ გრძედი' });
    return z.NEVER;
  }
  return { latitude, longitude };
});

const locationSchema = z.object({
  characterId: requiredInt('აირჩიე პერსონაჟი'),
  name: nameField(120),
  coordinates: coordinatesField,
  rangeM: z.preprocess(
    emptyToUndefined,
    z.coerce.number({ error: RANGE_ERROR }).int(RANGE_ERROR).min(1, RANGE_ERROR)
  ),
  status: z.enum(ACTIVE_STATUSES, { error: 'აირჩიე სტატუსი' }),
});

export async function createCharacterLocation(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = locationSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(firstError(parsed.error));

  const { characterId, name, coordinates, rangeM, status } = parsed.data;
  try {
    await withSequenceRepair('character_locations', () =>
      query(
        `insert into character_locations (character_id, name, latitude, longitude, range_m, status)
         values ($1, $2, $3, $4, $5, $6)`,
        [characterId, name, coordinates.latitude, coordinates.longitude, rangeM, status]
      )
    );
  } catch (err) {
    // includes 23503: the character was removed from the database in the meantime
    return dbFailure(err);
  }

  refresh();
  return DONE;
}

export async function setCharacterLocationStatus(locationId: number, status: ActiveStatus): Promise<ActionState> {
  if (!Number.isInteger(locationId) || !ACTIVE_STATUSES.includes(status)) return fail(GENERIC_ERROR);

  try {
    await query(`update character_locations set status = $2 where id = $1`, [locationId, status]);
  } catch (err) {
    return dbFailure(err);
  }

  refresh();
  return DONE;
}

const optionalDate = z.preprocess(emptyToUndefined, z.iso.date('თარიღი არასწორია').optional());

// <input type="time"> sends HH:MM
const optionalTime = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'დრო არასწორია')
    .optional()
);

const periodSchema = z
  .object({
    locationId: requiredInt(GENERIC_ERROR),
    startsOn: optionalDate,
    endsOn: optionalDate,
    weekdays: z.array(z.coerce.number().int().min(1).max(7)),
    fromTime: optionalTime,
    toTime: optionalTime,
  })
  // the table's own checks, said in words before the database says them in code
  .superRefine((p, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message });

    if ((p.fromTime === undefined) !== (p.toTime === undefined)) {
      issue('მიუთითე ორივე საათი, ან არცერთი');
    } else if (p.fromTime !== undefined && p.fromTime === p.toTime) {
      issue('დაწყებისა და დასრულების საათი ერთნაირია. მთელი დღისთვის ორივე ცარიელი დატოვე');
    }
    if (p.startsOn && p.endsOn && p.startsOn > p.endsOn) {
      issue('დასრულების თარიღი დაწყებამდეა');
    }
    if (!p.startsOn && !p.endsOn && p.weekdays.length === 0 && !p.fromTime && !p.toTime) {
      issue('შეავსე მინიმუმ ერთი ველი');
    }
  });

export async function createCharacterPeriod(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = periodSchema.safeParse({
    ...Object.fromEntries(formData),
    weekdays: formIds(formData, 'weekdays'),
  });
  if (!parsed.success) return fail(firstError(parsed.error));

  const { locationId, startsOn, endsOn, weekdays, fromTime, toTime } = parsed.data;
  try {
    await withSequenceRepair('character_location_periods', () =>
      query(
        `insert into character_location_periods (location_id, starts_on, ends_on, weekdays, from_time, to_time)
         values ($1, $2, $3, $4::smallint[], $5, $6)`,
        [
          locationId,
          startsOn ?? null,
          endsOn ?? null,
          // every day ticked says the same as none, and the table stores neither as a list
          weekdays.length === 0 || weekdays.length === 7 ? null : [...weekdays].sort((a, b) => a - b),
          fromTime ?? null,
          toTime ?? null,
        ]
      )
    );
  } catch (err) {
    return dbFailure(err);
  }

  refresh();
  return DONE;
}

/** Removes one schedule row. A location left with none is there all the time again. */
export async function deleteCharacterPeriod(periodId: number): Promise<ActionState> {
  if (!Number.isInteger(periodId)) return fail(GENERIC_ERROR);

  try {
    await query(`delete from character_location_periods where id = $1`, [periodId]);
  } catch (err) {
    return dbFailure(err);
  }

  refresh();
  return DONE;
}
