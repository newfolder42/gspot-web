'use server';

import { getMapCharacters } from '@/lib/characterMap';
import { getCurrentUser } from '@/lib/session';
import type { MapCharacterType } from '@/types/character-map';

/** The characters on the map now, for the signed-in user. null when it cannot be told. */
export async function loadMapCharactersAction(): Promise<MapCharacterType[] | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  return getMapCharacters(user.userId);
}
