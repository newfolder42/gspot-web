'use server';

import { z } from 'zod';
import { findUser } from '@/lib/activities';
import { dbFailure, DONE, fail, firstError, GENERIC_ERROR, refresh, requiredInt } from '@/lib/action-utils';
import { query } from '@/lib/db';
import type { ActionState } from '@/types/action';

// Who may accept a character's trade requests, besides the zone's owner and admins.

const approverSchema = z.object({
  characterId: requiredInt('აირჩიე პერსონაჟი'),
  user: z.string().trim().min(1, 'მიუთითე მომხმარებელი'),
});

/** Only an active member of the character's zone can be added: nobody else could decide. */
export async function addApprover(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = approverSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(firstError(parsed.error));
  const { characterId, user: term } = parsed.data;

  try {
    const user = await findUser(term);
    if (!user) return fail('მომხმარებელი ვერ მოიძებნა');

    const member = await query(
      `select 1 from zone_quest_characters zc
       join zone_members m on m.zone_id = zc.zone_id and m.user_id = $2 and m.status = 'active'
       where zc.id = $1`,
      [characterId, user.id]
    );
    if (member.rowCount === 0) {
      return fail(`'${user.alias} არ არის ამ პერსონაჟის საბზონის აქტიური წევრი`);
    }

    await query(
      `insert into character_approvers (character_id, user_id) values ($1, $2)
       on conflict do nothing`,
      [characterId, user.id]
    );
  } catch (err) {
    return dbFailure(err);
  }

  refresh();
  return DONE;
}

export async function removeApprover(characterId: number, userId: number): Promise<ActionState> {
  if (!Number.isInteger(characterId) || !Number.isInteger(userId)) return fail(GENERIC_ERROR);

  try {
    await query(`delete from character_approvers where character_id = $1 and user_id = $2`, [
      characterId,
      userId,
    ]);
  } catch (err) {
    return dbFailure(err);
  }

  refresh();
  return DONE;
}
