import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { query } from '@/lib/db';
import type { ActionState } from '@/types/action';

// What every file in actions/ shares. Not a "use server" module: those may export only async
// functions, and none of this is callable from the browser.

export const GENERIC_ERROR = 'შეცდომა მოხდა. სცადე თავიდან.';

export const DONE: ActionState = { ok: true, error: null };

export function fail(error: string): ActionState {
  return { ok: false, error };
}

// A unique violation only gets a specific message when it is the constraint the form can
// explain (a taken alias, an item already on the location). Any other one — a primary key
// colliding with a hand-inserted row that left the id sequence behind — says "try again",
// which is the right advice: the failed attempt moves the sequence on.
export function dbFailure(err: unknown, uniqueMessages: Record<string, string> = {}): ActionState {
  const { code, constraint } = err as { code?: string; constraint?: string };
  if (code === '23505' && constraint && uniqueMessages[constraint]) return fail(uniqueMessages[constraint]);
  console.error(err);
  return fail(GENERIC_ERROR);
}

type SerialTable =
  | 'item_categories'
  | 'item_types'
  | 'items'
  | 'item_locations'
  | 'item_location_groups'
  | 'item_location_items'
  | 'character_locations'
  | 'character_location_periods'
  | 'trade_offers'
  | 'trade_offer_lines'
  | 'trade_offer_currency_lines'
  | 'currencies';

// A row inserted with an explicit id (a dump, a hand-written INSERT) leaves the table's serial
// behind it, and the next create collides with that row on its primary key. Move the
// sequence up to the table's highest id and try once more instead of failing until enough
// attempts have walked past the gap. An insert that spans several tables (a location and its
// group) names all of them: a failed statement aborts its transaction, so the retry has to
// rerun the whole thing, and any one of the sequences may be the one that is behind.
export async function withSequenceRepair<T>(
  tables: SerialTable | SerialTable[],
  insert: () => Promise<T>
): Promise<T> {
  try {
    return await insert();
  } catch (err) {
    const { code, constraint } = err as { code?: string; constraint?: string };
    if (code !== '23505' || !constraint?.endsWith('_pkey')) throw err;

    for (const table of Array.isArray(tables) ? tables : [tables]) {
      await query(
        `select setval(pg_get_serial_sequence($1, 'id'), (select coalesce(max(id), 1) from ${table}))`,
        [table]
      );
    }
    return insert();
  }
}

// Pages read each other's tables (types feed the item form, items feed the loot form), so a
// change refreshes the whole tree instead of guessing which paths are affected.
export function refresh() {
  revalidatePath('/', 'layout');
}

export const nameField = (max: number) =>
  z
    .string()
    .trim()
    .min(1, 'სახელი სავალდებულოა')
    .max(max, `სახელი მაქსიმუმ ${max} სიმბოლოა`);

// Form fields arrive as strings, and an untouched number input is ''.
export const emptyToUndefined = (v: unknown) => (v === '' || v === null ? undefined : v);

export const requiredInt = (message: string) =>
  z.preprocess(emptyToUndefined, z.coerce.number({ error: message }).int(message));

export function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? GENERIC_ERROR;
}

/** Every value of a repeated form field (<select multiple>, checkboxes), blanks dropped, duplicates merged. */
export function formIds(formData: FormData, name: string): unknown[] {
  return [...new Set(formData.getAll(name).filter((v) => v !== ''))];
}
