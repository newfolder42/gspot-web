/** Mirrors web src/types/character-map.ts. */

/** A character at one of its locations, there now or later — one entry per location. */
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
  /** the hours in force now (Tbilisi); null means all day, or not there now */
  hours: { from: string; to: string } | null;
  /** there right now */
  active: boolean;
  /** when it next appears, set only while it is not there; a null time is an all-day one */
  opens: { date: string; time: string | null } | null;
  /** seven days from today; null means always there */
  week: { date: string; hours: 'all' | { from: string; to: string }[] }[] | null;
};

export const MAP_CHARACTERS_REFRESH_MS = 60_000;

export const MAP_IN_RANGE_LABEL = 'ახლოს ხარ';

const WEEKDAYS = ['კვირა', 'ორშაბათი', 'სამშაბათი', 'ოთხშაბათი', 'ხუთშაბათი', 'პარასკევი', 'შაბათი'];
const ON_WEEKDAYS = ['კვირას', 'ორშაბათს', 'სამშაბათს', 'ოთხშაბათს', 'ხუთშაბათს', 'პარასკევს', 'შაბათს'];

export const MAP_HERE_LABEL = 'ადგილზეა';
export const MAP_AWAY_LABEL = 'არ იმყოფება ადგილზე';
export const MAP_HOURS_LABEL = 'საათები';
export const MAP_ACTIVE_FILTER_LABEL = 'ახლა აქტიური';
export const MAP_NO_MATCH_TEXT = 'ამ ფილტრით პერსონაჟი არ ჩანს';

// dates arrive as bare YYYY-MM-DD, so they are read in UTC where no zone can shift them
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** The text beside "here" / "not here": until when, or when it comes. */
export function formatMapStatusDetail({ active, hours, opens, week }: MapCharacterType): string {
  if (active) {
    if (hours) return `${hours.to}-მდე`;
    return week ? 'მთელი დღე' : 'ყოველთვის';
  }
  if (!opens) return '';

  const daysAhead = week ? week.findIndex((day) => day.date === opens.date) : -1;
  const day =
    daysAhead === 0
      ? 'დღეს'
      : daysAhead === 1
        ? 'ხვალ'
        : daysAhead > 1
          ? ON_WEEKDAYS[weekdayOf(opens.date)]
          : `${opens.date.slice(8, 10)}.${opens.date.slice(5, 7)}`;
  return `ხელმისაწვდომია ${day}${opens.time ? ` ${opens.time}-ზე` : ''}`;
}

/** The week as label and hours, today first. */
export function formatMapWeek(week: NonNullable<MapCharacterType['week']>): { day: string; hours: string }[] {
  return week.map(({ date, hours }, index) => ({
    day: index === 0 ? 'დღეს' : WEEKDAYS[weekdayOf(date)],
    hours:
      hours === 'all'
        ? 'მთელი დღე'
        : hours.length === 0
          ? '--:--'
          : hours.map((h) => `${h.from} - ${h.to}`).join(', '),
  }));
}

export type MapCharacterFilter = { activeOnly: boolean; characterIds: number[] };

/** One entry per character, for the filter chips. */
export function mapFilterOptions(characters: MapCharacterType[]): MapCharacterType[] {
  return [...new Map(characters.map((c) => [c.characterId, c])).values()];
}

/** No picked character means all of them; a pick that has left the map is ignored. */
export function filterMapCharacters(
  characters: MapCharacterType[],
  { activeOnly, characterIds }: MapCharacterFilter
): MapCharacterType[] {
  const picked = characterIds.filter((id) => characters.some((c) => c.characterId === id));
  return characters.filter(
    (c) => (!activeOnly || c.active) && (picked.length === 0 || picked.includes(c.characterId))
  );
}

/** "85 მ" up close, "1.2 კმ" further off. */
export function formatMapDistance(meters: number): string {
  return meters < 1000 ? `${Math.round(meters)} მ` : `${(meters / 1000).toFixed(1)} კმ`;
}
