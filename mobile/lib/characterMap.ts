import { apiClient } from '@/lib/api';
import type { MapCharacterType } from '@/types/character-map';

export const characterMapApi = {
  /** The characters on the map right now, one entry per live location. */
  getCharacters: (): Promise<MapCharacterType[]> =>
    apiClient.get<{ characters: MapCharacterType[] }>('/map/characters').then((r) => r.data.characters),
};
