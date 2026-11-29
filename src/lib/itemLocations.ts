// Server-only, called from the post-creation path. Deliberately not a "use server"
// module — grantItemsForPost takes an explicit userId and must never be reachable from a
// client as a server action.
import { query } from '@/lib/db';
import { logerror, loginfo } from '@/lib/logger';
import { eventBus } from '@/lib/eventBus';
import { pointInRing, type Ring } from '@/lib/geo';
import { haversineMeters } from '@/lib/gpsPhotoGuessScore';
import { grantItemToUser } from '@/lib/inventory';
import { isGuessLootThrottled, recordGuessLocation } from '@/lib/postLocations';
import type { FoundItemType } from '@/types/item';
import type { ItemFoundEvent } from '@/types/events/item-found';

type Coordinates = { latitude: number; longitude: number };

type LocationRow = {
  id: number;
  name: string;
  shapeType: 'circle' | 'polygon';
  latitude: number | null;
  longitude: number | null;
  radiusM: number | null;
  polygon: Ring | null;
};

/**
 * Item locations whose bounding box contains the point. The bbox is indexed and the
 * table is hand-curated (tens of rows, not millions), so this is a cheap lookup that can
 * sit on the post-creation path — the exact shape test happens in JS below.
 */
async function getCandidateLocations(coordinates: Coordinates): Promise<LocationRow[]> {
  const res = await query(
    `select id, name, shape_type, latitude, longitude, radius_m, polygon
     from item_locations
     where status = 'active'
       and $1 between min_lat and max_lat
       and $2 between min_lng and max_lng
     order by id`,
    [coordinates.latitude, coordinates.longitude]
  );

  return res.rows.map((r) => ({
    id: Number(r.id),
    name: r.name,
    shapeType: r.shape_type,
    latitude: r.latitude === null ? null : Number(r.latitude),
    longitude: r.longitude === null ? null : Number(r.longitude),
    radiusM: r.radius_m === null ? null : Number(r.radius_m),
    polygon: (r.polygon as Ring | null) ?? null,
  }));
}

/** Exact hit test for a candidate the bbox already accepted. */
function containsPoint(location: LocationRow, coordinates: Coordinates): boolean {
  if (location.shapeType === 'circle') {
    if (location.latitude === null || location.longitude === null || location.radiusM === null) return false;
    const distance = haversineMeters(coordinates, {
      latitude: location.latitude,
      longitude: location.longitude,
    });
    return distance <= location.radiusM;
  }

  if (!Array.isArray(location.polygon) || location.polygon.length < 3) return false;
  return pointInRing(coordinates.longitude, coordinates.latitude, location.polygon);
}

/**
 * Whether the zone a post belongs to lets its posts and guesses find items
 * (`zone_settings.items_enabled`, set by hand). A zone with no settings row — or a post
 * with no zone — counts as enabled. A guess is judged by the zone of the post it guesses.
 * Throws on a query failure, like the rest of the roll; the public wrappers swallow it.
 */
async function isZoneItemsEnabled(postId: number): Promise<boolean> {
  const res = await query(
    `select coalesce(zs.items_enabled, true) as items_enabled
     from posts p
     left join zone_settings zs on zs.zone_id = p.zone_id
     where p.id = $1`,
    [postId]
  );
  return res.rows[0]?.items_enabled !== false;
}

type LootRow = {
  alias: string;
  grantMode: 'mandatory' | 'probability';
  probabilityPercent: number | null;
};

/**
 * A loot entry is in season when it has no periods at all, or when any one of them covers
 * today. Seasons follow the Tbilisi calendar, not the server's — "flowering season" means
 * the local date, wherever the app happens to run.
 *
 * An 'annual' period repeats every year and may wrap the year end (12-01 → 02-28), which
 * is why the comparison is on a month*100+day integer with a wrap branch rather than on
 * dates. A 'range' is a one-off window, both ends inclusive.
 */
const IN_SEASON_SQL = `(
  not exists (select 1 from item_location_item_periods p where p.location_item_id = li.id)
  or exists (
    select 1
    from item_location_item_periods p,
         lateral (select (now() at time zone 'Asia/Tbilisi')::date as today) d,
         lateral (select (extract(month from d.today)::int * 100 + extract(day from d.today)::int) as md) m
    where p.location_item_id = li.id
      and (
        (p.kind = 'range' and d.today between p.starts_on and p.ends_on)
        or (
          p.kind = 'annual'
          and case
                when (p.start_month * 100 + p.start_day) <= (p.end_month * 100 + p.end_day)
                  then m.md between (p.start_month * 100 + p.start_day)
                                and (p.end_month * 100 + p.end_day)
                else m.md >= (p.start_month * 100 + p.start_day)
                  or m.md <= (p.end_month * 100 + p.end_day)
              end
        )
      )
  )
)`;

/**
 * The active groups the matched locations belong to, each with the location that brought it
 * in. A location can be in any number of groups and a group can hold several matched
 * locations (overlapping shapes); the group is still handled once, attributed to its
 * lowest-id matched location, which is the one `found_count` and the `item:found` event name.
 *
 * Groups come back in id order, which fixes the order they are rolled in.
 */
async function getMatchedGroups(locations: LocationRow[]): Promise<Map<number, LocationRow>> {
  const res = await query(
    `select m.group_id, m.location_id
     from item_location_group_members m
     join item_location_groups g on g.id = m.group_id
     where m.location_id = any($1::int[]) and g.status = 'active'
     order by m.group_id, m.location_id`,
    [locations.map((l) => l.id)]
  );

  const byId = new Map(locations.map((l) => [l.id, l]));
  const groups = new Map<number, LocationRow>();
  for (const r of res.rows) {
    const groupId = Number(r.group_id);
    const location = byId.get(Number(r.location_id));
    if (location && !groups.has(groupId)) groups.set(groupId, location);
  }
  return groups;
}

async function getLootTable(groupIds: number[]): Promise<Map<number, LootRow[]>> {
  const res = await query(
    `select li.group_id, i.alias, li.grant_mode, li.probability_percent
     from item_location_items li
     join items i on i.id = li.item_id
     where li.group_id = any($1::int[]) and li.status = 'active' and i.status = 'active'
       and ${IN_SEASON_SQL}
     order by li.group_id, li.sort_order, li.id`,
    [groupIds]
  );

  const byGroup = new Map<number, LootRow[]>();
  for (const r of res.rows) {
    const groupId = Number(r.group_id);
    const list = byGroup.get(groupId) ?? [];
    list.push({
      alias: r.alias,
      grantMode: r.grant_mode,
      probabilityPercent: r.probability_percent === null ? null : Number(r.probability_percent),
    });
    byGroup.set(groupId, list);
  }
  return byGroup;
}

/**
 * Which aliases one group hands out on one find: every mandatory entry, plus each
 * probability entry whose roll hits. Every probability row is rolled independently, so
 * one find can win several of them, and one row's chance never affects another's.
 */
function rollLoot(loot: LootRow[]): string[] {
  return loot
    .filter(
      (l) =>
        l.grantMode === 'mandatory' || Math.random() * 100 < (l.probabilityPercent ?? 0)
    )
    .map((l) => l.alias);
}

/**
 * Rolls the loot of every item location the coordinates fall in, grants what was won and
 * announces it. The shared core of a post find and an on-site guess find: the caller says
 * where the find is attached (`postId` is the post the event names, `sourceDetails` is what
 * `user_items.source_details` remembers besides the location) and writes the overlay rows.
 *
 * The loot belongs to groups, not to locations: every active group any matched location is
 * a member of is rolled, once each however many of its locations matched. An item that
 * several rolled groups offer is still granted once per find — a stackable one goes up by
 * one, not by the number of groups that listed it. A unique item the user already holds, or
 * any item they have reached the lifetime limit of, is silently skipped — a location keeps
 * giving to new finders forever.
 *
 * Throws on failure; the public wrappers below swallow it, because a failure here must
 * never fail the post or the guess.
 */
async function rollAndGrantItems({
  userId,
  userAlias,
  postId,
  coordinates,
  sourceDetails,
}: {
  userId: number;
  userAlias: string;
  postId: number;
  coordinates: Coordinates | null;
  sourceDetails: Record<string, unknown>;
}): Promise<FoundItemType[]> {
  if (
    !coordinates ||
    !Number.isFinite(coordinates.latitude) ||
    !Number.isFinite(coordinates.longitude)
  ) {
    return [];
  }

  if (!(await isZoneItemsEnabled(postId))) return [];

  const candidates = await getCandidateLocations(coordinates);
  const matched = candidates.filter((location) => containsPoint(location, coordinates));
  if (matched.length === 0) return [];

  const groups = await getMatchedGroups(matched);
  if (groups.size === 0) return [];

  // Out-of-season entries are filtered out here, so a group whose whole loot table is
  // out of season simply gives nothing today.
  const loot = await getLootTable([...groups.keys()]);

  // Every group is rolled, but an item is won once per find: the first group (lowest id)
  // to hand it out is the one credited, the rest are ignored for that alias.
  const wins = new Map<string, { groupId: number; location: LocationRow }>();
  for (const [groupId, location] of groups) {
    const entries = loot.get(groupId);
    if (!entries || entries.length === 0) continue;

    for (const alias of rollLoot(entries)) {
      if (!wins.has(alias)) wins.set(alias, { groupId, location });
    }
  }

  const found: FoundItemType[] = [];
  for (const [alias, { groupId, location }] of wins) {
    // null means there is nothing to give: a unique item the user already has, or any item
    // at its lifetime limit. Otherwise it comes back with the resulting count.
    const item = await grantItemToUser(userId, alias, 'found', {
      ...sourceDetails,
      locationId: location.id,
      groupId,
    });
    if (!item) continue;

    found.push(item);
    await query(`update item_locations set found_count = found_count + 1 where id = $1`, [
      location.id,
    ]);

    await eventBus.publish('item', 'found', {
      userId,
      userAlias,
      postId,
      itemAlias: item.alias,
      itemName: item.name,
      itemQuality: item.quality,
      itemIconUrl: item.iconUrl,
      itemCount: item.count,
      locationId: location.id,
      locationName: location.name,
    } as ItemFoundEvent);
  }

  return found;
}

/**
 * Grants whatever the user found by posting at these coordinates, and announces it.
 *
 * Runs inline in the post-creation path (web action and mobile API alike) so the client
 * can show the find immediately; the `item:found` event carries the notification and the
 * achievement update over to gspot-services. The wins are attached to the post
 * (`post_items`) for the overlay on its photo.
 *
 * Never throws: a failure here must not fail the post.
 */
export async function grantItemsForPost({
  userId,
  userAlias,
  postId,
  coordinates,
}: {
  userId: number;
  userAlias: string;
  postId: number;
  coordinates: Coordinates | null;
}): Promise<FoundItemType[]> {
  try {
    const found = await rollAndGrantItems({
      userId,
      userAlias,
      postId,
      coordinates,
      sourceDetails: { postId },
    });

    if (found.length > 0) {
      await attachItemsToPost(postId, found);
      await loginfo('items found on post', { userId, postId, aliases: found.map((i) => i.alias) });
    }

    return found;
  } catch (err) {
    await logerror('grantItemsForPost error', [err]);
    return [];
  }
}

/**
 * Grants whatever the user found by guessing a post on site ("ადგილზე გამოცნობა") — the
 * photo's own GPS is rolled against the item locations exactly like a post photo's, and the
 * wins ride on the guess's comment (`comment_items`) instead of on a post.
 *
 * Whether the guess was any good does not matter: being there is what finds things. What
 * does matter is farming — a guess at a spot where the user guessed or posted within the
 * same-location window (see `isGuessLootThrottled`) is still recorded but rolls nothing.
 * The check runs before the guess's location is recorded, or the guess would block itself.
 *
 * Never throws: a failure here must not fail the guess.
 */
export async function grantItemsForGuess({
  userId,
  userAlias,
  postId,
  guessId,
  commentId,
  coordinates,
}: {
  userId: number;
  userAlias: string;
  /** The guessed post — what the item:found event and the stored source details name. */
  postId: number;
  guessId: number;
  /** The guess's comment the wins attach to; without one there is nowhere to show them. */
  commentId: number | null;
  coordinates: Coordinates | null;
}): Promise<FoundItemType[]> {
  try {
    const throttled = await isGuessLootThrottled({ userId, coordinates });
    await recordGuessLocation({ userId, guessId, coordinates });
    if (throttled) return [];

    const found = await rollAndGrantItems({
      userId,
      userAlias,
      postId,
      coordinates,
      sourceDetails: { postId, guessId, ...(commentId ? { commentId } : {}) },
    });

    if (found.length > 0) {
      if (commentId) await attachItemsToComment(commentId, found);
      await loginfo('items found on guess', {
        userId,
        postId,
        guessId,
        aliases: found.map((i) => i.alias),
      });
    }

    return found;
  } catch (err) {
    await logerror('grantItemsForGuess error', [err]);
    return [];
  }
}

/**
 * Records what a post found, for the overlay on its photo (`post_items`). One statement
 * for the whole find, in drop order — `sort` is the ordinality of the alias list.
 *
 * Its own try/catch: the items are already in the bag and the notifications are on their
 * way, so a failure here costs the post its overlay but must not swallow the "you found…"
 * announcement the submit screen is about to show.
 */
async function attachItemsToPost(postId: number, found: FoundItemType[]): Promise<void> {
  try {
    const aliases = [...new Set(found.map((i) => i.alias))];
    await query(
      `insert into post_items (post_id, item_id, sort)
       select $1, i.id, (t.ord - 1)::smallint
         from unnest($2::varchar[]) with ordinality as t(alias, ord)
         join items i on i.alias = t.alias
       on conflict (post_id, item_id) do nothing`,
      [postId, aliases]
    );
  } catch (err) {
    await logerror('attachItemsToPost error', [err]);
  }
}

/**
 * Records what an on-site guess found, for the overlay on its comment photo
 * (`comment_items`). Same shape and same reasoning as `attachItemsToPost`: one statement,
 * drop order, and its own try/catch so a failure costs the comment its overlay but never
 * swallows the "you found…" announcement.
 */
async function attachItemsToComment(commentId: number, found: FoundItemType[]): Promise<void> {
  try {
    const aliases = [...new Set(found.map((i) => i.alias))];
    await query(
      `insert into comment_items (comment_id, item_id, sort)
       select $1, i.id, (t.ord - 1)::smallint
         from unnest($2::varchar[]) with ordinality as t(alias, ord)
         join items i on i.alias = t.alias
       on conflict (comment_id, item_id) do nothing`,
      [commentId, aliases]
    );
  } catch (err) {
    await logerror('attachItemsToComment error', [err]);
  }
}

/** The coordinates a post's photo was taken at, or null when it carries none. */
export async function getPostPhotoCoordinates(postId: number): Promise<Coordinates | null> {
  try {
    const res = await query(
      `select uc.details
       from post_content pc
       join user_content uc on uc.id = pc.content_id
       where pc.post_id = $1
       order by pc.sort
       limit 1`,
      [postId]
    );

    const latitude = Number(res.rows[0]?.details?.coordinates?.latitude);
    const longitude = Number(res.rows[0]?.details?.coordinates?.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    return { latitude, longitude };
  } catch (err) {
    await logerror('getPostPhotoCoordinates error', [err]);
    return null;
  }
}
