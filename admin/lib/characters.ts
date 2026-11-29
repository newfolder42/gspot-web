import { schedulePresence, tbilisiMoment, type SchedulePeriod } from '@/lib/character-schedule';
import { query } from '@/lib/db';

// Read side of the character location tables. Writes live in actions/characters.ts.

export type CharacterPeriod = SchedulePeriod & { id: number };

export type CharacterLocationRow = {
  id: number;
  character_name: string;
  zone_name: string;
  zone_slug: string;
  zone_state: string;
  zone_visibility: string;
  name: string;
  latitude: number;
  longitude: number;
  range_m: number;
  status: string;
  created_at: Date;
  periods: CharacterPeriod[];
  /** what the map would show right now: switched on, in an active zone and within schedule */
  on_map: boolean;
};

export async function getCharacterLocations(): Promise<CharacterLocationRow[]> {
  const res = await query<Omit<CharacterLocationRow, 'on_map'>>(
    `select l.id, zc.name as character_name, z.name as zone_name, z.slug as zone_slug,
            z.state as zone_state, z.visibility as zone_visibility,
            l.name, l.latitude, l.longitude, l.range_m, l.status, l.created_at,
            coalesce((
              select json_agg(json_build_object(
                       'id', p.id,
                       'startsOn', to_char(p.starts_on, 'YYYY-MM-DD'),
                       'endsOn', to_char(p.ends_on, 'YYYY-MM-DD'),
                       'weekdays', p.weekdays,
                       'fromTime', to_char(p.from_time, 'HH24:MI'),
                       'toTime', to_char(p.to_time, 'HH24:MI')
                     ) order by p.id)
              from character_location_periods p
              where p.location_id = l.id
            ), '[]'::json) as periods
     from character_locations l
     join zone_quest_characters zc on zc.id = l.character_id
     join zones z on z.id = zc.zone_id
     order by l.id desc`
  );

  const now = tbilisiMoment();
  return res.rows.map((l) => ({
    ...l,
    on_map: l.status === 'active' && l.zone_state === 'active' && schedulePresence(l.periods, now).present,
  }));
}
