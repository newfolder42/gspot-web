/** Mirrors web src/types/character-map.ts. */

/** A character that is at one of its locations right now — one entry per live location. */
export type MapCharacterType = {
  locationId: number;
  characterId: number;
  characterName: string;
  characterSlug: string;
  avatarUrl: string | null;
  description: string | null;
  zoneSlug: string;
  zoneName: string;
  latitude: number;
  longitude: number;
  /** how close a user has to stand to deal with the character here */
  rangeMeters: number;
  /** today's opening hours (Tbilisi); null means all day */
  hours: { from: string; to: string } | null;
};

export const MAP_CHARACTERS_REFRESH_MS = 60_000;

export const MAP_IN_RANGE_LABEL = 'ახლოს ხარ';

export function formatMapHours(hours: MapCharacterType['hours']): string {
  return hours ? `${hours.from} - ${hours.to}` : 'მთელი დღე';
}

/** "85 მ" up close, "1.2 კმ" further off. */
export function formatMapDistance(meters: number): string {
  return meters < 1000 ? `${Math.round(meters)} მ` : `${(meters / 1000).toFixed(1)} კმ`;
}
