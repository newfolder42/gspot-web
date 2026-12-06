'use server';

import { z } from 'zod';
import {
  dbFailure,
  DONE,
  fail,
  firstError,
  GENERIC_ERROR,
  nameField,
  refresh,
  withSequenceRepair,
} from '@/lib/action-utils';
import { query } from '@/lib/db';
import { ACTIVE_STATUSES, type ActiveStatus } from '@/lib/labels';
import type { ActionState } from '@/types/action';

// Currencies. A new one is added here; its name, icon and order are fixed by hand in SQL, and
// switching one off hides it from wallets and from every offer that uses it.

const currencySchema = z.object({
  alias: z
    .string()
    .trim()
    .min(1, 'Alias სავალდებულოა')
    .max(40, 'Alias მაქსიმუმ 40 სიმბოლოა')
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Alias: მხოლოდ პატარა ლათინური ასოები, ციფრები და ტირე'),
  name: nameField(60),
  sortOrder: z.preprocess(
    (v) => (v === '' || v === null ? 10 : v),
    z.coerce.number({ error: 'რიგი უნდა იყოს მთელი რიცხვი' }).int('რიგი უნდა იყოს მთელი რიცხვი')
  ),
});

export async function createCurrency(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = currencySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(firstError(parsed.error));

  const { alias, name, sortOrder } = parsed.data;
  try {
    await withSequenceRepair('currencies', () =>
      query(`insert into currencies (alias, name, sort_order) values ($1, $2, $3)`, [alias, name, sortOrder])
    );
  } catch (err) {
    return dbFailure(err, { currencies_alias_key: 'ასეთი alias უკვე არსებობს' });
  }

  refresh();
  return DONE;
}

export async function setCurrencyStatus(currencyId: number, status: ActiveStatus): Promise<ActionState> {
  if (!Number.isInteger(currencyId) || !ACTIVE_STATUSES.includes(status)) return fail(GENERIC_ERROR);

  try {
    await query(`update currencies set status = $2 where id = $1`, [currencyId, status]);
  } catch (err) {
    return dbFailure(err);
  }

  refresh();
  return DONE;
}
