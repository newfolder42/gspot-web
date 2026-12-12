// Server-only, behind the map page's action and API route. Not a "use server" module: it
// takes an explicit userId, which decides what private zones are visible.
import { query } from '@/lib/db';
import { logerror } from '@/lib/logger';
import {
  nextOpening,
  schedulePresence,
  scheduleWeek,
  tbilisiMoment,
  type SchedulePeriod,
} from '@/lib/characterSchedule';
import type { MapCharacterType } from '@/types/character-map';

/**
 * The characters this user can find on the map now: every active location whose schedule
 * covers the current Tbilisi time (with `includeAway`, also those that open again later),
 * for characters of active zones that are public or that the
 * user is an active member of. Locations are curated by hand (tens of rows), so the whole set
 * is read and the schedule applied here.
 *
 * null means the lookup failed, which a caller must not show as "nobody is there".
 */
export async function getMapCharacters(
  userId: number,
  { includeAway = false }: { includeAway?: boolean } = {}
): Promise<MapCharacterType[] | null> {
  try {
    const res = await query(
      `select l.id as location_id, l.latitude, l.longitude, l.range_m,
              zc.id as character_id, zc.name as character_name, zc.slug as character_slug,
              zc.avatar_url, zc.description,
              z.slug as zone_slug, z.name as zone_name,
              coalesce((
                select json_agg(json_build_object(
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
       where l.status = 'active' and z.state = 'active'
         and (z.visibility = 'public' or exists (
           select 1 from zone_members m
           where m.zone_id = z.id and m.user_id = $1 and m.status = 'active'
         ))
       order by zc.id, l.id`,
      [userId]
    );

    const now = tbilisiMoment();
    return res.rows.flatMap((r: any): MapCharacterType[] => {
      const periods = r.periods as SchedulePeriod[];
      const presence = schedulePresence(periods, now);
      let opens = null;
      if (!presence.present) {
        if (!includeAway) return [];
        opens = nextOpening(periods, now);
        // its dates have run out, so there is nothing to show
        if (!opens) return [];
      }

      return [
        {
          locationId: Number(r.location_id),
          characterId: Number(r.character_id),
          characterName: r.character_name,
          characterSlug: r.character_slug,
          avatarUrl: r.avatar_url ?? null,
          description: r.description ?? null,
          zoneSlug: r.zone_slug,
          zoneName: r.zone_name,
          latitude: Number(r.latitude),
          longitude: Number(r.longitude),
          rangeMeters: Number(r.range_m),
          hours: presence.present ? presence.hours : null,
          active: presence.present,
          opens,
          week: scheduleWeek(periods, now),
        },
      ];
    });
  } catch (err) {
    await logerror('getMapCharacters error', [err]);
    return null;
  }
}
