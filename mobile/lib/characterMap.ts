import { apiClient } from '@/lib/api';
import type { MapCharacterType } from '@/types/character-map';

export const characterMapApi = {
  /** The map's characters, closed ones included, one entry per location. */
  getCharacters: (): Promise<MapCharacterType[]> =>
    apiClient.get<{ characters: MapCharacterType[] }>('/map/characters?include=all').then((r) => r.data.characters),
};
