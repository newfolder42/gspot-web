"use server";

import { query, withTransaction } from '@/lib/db';
import { getCurrentUser } from './session';
import { canUserInteractWithPost } from './post-access';
import { canUserPostInZone } from './zones';
import { getBookmarkedPostIds } from './bookmarks';
import { isInGeorgia } from './geo';
import { logerror } from './logger';
import type { PostType, GpsPostType, FeedPostType, HideAndSeekPostType, QuestCompletionPostType, PostImageVariants, PostSeoMetaType } from '@/types/post';
import type { PhotoGuessType, PostGuessMapDataType, PostGuessMapPointType, PostGuessType } from '@/types/post-guess';
import { PostPublishedEvent } from '@/types/events/post-published';
import { eventBus } from './eventBus';
import { PostGuessedEvent } from '@/types/events/post-guessed';
import { createGuessComment } from '@/lib/comments';
import { processUploadedPhoto } from '@/lib/image-pipeline';
import { PostDeletedEvent } from '@/types/events/post-deleted';
import { onSkipCooldownSql } from './guessSkips';
import { getPostPhotoCoordinates, grantItemsForGuess, grantItemsForPost } from '@/lib/itemLocations';
import {
  checkSameLocationPostLimit,
  getContentCoordinates,
  recordPostLocation,
} from '@/lib/postLocations';
import { clearHiddenDateTaken } from '@/lib/zone-guess-posting';
import { canReviewPostLocation } from '@/lib/postLocationDisputes';
import { FEED_ACTIVITY_WINDOW_DAYS, FEED_STRANGER_BUMP_DELAY_HOURS } from '@/lib/feedRanking';
import type { FoundItemType, ItemQuality, PostItemType } from '@/types/item';
import { NOT_A_MEMBER_POST_MESSAGE } from '@/types/zone';

type PhotoItem = { url: string; details?: { variants?: PostImageVariants | null; dateTaken?: string | null; objectiveTitle?: string | null } | null };

function zoneVisibleSql(userParam: string): string {
  return `(
    z.visibility = 'public'
    or exists (
      select 1 from zone_members zm
      where zm.zone_id = z.id and zm.user_id = ${userParam} and zm.status = 'active'
    )
  )`;
}

function zoneMemberSql(userParam: string): string {
  return `exists (
    select 1 from zone_members zm
    where zm.zone_id = z.id and zm.user_id = ${userParam} and zm.status = 'active'
  )`;
}

function buildBasePost(r: any): PostType {
  return {
    id: r.id,
    title: r.title,
    author: r.author_alias,
    date: r.created_at,
    userId: r.user_id,
    zoneId: r.zone_id,
    zoneSlug: r.zone_slug,
    zoneProfilePhoto: r.zone_profile_photo_url ?? null,
    status: r.status,
    commentCount: r.comment_count != null ? Number(r.comment_count) : 0,
    voteScore: r.vote_score != null ? Number(r.vote_score) : 0,
    authorLevel: r.author_level ?? null,
  };
}

function enrichGpsPost(base: PostType, r: any, items: PhotoItem[], foundItems?: PostItemType[]): GpsPostType {
  const first = items[0];
  return {
    ...base,
    type: 'gps-photo',
    image: first?.url ?? '',
    imageVariants: first?.details?.variants ?? null,
    dateTaken: first?.details?.dateTaken || null,
    guessCount: r.guesses_count != null ? Number(r.guesses_count) : 0,
    userHasGuessed: r.user_has_guessed ?? false,
    tag: r.tag_id ? { id: Number(r.tag_id), name: r.tag_name, color: r.tag_color } : null,
    // Left off entirely when empty, so the many posts that found nothing add no bytes.
    ...(foundItems && foundItems.length > 0 ? { items: foundItems } : {}),
  };
}

function enrichQuestPost(base: PostType, r: any, items: PhotoItem[], grantedItems?: PostItemType[]): QuestCompletionPostType {
  return {
    ...base,
    type: 'quest-completion',
    photos: items.map(i => ({ url: i.url, objectiveTitle: i.details?.objectiveTitle ?? null, variants: i.details?.variants ?? null })),
    questId: r.quest_id != null ? Number(r.quest_id) : 0,
    questTitle: r.quest_title ?? null,
    ...(grantedItems && grantedItems.length > 0 ? { items: grantedItems } : {}),
  };
}

async function fetchGpsExtras(ids: number[]): Promise<Map<number, any>> {
  const map = new Map<number, any>();
  if (ids.length === 0) return map;

  const res = await query(
    `select p.id, ph.items as photo_items,
       zt.id as tag_id, zt.name as tag_name, zt.color as tag_color
     from posts p
     left join lateral (
       select json_agg(json_build_object('url', uc2.public_url, 'details', uc2.details) order by pc2.sort) as items
       from post_content pc2
       join user_content uc2 on uc2.id = pc2.content_id
       where pc2.post_id = p.id
     ) ph on true
     left join post_tags ptt on ptt.post_id = p.id
     left join zone_tags zt on zt.id = ptt.tag_id
     where p.id = any($1::bigint[])`,
    [ids]
  );

  for (const r of res.rows) map.set(Number(r.id), r);
  return map;
}

function enrichHideAndSeekPost(base: PostType, r: any): HideAndSeekPostType {
  return {
    ...base,
    type: 'hide-and-seek',
    gameId: r.game_id != null ? Number(r.game_id) : 0,
    gameStatus: r.game_status ?? 'ended',
    visibility: r.game_visibility ?? 'public',
    endsAt: r.ends_at,
    maxChecks: r.max_checks != null ? Number(r.max_checks) : 0,
    playerCount: r.player_count != null ? Number(r.player_count) : 0,
    foundCount: r.found_count != null ? Number(r.found_count) : 0,
    viewerRole: r.viewer_role ?? null,
  };
}

async function fetchHideAndSeekExtras(ids: number[], viewerId?: number | null): Promise<Map<number, any>> {
  const map = new Map<number, any>();
  if (ids.length === 0) return map;

  const res = await query(
    `select g.post_id as id, g.id as game_id, g.status as game_status, g.visibility as game_visibility,
            g.ends_at, g.max_checks,
            (select count(*)::int from hide_and_seek_players x
              where x.game_id = g.id and x.role = 'seeker') as player_count,
            (select count(*)::int from hide_and_seek_players x
              where x.game_id = g.id and x.status = 'found') as found_count,
            pl.role as viewer_role
       from hide_and_seek_games g
       left join hide_and_seek_players pl on pl.game_id = g.id and pl.user_id = $2
      where g.post_id = any($1::bigint[])`,
    [ids, viewerId ?? 0]
  );

  for (const r of res.rows) map.set(Number(r.id), r);
  return map;
}

async function fetchQuestExtras(ids: number[]): Promise<Map<number, any>> {
  const map = new Map<number, any>();
  if (ids.length === 0) return map;

  const res = await query(
    `select p.id, pqc.quest_id, zq.title as quest_title, ph.items as photo_items
     from posts p
     join post_quest_completions pqc on pqc.post_id = p.id
     left join zone_quests zq on zq.id = pqc.quest_id
     left join lateral (
       select json_agg(json_build_object('url', uc2.public_url, 'details', uc2.details) order by pc2.sort) as items
       from post_content pc2
       join user_content uc2 on uc2.id = pc2.content_id
       where pc2.post_id = p.id
     ) ph on true
     where p.id = any($1::bigint[])`,
    [ids]
  );

  for (const r of res.rows) map.set(Number(r.id), r);
  return map;
}

// Post-level rewards and the viewer's own vote/reward, so a feed card can vote and
// reward in place like the post page does. Same shape as getPostComments builds per comment.
async function fetchVoteRewardExtras(ids: number[], viewerId?: number | null): Promise<Map<number, any>> {
  const map = new Map<number, any>();
  if (ids.length === 0) return map;

  const res = await query(
    `select p.id,
            uv.value as user_vote,
            coalesce(rx.rewards, '[]'::json) as rewards,
            ur.reward_key as user_reward
       from posts p
       left join post_votes uv on uv.post_id = p.id and uv.comment_id is null and uv.user_id = $2 and uv.deleted_at is null
       left join lateral (
         select json_agg(json_build_object('key', t.reward_key, 'count', t.cnt, 'name', t.name, 'iconUrl', t.icon_url) order by t.cnt desc, t.reward_key) as rewards
         from (
           select r.reward_key, count(*)::int as cnt, rw.name, rw.icon_url
           from post_rewards r
           join rewards rw on rw.key = r.reward_key
           where r.post_id = p.id and r.comment_id is null and r.deleted_at is null
           group by r.reward_key, rw.name, rw.icon_url
         ) t
       ) rx on true
       left join post_rewards ur on ur.post_id = p.id and ur.comment_id is null and ur.user_id = $2 and ur.deleted_at is null
      where p.id = any($1::bigint[])`,
    [ids, viewerId ?? 0]
  );

  for (const r of res.rows) map.set(Number(r.id), r);
  return map;
}

// Which of these zones the viewer is an active member of. A post card in a public zone they
// have not joined is readable, but taking part in it is not, so cards carry the answer
// (`viewerCanInteract`) and the vote/reward controls on them can say so.
async function fetchViewerMemberZones(zoneIds: number[], viewerId?: number | null): Promise<Set<number>> {
  const set = new Set<number>();
  if (!viewerId || zoneIds.length === 0) return set;

  const res = await query(
    `select zone_id from zone_members
      where user_id = $1 and status = 'active' and zone_id = any($2::bigint[])`,
    [viewerId, zoneIds]
  );

  for (const r of res.rows) set.add(Number(r.zone_id));
  return set;
}

// The items each post found, from `post_items` joined to the live catalog row — the icon URL
// is read here, never stored on the post, so swapping an item's artwork reaches every post.
// Disabled items are kept on purpose: a post still shows what it found after the item retires.
async function fetchPostItems(ids: number[]): Promise<Map<number, PostItemType[]>> {
  const map = new Map<number, PostItemType[]>();
  if (ids.length === 0) return map;

  // The overlay is decoration: if this read fails the posts still have to come back, so the
  // error is logged and the cards render without it instead of failing the whole page.
  try {
    const res = await query(
      `select pi.post_id, i.alias, i.name, i.description, i.icon_url, i.quality, i.stackable
         from post_items pi
         join items i on i.id = pi.item_id
        where pi.post_id = any($1::bigint[])
        order by pi.post_id, pi.sort, pi.item_id`,
      [ids]
    );

    for (const r of res.rows) {
      const postId = Number(r.post_id);
      const list = map.get(postId) ?? [];
      list.push({
        alias: r.alias,
        name: r.name,
        description: r.description ?? null,
        iconUrl: r.icon_url ?? null,
        quality: (r.quality ?? 'common') as ItemQuality,
        stackable: Boolean(r.stackable),
      });
      map.set(postId, list);
    }
  } catch (err) {
    await logerror('fetchPostItems error', [err]);
  }
  return map;
}

// `withItems` is for the surfaces that show the overlay — the home feed and the post page.
// Every other list (zone, to-guess, profile, shuffle) skips the extra query entirely.
async function enrichPosts(
  rows: any[],
  viewerId?: number | null,
  { withItems = false }: { withItems?: boolean } = {}
): Promise<FeedPostType[]> {
  const gpsIds = rows.filter(r => r.type === 'gps-photo').map(r => Number(r.id));
  const questIds = rows.filter(r => r.type === 'quest-completion').map(r => Number(r.id));
  const hideAndSeekIds = rows.filter(r => r.type === 'hide-and-seek').map(r => Number(r.id));
  const zoneIds = [...new Set(rows.map(r => Number(r.zone_id)))];

  const [gpsExtras, questExtras, hideAndSeekExtras, voteRewardExtras, memberZones, postItems, bookmarked] = await Promise.all([
    fetchGpsExtras(gpsIds),
    fetchQuestExtras(questIds),
    fetchHideAndSeekExtras(hideAndSeekIds, viewerId),
    fetchVoteRewardExtras(rows.map(r => Number(r.id)), viewerId),
    fetchViewerMemberZones(zoneIds, viewerId),
    withItems ? fetchPostItems([...gpsIds, ...questIds]) : Promise.resolve(new Map<number, PostItemType[]>()),
    getBookmarkedPostIds(viewerId, rows.map(r => Number(r.id))),
  ]);

  return rows.map(r => {
    const id = Number(r.id);
    const voteReward = voteRewardExtras.get(id);
    const base: PostType = {
      ...buildBasePost(r),
      userVote: voteReward?.user_vote ?? null,
      rewards: voteReward?.rewards ?? [],
      userReward: voteReward?.user_reward ?? null,
      userBookmarked: bookmarked.has(id),
      viewerCanInteract: memberZones.has(Number(r.zone_id)),
    };

    if (r.type === 'quest-completion') {
      const extra = questExtras.get(id) ?? {};
      return enrichQuestPost(base, extra, extra.photo_items ?? [], postItems.get(id));
    }

    if (r.type === 'hide-and-seek') {
      return enrichHideAndSeekPost(base, { ...r, ...(hideAndSeekExtras.get(id) ?? {}) });
    }

    const extra = gpsExtras.get(id) ?? {};
    return enrichGpsPost(base, { ...r, ...extra }, extra.photo_items ?? [], postItems.get(id));
  });
}

export async function getConnectionsPosts(
  accountUserId: number,
  userId?: number | null,
  limit: number = 20,
  cursor?: { date: string; id: number },
  filter: 'all' | 'guessed' | 'not-guessed' = 'all'
): Promise<FeedPostType[]> {
  try {
    const cursorCondition = cursor
      ? `and (p.created_at < $4 or (p.created_at = $4 and p.id < $5))`
      : '';

    let filterCondition = '';
    if (userId && filter === 'guessed') {
      filterCondition = 'and exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $3)';
    } else if (userId && filter === 'not-guessed') {
      filterCondition = 'and not exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $3)';
    }

    const params = cursor
      ? [limit, accountUserId, userId, cursor.date, cursor.id]
      : [limit, accountUserId, userId];

    const res = await query(
      `select p.id, p.type, p.title, p.created_at, p.user_id, p.status, p.zone_id, z.slug as zone_slug, u.alias as author_alias, zcp.public_url as zone_profile_photo_url,
       (select count(*) from post_guesses pg where pg.post_id = p.id) as guesses_count,
       (select count(*) from post_comments pc where pc.post_id = p.id and pc.type = 'comment') as comment_count,
       (select coalesce(sum(pv2.value), 0) from post_votes pv2 where pv2.post_id = p.id and pv2.comment_id is null and pv2.deleted_at is null) as vote_score,
       exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $3) as user_has_guessed,
       ux.level as author_level
from user_connections ucn
join posts p on ucn.connection_id = p.user_id
join zones z on z.id = p.zone_id
join users u on u.id = p.user_id
left join user_xp ux on ux.user_id = u.id
left join content_store zcp on zcp.reference_type = 'zone' and zcp.reference_id = z.id and zcp.content_type = 'profile-photo'
where ucn.user_id = $2 and p.status in ('published') and p.type in ('gps-photo', 'quest-completion', 'hide-and-seek')
  and ${zoneVisibleSql('$3')}
  ${filterCondition} ${cursorCondition}
order by p.created_at desc, p.id desc
limit $1`,
      params
    );

    return await enrichPosts(res.rows, userId);
  } catch (err) {
    await logerror('getConnectionsPosts error', [err]);
    return [];
  }
}

export async function getAccountPosts(
  accountUserId: number,
  userId?: number | null,
  limit = 20,
  cursor?: { date: string; id: number },
  filter: 'all' | 'guessed' | 'not-guessed' = 'all'
): Promise<FeedPostType[]> {
  try {
    const cursorCondition = cursor
      ? `and (p.created_at < $4 or (p.created_at = $4 and p.id < $5))`
      : '';

    let filterCondition = '';
    if (userId && filter === 'guessed') {
      filterCondition = 'and exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $3)';
    } else if (userId && filter === 'not-guessed') {
      filterCondition = 'and not exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $3)';
    }

    const params = cursor
      ? [limit, accountUserId, userId, cursor.date, cursor.id]
      : [limit, accountUserId, userId];

    const res = await query(
      `select p.id, p.type, p.title, p.created_at, p.user_id, p.status, p.zone_id, z.slug as zone_slug, u.alias as author_alias, zcp.public_url as zone_profile_photo_url,
       (select count(*) from post_guesses pg where pg.post_id = p.id) as guesses_count,
       (select count(*) from post_comments pc where pc.post_id = p.id and pc.type = 'comment') as comment_count,
       (select coalesce(sum(pv2.value), 0) from post_votes pv2 where pv2.post_id = p.id and pv2.comment_id is null and pv2.deleted_at is null) as vote_score,
       exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $3) as user_has_guessed,
       ux.level as author_level
from posts p
join zones z on z.id = p.zone_id
join users u on u.id = p.user_id
left join user_xp ux on ux.user_id = u.id
left join content_store zcp on zcp.reference_type = 'zone' and zcp.reference_id = z.id and zcp.content_type = 'profile-photo'
where p.user_id = $2 and (p.status = 'published' or (p.status = 'suspended' and p.user_id = $3)) and p.type in ('gps-photo', 'quest-completion', 'hide-and-seek') and z.visibility = 'public' ${filterCondition} ${cursorCondition}
order by p.created_at desc, p.id desc
limit $1`,
      params
    );

    return await enrichPosts(res.rows, userId);
  } catch (err) {
    await logerror('getAccountPosts error', [err]);
    return [];
  }
}

/** Total published posts on a user's public profile grid (matches `getAccountPosts`). */
export async function getAccountPostsCount(accountUserId: number): Promise<number> {
  try {
    const res = await query(
      `select count(*) as total
from posts p
join zones z on z.id = p.zone_id
where p.user_id = $1 and p.status = 'published' and p.type in ('gps-photo', 'quest-completion', 'hide-and-seek') and z.visibility = 'public'`,
      [accountUserId]
    );
    return Number(res.rows[0]?.total ?? 0);
  } catch (err) {
    await logerror('getAccountPostsCount error', [err]);
    return 0;
  }
}

export async function getToGuessPosts(
  userId: number,
  limit = 20,
  cursor?: { date: string; id: number }
): Promise<GpsPostType[]> {
  try {
    const cursorCondition = cursor
      ? `and (p.created_at < $3 or (p.created_at = $3 and p.id < $4))`
      : '';

    const params = cursor
      ? [limit, userId, cursor.date, cursor.id]
      : [limit, userId];

    const res = await query(
      `select p.id, p.type, p.title, p.created_at, p.user_id, p.status, p.zone_id, z.slug as zone_slug, u.alias as author_alias, zcp.public_url as zone_profile_photo_url,
       (select count(*) from post_guesses pg where pg.post_id = p.id) as guesses_count,
       (select count(*) from post_comments pc where pc.post_id = p.id and pc.type = 'comment') as comment_count,
       (select coalesce(sum(pv2.value), 0) from post_votes pv2 where pv2.post_id = p.id and pv2.comment_id is null and pv2.deleted_at is null) as vote_score,
       false as user_has_guessed,
       ux.level as author_level
from posts p
join zones z on z.id = p.zone_id
join users u on u.id = p.user_id
left join user_xp ux on ux.user_id = u.id
left join content_store zcp on zcp.reference_type = 'zone' and zcp.reference_id = z.id and zcp.content_type = 'profile-photo'
where p.status = 'published' and p.type = 'gps-photo' and p.user_id <> $2
  and not exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $2)
  and ${zoneMemberSql('$2')}
  ${cursorCondition}
order by p.created_at desc, p.id desc
limit $1`,
      params
    );

    return (await enrichPosts(res.rows, userId)) as GpsPostType[];
  } catch (err) {
    await logerror('getToGuessPosts error', [err]);
    return [];
  }
}

/**
 * A shuffled deck of posts to guess, for the /to-guess/shuffle screen.
 *
 * Same eligibility as `getToGuessPosts` — only zones the user is an active member
 * of; a public zone you have not joined is open for reading, but you cannot guess
 * in it, so its posts would be cards you can never answer — with one difference:
 * posts they recently skipped are held back. (A new user is joined to the public
 * zone at registration, so even a brand new account has a deck.)
 *
 * The deck is drawn in popularity tiers rather than uniformly, so widely
 * guessed posts and forgotten ones both keep showing up. The tiers are
 * disjoint, `filler` tops the deck back up when one of them runs short, and the
 * result is shuffled so the mix isn't visible as a pattern.
 */
export async function getShufflePosts(
  userId: number,
  limit = 10,
  excludeIds: number[] = []
): Promise<GpsPostType[]> {
  try {
    // 40% widely guessed, 20% middling, 40% barely guessed.
    const popularQuota = Math.round(limit * 0.4);
    const quietQuota = Math.round(limit * 0.2);
    const neglectedQuota = limit - popularQuota - quietQuota;

    const res = await query(
      `with pool as (
          select p.id, coalesce(g.cnt, 0) as guesses
          from posts p
          join zones z on z.id = p.zone_id
          left join (
            select post_id, count(*) as cnt from post_guesses group by post_id
          ) g on g.post_id = p.id
          where p.status = 'published' and p.type = 'gps-photo' and p.user_id <> $1
            and ${zoneMemberSql('$1')}
            and not exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $1)
            and not ${onSkipCooldownSql('$1')}
            and p.id <> all($2::bigint[])
       ),
       popular as (select id from pool where guesses >= 5 order by random() limit $3),
       quiet as (select id from pool where guesses between 2 and 4 order by random() limit $4),
       neglected as (select id from pool where guesses <= 1 order by random() limit $5),
       filler as (select id from pool order by random() limit $6),
       deck as (
          select id, 0 as fallback from popular
          union all select id, 0 from quiet
          union all select id, 0 from neglected
          union all select id, 1 from filler
       ),
       picked as (
          select id from (select id, min(fallback) as fallback from deck group by id) d
          order by fallback, random()
          limit $6
       )
       select p.id, p.type, p.title, p.created_at, p.user_id, p.status, p.zone_id, z.slug as zone_slug, u.alias as author_alias, zcp.public_url as zone_profile_photo_url,
         (select count(*) from post_guesses pg where pg.post_id = p.id) as guesses_count,
         (select count(*) from post_comments pc where pc.post_id = p.id and pc.type = 'comment') as comment_count,
         (select coalesce(sum(pv2.value), 0) from post_votes pv2 where pv2.post_id = p.id and pv2.comment_id is null and pv2.deleted_at is null) as vote_score,
         false as user_has_guessed,
         ux.level as author_level
       from picked
       join posts p on p.id = picked.id
       join zones z on z.id = p.zone_id
       join users u on u.id = p.user_id
       left join user_xp ux on ux.user_id = u.id
       left join content_store zcp on zcp.reference_type = 'zone' and zcp.reference_id = z.id and zcp.content_type = 'profile-photo'
       order by random()`,
      [userId, excludeIds, popularQuota, quietQuota, neglectedQuota, limit]
    );

    return (await enrichPosts(res.rows, userId)) as GpsPostType[];
  } catch (err) {
    await logerror('getShufflePosts error', [err]);
    return [];
  }
}

export async function getGlobalPosts(
  userId?: number | null,
  limit = 20,
  cursor?: { date: string; id: number },
  filter: 'all' | 'guessed' | 'not-guessed' = 'all'
): Promise<FeedPostType[]> {
  try {
    const cursorCondition = cursor
      ? `and (p.created_at < $3 or (p.created_at = $3 and p.id < $4))`
      : '';

    let filterCondition = '';
    if (userId && filter === 'guessed') {
      filterCondition = 'and exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $2)';
    } else if (userId && filter === 'not-guessed') {
      filterCondition = 'and p.user_id <> $2 and not exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $2)';
    }

    const params2 = cursor
      ? [limit, userId, cursor.date, cursor.id]
      : [limit, userId];

    const res = await query(
      `select p.id, p.type, p.title, p.created_at, p.user_id, p.status, p.zone_id, z.slug as zone_slug, u.alias as author_alias, zcp.public_url as zone_profile_photo_url,
       (select count(*) from post_guesses pg where pg.post_id = p.id) as guesses_count,
       (select count(*) from post_comments pc where pc.post_id = p.id and pc.type = 'comment') as comment_count,
       (select coalesce(sum(pv2.value), 0) from post_votes pv2 where pv2.post_id = p.id and pv2.comment_id is null and pv2.deleted_at is null) as vote_score,
       exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $2) as user_has_guessed,
       ux.level as author_level
from posts p
join zones z on z.id = p.zone_id
join users u on u.id = p.user_id
left join user_xp ux on ux.user_id = u.id
left join content_store zcp on zcp.reference_type = 'zone' and zcp.reference_id = z.id and zcp.content_type = 'profile-photo'
where p.status = 'published' and p.type in ('gps-photo', 'quest-completion', 'hide-and-seek')
  and ${zoneMemberSql('$2')}
  ${filterCondition} ${cursorCondition}
order by p.created_at desc, p.id desc
limit $1`,
      params2
    );

    return await enrichPosts(res.rows, userId);
  } catch (err) {
    await logerror('getGlobalPosts error', [err]);
    return [];
  }
}

/**
 * The home feed: the same posts as `getGlobalPosts`, ordered by activity instead of age.
 *
 * A post sorts by `feed_at` — its creation time, or the latest engagement on it (guess,
 * comment, upvote, reward) when that is later. Engagement by someone the viewer follows
 * counts in full; anyone's is held back FEED_STRANGER_BUMP_DELAY_HOURS (a new post still
 * beats an old one that got a vote), and is ignored on posts with a negative score.
 * Engagement older than the window is ignored. The viewer's own engagement is not
 * discounted: the feed is the same for everyone apart from followed users' bumps.
 *
 * Followed users' engagement is read from the activity tables (it also supplies
 * `activity`, the "X commented" header data); everyone's comes from
 * `posts.last_activity_at`, which triggers keep current (see the post-last-activity
 * migration). `feed_at` is cut to milliseconds so the cursor survives a JS Date round trip.
 * Engagement only moves a post up, so a post already served never reappears on a later page.
 *
 * Paginate with `cursor = { date: <last post's feedAt>, id }`.
 */
export async function getHomeFeedPosts(
  userId: number,
  limit: number = 20,
  cursor?: { date: string; id: number }
): Promise<FeedPostType[]> {
  try {
    const windowSql = `interval '${Number(FEED_ACTIVITY_WINDOW_DAYS)} days'`;
    const strangerDelaySql = `interval '${Number(FEED_STRANGER_BUMP_DELAY_HOURS)} hours'`;

    const cursorCondition = cursor
      ? `where (scored.feed_at, scored.id) < ($3::timestamptz, $4::bigint)`
      : '';

    const params = cursor
      ? [limit, userId, cursor.date, cursor.id]
      : [limit, userId];

    const res = await query(
      `with followed as (
          select connection_id as id from user_connections where user_id = $2 and connection_id <> $2
       ),
       social as (
          select distinct on (post_id) post_id, at, kind, user_id
          from (
            select pg.post_id, pg.created_at as at, 'guessed' as kind, pg.user_id
              from post_guesses pg
              where pg.user_id in (select id from followed) and pg.created_at > now() - ${windowSql}
            union all
            select c.post_id, c.created_at, 'commented', c.user_id
              from post_comments c
              where c.user_id in (select id from followed) and c.type = 'comment' and c.deleted_at is null
                and c.created_at > now() - ${windowSql}
            union all
            select v.post_id, v.created_at, 'voted', v.user_id
              from post_votes v
              where v.user_id in (select id from followed) and v.value = 1 and v.deleted_at is null
                and v.created_at > now() - ${windowSql}
            union all
            select r.post_id, r.created_at, 'rewarded', r.user_id
              from post_rewards r
              where r.user_id in (select id from followed) and r.deleted_at is null
                and r.created_at > now() - ${windowSql}
          ) a
          order by post_id, at desc
       ),
       visible as (
          select p.id, p.created_at, p.last_activity_at,
                 (select coalesce(sum(pv2.value), 0) from post_votes pv2 where pv2.post_id = p.id and pv2.comment_id is null and pv2.deleted_at is null) as vote_score
          from posts p
          join zones z on z.id = p.zone_id
          where p.status = 'published' and p.type in ('gps-photo', 'quest-completion', 'hide-and-seek')
            and ${zoneMemberSql('$2')}
       ),
       scored as (
          select v.id, v.created_at, v.vote_score,
                 s.at as social_at, s.kind as social_kind, s.user_id as social_user_id,
                 case when v.last_activity_at > now() - ${windowSql} and v.vote_score >= 0
                      then v.last_activity_at - ${strangerDelaySql}
                 end as stranger_at,
                 date_trunc('milliseconds', greatest(
                   v.created_at,
                   s.at,
                   case when v.last_activity_at > now() - ${windowSql} and v.vote_score >= 0
                        then v.last_activity_at - ${strangerDelaySql}
                   end
                 )) as feed_at
          from visible v
          left join social s on s.post_id = v.id
       ),
       page as (
          select * from scored
          ${cursorCondition}
          order by feed_at desc, id desc
          limit $1
       )
       select p.id, p.type, p.title, p.created_at, p.user_id, p.status, p.zone_id, z.slug as zone_slug, u.alias as author_alias, zcp.public_url as zone_profile_photo_url,
         (select count(*) from post_guesses pg where pg.post_id = p.id) as guesses_count,
         (select count(*) from post_comments pc where pc.post_id = p.id and pc.type = 'comment') as comment_count,
         page.vote_score,
         exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $2) as user_has_guessed,
         ux.level as author_level,
         page.feed_at,
         -- A header only when a followed user's engagement is what placed the post.
         case when page.social_at > page.created_at and (page.stranger_at is null or page.social_at >= page.stranger_at)
              then page.social_kind end as activity_kind,
         case when page.social_at > page.created_at and (page.stranger_at is null or page.social_at >= page.stranger_at)
              then page.social_user_id end as activity_user_id,
         case when page.social_at > page.created_at and (page.stranger_at is null or page.social_at >= page.stranger_at)
              then page.social_at end as activity_at
       from page
       join posts p on p.id = page.id
       join zones z on z.id = p.zone_id
       join users u on u.id = p.user_id
       left join user_xp ux on ux.user_id = u.id
       left join content_store zcp on zcp.reference_type = 'zone' and zcp.reference_id = z.id and zcp.content_type = 'profile-photo'
       order by page.feed_at desc, page.id desc`,
      params
    );

    const posts = await enrichPosts(res.rows, userId, { withItems: true });

    // enrichPosts keeps row order, so the ranking fields can be laid back on by index.
    const actorIds = [...new Set(res.rows.filter(r => r.activity_kind).map(r => Number(r.activity_user_id)))];
    const aliasById = new Map<number, string>();
    if (actorIds.length > 0) {
      const actors = await query(`select id, alias from users where id = any($1::bigint[])`, [actorIds]);
      for (const a of actors.rows) aliasById.set(Number(a.id), a.alias);
    }

    return posts.map((post, i) => {
      const r = res.rows[i];
      const actorId = Number(r.activity_user_id);
      return {
        ...post,
        feedAt: new Date(r.feed_at).toISOString(),
        activity: r.activity_kind && aliasById.has(actorId)
          ? {
              kind: r.activity_kind,
              actorId,
              actorAlias: aliasById.get(actorId)!,
              at: new Date(r.activity_at).toISOString(),
            }
          : null,
      };
    });
  } catch (err) {
    await logerror('getHomeFeedPosts error', [err]);
    return [];
  }
}

export async function getPublicPosts(
  limit = 4,
  cursor?: { ids: number[] }
): Promise<(GpsPostType)[]> {
  try {
    const excludeIds = cursor?.ids ?? [];

    const res = await query(
      `with pool as (
          (
            select p.id
            from posts p
            join zones z on z.id = p.zone_id
            where p.status = 'published' and p.type = 'gps-photo' and z.visibility = 'public'
            order by p.created_at desc
            limit 30
          )
          union
          (
            select p.id
            from posts p
            join zones z on z.id = p.zone_id
            where p.status = 'published' and p.type = 'gps-photo' and z.visibility = 'public'
            order by (select count(*) from post_guesses pg where pg.post_id = p.id) desc
            limit 30
          )
       )
       select p.id, p.type, p.title, p.created_at, p.user_id, p.status, p.zone_id, z.slug as zone_slug, u.alias as author_alias,
         (select count(*) from post_guesses pg where pg.post_id = p.id)::int as guesses_count,
         (select count(*) from post_comments cmt where cmt.post_id = p.id and cmt.type = 'comment')::int as comment_count,
         (select coalesce(sum(pv2.value), 0) from post_votes pv2 where pv2.post_id = p.id and pv2.comment_id is null and pv2.deleted_at is null)::int as vote_score,
         ux.level as author_level
       from pool
       join posts p on p.id = pool.id
       join zones z on z.id = p.zone_id
       join users u on u.id = p.user_id
       left join user_xp ux on ux.user_id = u.id
       where p.id <> all($2::bigint[])
       order by random()
       limit $1`,
      [limit, excludeIds]
    );

    return (await enrichPosts(res.rows)) as GpsPostType[];
  } catch (err) {
    await logerror('getPublicPosts error', [err]);
    return [];
  }
}

export async function getZonePosts(
  zoneId: number,
  userId?: number | null,
  limit = 20,
  cursor?: { date: string; id: number },
  filter: 'all' | 'guessed' | 'not-guessed' = 'all',
  tagId?: number | null,
  questId?: number | null,
): Promise<FeedPostType[]> {
  try {
    const cursorCondition = cursor
      ? `and (p.created_at < $4 or (p.created_at = $4 and p.id < $5))`
      : '';

    let filterCondition = '';
    if (userId && filter === 'guessed') {
      filterCondition = 'and exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $3)';
    } else if (userId && filter === 'not-guessed') {
      filterCondition = 'and p.user_id <> $3 and not exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $3)';
    }

    const tagCondition = tagId ? `and exists(select 1 from post_tags pt where pt.post_id = p.id and pt.tag_id = ${Number(tagId)})` : '';
    const questCondition = questId ? `and exists(select 1 from post_quest_completions pqc where pqc.post_id = p.id and pqc.quest_id = ${Number(questId)})` : '';

    const params = cursor
      ? [limit, zoneId, userId, cursor.date, cursor.id]
      : [limit, zoneId, userId];

    const res = await query(
      `select p.id, p.type, p.title, p.created_at, p.user_id, p.status, p.zone_id, z.slug as zone_slug, u.alias as author_alias,
       (select count(*) from post_guesses pg where pg.post_id = p.id) as guesses_count,
       (select count(*) from post_comments cmt where cmt.post_id = p.id and cmt.type = 'comment') as comment_count,
       (select coalesce(sum(pv2.value), 0) from post_votes pv2 where pv2.post_id = p.id and pv2.comment_id is null and pv2.deleted_at is null) as vote_score,
       exists(select 1 from post_guesses pg where pg.post_id = p.id and pg.user_id = $3) as user_has_guessed,
       ux.level as author_level
from posts p
join zones z on z.id = p.zone_id
join users u on u.id = p.user_id
left join user_xp ux on ux.user_id = u.id
where p.status = 'published' and p.type in ('gps-photo', 'quest-completion', 'hide-and-seek')
  and z.id = $2
  and ${zoneVisibleSql('$3')}
  ${filterCondition} ${tagCondition} ${questCondition} ${cursorCondition}
order by p.created_at desc, p.id desc
limit $1`,
      params
    );

    return await enrichPosts(res.rows, userId, { withItems: Boolean(questId) });
  } catch (err) {
    await logerror('getZonePosts error', [err]);
    return [];
  }
}

export async function getPostForView(userId: number, id: number): Promise<FeedPostType | null> {
  try {
    const res = await query(
      `select p.id, p.type, p.title, p.created_at, p.user_id, p.status, p.zone_id, z.slug as zone_slug, u.alias as author_alias,
       (select count(*) from post_guesses pg where pg.post_id = p.id) as guesses_count, zcp.public_url as zone_profile_photo_url,
       ux.level as author_level, z.join_policy as zone_join_policy,
       (select zm.status from zone_members zm where zm.zone_id = z.id and zm.user_id = $2 limit 1) as viewer_membership
from posts p
join zones z on z.id = p.zone_id
join users u on u.id = p.user_id
left join user_xp ux on ux.user_id = u.id
left join content_store zcp on zcp.reference_type = 'zone' and zcp.reference_id = z.id and zcp.content_type = 'profile-photo'
left join hide_and_seek_games hsg on hsg.post_id = p.id
where p.id = $1 and (
  $2 = p.user_id
  -- a suspended post is for its author and for the zone staff who have to decide on it
  or (p.status = 'suspended' and exists (
    select 1 from zone_members zm
    where zm.zone_id = z.id and zm.user_id = $2 and zm.status = 'active' and zm.role in ('owner', 'admin')
  ))
  or (
    p.status in ('published') and (
      z.visibility = 'public'
      or exists (
        select 1 from zone_members zm where zm.zone_id = z.id and zm.user_id = $2 and zm.status = 'active'
      )
    )
    and (
      hsg.id is null
      or hsg.visibility = 'public'
      or exists (
        select 1 from hide_and_seek_invites hi where hi.game_id = hsg.id and hi.user_id = $2
      )
    )
  )
)
limit 1`,
      [id, userId]
    );

    if (res.rowCount === 0) return null;
    const post = (await enrichPosts(res.rows, userId, { withItems: true }))[0] ?? null;
    if (!post) return null;

    // What the viewer may do here is a membership question, answered once for the detail so
    // the screen can show a "join to take part" prompt instead of controls that would fail.
    const row = res.rows[0];
    const membership = (row.viewer_membership ?? null) as PostType['viewerMembership'];
    return {
      ...post,
      viewerCanInteract: membership === 'active',
      viewerMembership: membership,
      zoneJoinPolicy: row.zone_join_policy as PostType['zoneJoinPolicy'],
    };
  } catch (err) {
    await logerror('getPostForView error', [err]);
    return null;
  }
}

export async function getPostSeoMeta(id: number): Promise<PostSeoMetaType | null> {
  try {
    const res = await query(
      `select p.id, p.type, p.title, p.created_at, u.alias as author_alias,
         z.slug as zone_slug, z.name as zone_name, zt.name as tag_name,
         ph.items as photo_items,
         zq.title as quest_title
       from posts p
       join zones z on z.id = p.zone_id
       join users u on u.id = p.user_id
       left join lateral (
         select json_agg(json_build_object('url', uc2.public_url, 'feed', uc2.details->'variants'->>'feed') order by pc2.sort) as items
         from post_content pc2
         join user_content uc2 on uc2.id = pc2.content_id
         where pc2.post_id = p.id
       ) ph on true
       left join post_tags ptt on ptt.post_id = p.id
       left join zone_tags zt on zt.id = ptt.tag_id
       left join post_quest_completions pqc on pqc.post_id = p.id
       left join zone_quests zq on zq.id = pqc.quest_id
       where p.id = $1 and p.status = 'published' and z.visibility = 'public'
       limit 1`,
      [id]
    );

    if (res.rowCount === 0) return null;
    const r = res.rows[0];
    const items: { url: string; feed: string | null }[] = r.photo_items ?? [];

    return {
      id: r.id,
      type: r.type,
      title: r.title,
      date: r.created_at,
      author: r.author_alias,
      // The master upload is the original file, often over 10 MB; link previews skip
      // images that large, so previews get the downscaled variant when there is one.
      images: items.map(i => i.feed || i.url),
      questTitle: r.quest_title ?? null,
      zoneName: r.zone_name?.trim() || r.zone_slug,
      tagName: r.tag_name ?? null,
    };
  } catch (err) {
    await logerror('getPostSeoMeta error', [err]);
    return null;
  }
}

async function getPostById(id: number): Promise<GpsPostType | null> {
  try {
    const res = await query(
      `select p.id, p.type, p.title, p.created_at, p.user_id, p.zone_id, z.slug as zone_slug, u.alias as author_alias, uc.public_url as image_url, uc.details,
       (select count(*) from post_guesses pg where pg.post_id = p.id) as guesses_count
from posts p
join zones z on z.id = p.zone_id
join post_content pc on p.id = pc.post_id
join users u on u.id = p.user_id
join user_content uc on uc.id = pc.content_id
where p.id = $1 and p.status in ('published')
order by pc.sort
limit 1`,
      [id]
    );

    if (res.rowCount === 0) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      type: r.type,
      title: r.title,
      date: r.created_at,
      userId: r.user_id,
      zoneId: r.zone_id,
      zoneSlug: r.zone_slug,
      author: r.author_alias,
      image: r.image_url || null,
      imageVariants: r.details?.variants ?? null,
      dateTaken: r.details?.dateTaken || null,
      status: r.status,
      guessCount: r.guesses_count ?? 0,
    };
  } catch (err) {
    await logerror('getPostById error', [err]);
    return null;
  }
}

export async function postIsGuessedByUser(id: number, userId: number) {
  try {
    const res = await query(
      `select id from post_guesses pg
where pg.post_id = $1 and pg.user_id = $2`,
      [id, userId]
    );

    if (res.rowCount === 0) return false;
    return true;
  } catch (err) {
    await logerror('postIsGuessedByUser error', [err]);
    return false;
  }
}

export async function canUserGuessPost(postId: number): Promise<{ canGuess: boolean; reason?: string }> {
  try {
    const user = await getCurrentUser();

    if (!user) {
      return { canGuess: false, reason: 'not_logged_in' };
    }

    const postRes = await query(
      `select user_id from posts where id = $1 and status = 'published'`,
      [postId]
    );

    if (postRes.rowCount === 0) {
      return { canGuess: false, reason: 'post_not_found' };
    }

    const postAuthorId = postRes.rows[0].user_id;

    if (postAuthorId === user.userId) {
      return { canGuess: false, reason: 'is_author' };
    }

    const userCanGuess = await postIsGuessedByUser(postId, user.userId);

    if (!userCanGuess) {
      return { canGuess: false, reason: 'already_guessed' };
    }

    return { canGuess: true };
  } catch (err) {
    await logerror('canUserGuessPost error', [err]);
    return { canGuess: false, reason: 'error' };
  }
}

/**
 * A created post plus whatever ინვენტარი items the photo's location handed out, so the
 * submit screen can show the find without waiting for the notification to come back.
 */
export type CreatePostResult = {
  postId: number;
  foundItems: FoundItemType[];
};

/**
 * A submit turned down by a rule rather than by a failure, carrying the sentence to show.
 * `null` still means "something broke"; this means "we understood you, and no".
 */
export type CreatePostRefusal = {
  refused: 'same_location' | 'not_member';
  message: string;
};

export type CreatePostOutcome = CreatePostResult | CreatePostRefusal;

export async function createPost({
  title,
  contentId,
  zoneId,
  zoneSlug,
  status = 'published',
  idempotencyKey,
  tagId,
}: {
  title?: string;
  contentId: number;
  zoneId: number;
  zoneSlug: string;
  status?: 'processing' | 'published' | 'failed';
  idempotencyKey?: string | null;
  tagId?: number | null;
}): Promise<CreatePostOutcome | null> {
  try {
    const user = await getCurrentUser();
    if (!user) return null;
    const currentUserId = user.userId;

    // This action is directly callable with any zoneId; the zone picker is only a courtesy.
    // Checked before the idempotency claim so a refusal never spends the key.
    if (!(await canUserPostInZone(currentUserId, zoneId))) {
      return { refused: 'not_member', message: NOT_A_MEMBER_POST_MESSAGE };
    }

    const coordinates = await getContentCoordinates(contentId);

    if (idempotencyKey) {
      const existingReq = await query(
        `SELECT post_id FROM post_submit_requests WHERE user_id = $1 AND request_id = $2 LIMIT 1`,
        [currentUserId, idempotencyKey]
      );

      if ((existingReq.rowCount ?? 0) > 0 && existingReq.rows[0].post_id != null) {
        // A retry of a submit that already went through — the items were granted then.
        return { postId: Number(existingReq.rows[0].post_id), foundItems: [] };
      }

      const claimReq = await query(
        `INSERT INTO post_submit_requests (user_id, request_id)
         VALUES ($1, $2)
         ON CONFLICT (user_id, request_id) DO NOTHING
         RETURNING id`,
        [currentUserId, idempotencyKey]
      );

      if ((claimReq.rowCount ?? 0) === 0) {
        const claimedReq = await query(
          `SELECT post_id FROM post_submit_requests WHERE user_id = $1 AND request_id = $2 LIMIT 1`,
          [currentUserId, idempotencyKey]
        );
        if ((claimedReq.rowCount ?? 0) > 0 && claimedReq.rows[0].post_id != null) {
          return { postId: Number(claimedReq.rows[0].post_id), foundItems: [] };
        }
        return null;
      }
    }

    // Checked after the idempotency block, so that a retry of a submit that already went
    // through returns that post instead of being refused by the row it wrote itself. A
    // refusal here releases the claim it just took: the key was never spent on a post,
    // and the client is free to retry with it once the window passes.
    if (status === 'published') {
      const limit = await checkSameLocationPostLimit({ userId: currentUserId, coordinates });
      if (!limit.allowed) {
        if (idempotencyKey) {
          await query(
            `DELETE FROM post_submit_requests
             WHERE user_id = $1 AND request_id = $2 AND post_id IS NULL`,
            [currentUserId, idempotencyKey]
          );
        }
        return { refused: 'same_location', message: limit.message };
      }
    }

    await clearHiddenDateTaken({ userId: currentUserId, contentId, zoneId });

    const postRes = await query(
      `INSERT INTO posts (user_id, type, title, status, zone_id)
       values ($1, $2, $3, $4, $5)
       RETURNING id`,
      [currentUserId, 'gps-photo', title || null, status, zoneId]
    );

    if ((postRes.rowCount ?? 0) === 0) {
      return null;
    }

    const postId = postRes.rows[0].id;

    await query(
      `INSERT INTO post_content (post_id, content_id, sort) VALUES ($1, $2, $3)`,
      [postId, contentId, 0]
    );

    if (tagId) {
      await query(
        `INSERT INTO post_tags (post_id, tag_id) VALUES ($1, $2) ON CONFLICT (post_id) DO UPDATE SET tag_id = EXCLUDED.tag_id`,
        [postId, tagId]
      );
    }

    if (idempotencyKey) {
      await query(
        `UPDATE post_submit_requests
         SET post_id = $3
         WHERE user_id = $1 AND request_id = $2 AND post_id IS NULL`,
        [currentUserId, idempotencyKey, postId]
      );
    }

    await eventBus.publish('post', status, {
      postId: +postId,
      postType: 'gps-photo',
      postTitle: title || '',
      authorId: +user.userId,
      authorAlias: user.alias,
      zoneId: +zoneId,
      zoneSlug: zoneSlug,
    } as PostPublishedEvent);

    // The location is recorded inline rather than from a gspot-services handler: this row
    // is what the next submit is checked against, and a user posting twice inside the
    // event lag would slip past a check that read a table filled asynchronously.
    if (status === 'published') {
      await recordPostLocation({ userId: currentUserId, postId: +postId, coordinates });
    }

    // Items are granted inline (never for a post still processing) so the submit screen
    // can announce the find; the follow-up notification comes from gspot-services.
    const foundItems =
      status === 'published'
        ? await grantItemsForPost({
            userId: currentUserId,
            userAlias: user.alias,
            postId: +postId,
            coordinates: coordinates ?? (await getPostPhotoCoordinates(+postId)),
          })
        : [];

    return { postId: Number(postId), foundItems };
  } catch (err) {
    await logerror('createPost error', [err]);
    return null;
  }
}

export async function createQuestCompletionPost({
  userId,
  userAlias,
  zoneId,
  zoneSlug,
  questId,
  userQuestId,
  objectives,
}: {
  userId: number;
  userAlias: string;
  zoneId: number;
  zoneSlug: string;
  questId: number;
  userQuestId: number;
  objectives: { objectiveTitle: string | null; photoUrl: string | null; photoVariants: PostImageVariants | null }[];
}): Promise<number | null> {
  try {
    // One post per run: a repeatable quest's runs never overlap, so anything posted
    // since this run was accepted belongs to it.
    const existing = await query(
      `select p.id from posts p
       join post_quest_completions pqc on pqc.post_id = p.id
       join user_quests uq on uq.id = $3
       where pqc.quest_id = $1 and p.user_id = $2 and p.created_at >= uq.accepted_at
       limit 1`,
      [questId, userId, userQuestId]
    );
    if ((existing.rowCount ?? 0) > 0) {
      return Number(existing.rows[0].id);
    }

    const title = ``;

    const photosWithTitles = objectives.filter((o): o is { objectiveTitle: string | null; photoUrl: string; photoVariants: PostImageVariants | null } => !!o.photoUrl);

    // One transaction: the post, its quest link and its photos land together or not at
    // all, so a failing insert can't leave behind a published post nothing can render.
    const postId = await withTransaction(async (client) => {
      const postRes = await client.query(
        `INSERT INTO posts (user_id, type, title, status, zone_id)
         VALUES ($1, 'quest-completion', $2, 'published', $3)
         RETURNING id`,
        [userId, title, zoneId]
      );
      const id = postRes.rows[0].id;

      await client.query(
        `INSERT INTO post_quest_completions (post_id, quest_id) VALUES ($1, $2)`,
        [id, questId]
      );

      for (let i = 0; i < photosWithTitles.length; i++) {
        const { photoUrl, objectiveTitle, photoVariants } = photosWithTitles[i];
        const contentRes = await client.query(
          `INSERT INTO user_content (user_id, type, public_url, details) VALUES ($1, 'quest-photo', $2, $3::jsonb) RETURNING id`,
          [userId, photoUrl, JSON.stringify({ objectiveTitle, variants: photoVariants })]
        );
        await client.query(
          `INSERT INTO post_content (post_id, content_id, sort) VALUES ($1, $2, $3)`,
          [id, contentRes.rows[0].id, i]
        );
      }

      return id;
    });

    await eventBus.publish('post', 'published', {
      postId: +postId,
      postType: 'quest-completion',
      postTitle: title,
      authorId: +userId,
      authorAlias: userAlias,
      zoneId: +zoneId,
      zoneSlug,
    } as PostPublishedEvent);

    // pg returns bigint ids as strings; the event schema wants a number
    return Number(postId);
  } catch (err) {
    await logerror('createQuestCompletionPost error', [err]);
    return null;
  }
}

export async function getPostGuesses(postId: number): Promise<PostGuessType[]> {
  try {
    const data = await query(
      `select pg.id, post_id, user_id, type, details, pg.created_at, u.alias as author_alias
from post_guesses pg
join users u on pg.user_id = u.id
where pg.post_id = $1
order by pg.created_at desc, pg.id desc`,
      [postId]
    );

    return data.rows.map(r => ({
      id: r.id,
      postId: r.post_id,
      userId: r.user_id,
      author: r.author_alias,
      type: r.type,
      createdAt: r.created_at,
      distance: r.details?.distance ?? null,
      score: r.details?.score ?? null,
    }));
  } catch (err) {
    await logerror('get guesses error', [err]);
    return [];
  }
}

export async function getUserGuesses(userId: number): Promise<(PostGuessType & { postTitle: string; postAuthor: string; postUserId: number; inGuessIndex: boolean })[]> {
  try {
    // A zone leaves the guess index with `guess_scoring_rules = {"in_guess_index": false}`;
    // anything else, a missing row included, keeps it in.
    const data = await query(
      `select pg.id, pg.post_id, pg.user_id, pg.type, pg.details, pg.created_at, 
              p.title as post_title, u.alias as post_author, p.user_id as post_user_id,
              (zs.guess_scoring_rules->'in_guess_index') is distinct from 'false'::jsonb as in_guess_index
from post_guesses pg
join posts p on pg.post_id = p.id
join users u on p.user_id = u.id
left join zone_settings zs on zs.zone_id = p.zone_id
where pg.user_id = $1 and p.status = 'published'
order by pg.created_at desc`,
      [userId]
    );

    return data.rows.map(r => ({
      id: r.id,
      postId: r.post_id,
      userId: r.user_id,
      author: '', // The user making the guess
      type: r.type,
      createdAt: r.created_at,
      distance: r.details?.distance ?? null,
      score: r.details?.score ?? null,
      postTitle: r.post_title,
      postAuthor: r.post_author,
      postUserId: r.post_user_id,
      inGuessIndex: Boolean(r.in_guess_index),
    }));
  } catch (err) {
    await logerror('getUserGuesses error', [err]);
    return [];
  }
}

export async function createPostGuess({ postId, coordinates, distance, score }: { postId: number; coordinates: { latitude: number; longitude: number } | null; distance: number, score: number }): Promise<PostGuessType | null> {
  try {
    const user = await getCurrentUser();
    if (!user) return null;
    const userId = user.userId;

    // The client blocks this too, but the action is directly callable.
    if (coordinates && !isInGeorgia(coordinates.latitude, coordinates.longitude)) {
      console.warn('createPostGuess rejected guess outside Georgia', coordinates);
      return null;
    }

    if (!(await canUserInteractWithPost(userId, postId))) return null;

    const post = await getPostById(postId);

    const exists = await query(
      `select pg.id, pg.post_id, pg.user_id, pg.type, pg.details, pg.created_at, u.alias as author_alias
       from post_guesses pg
       join users u on pg.user_id = u.id
       where pg.post_id = $1 and pg.user_id = $2 limit 1`,
      [postId, userId]
    );
    if (exists?.rowCount ?? 0 > 0) {
      const r = exists.rows[0];
      return {
        id: r.id,
        postId: r.post_id,
        userId: r.user_id,
        author: r.author_alias,
        type: r.type,
        createdAt: r.created_at,
        distance: r.details?.distance ?? null,
        score: r.details?.score ?? null,
      };
    }

    const data = await query(
      `insert into post_guesses (post_id, user_id, type, details) values ($1, $2, $3, $4) returning id, created_at`,
      [postId, userId, 'gps-guess', JSON.stringify({ coordinates: coordinates ?? null, distance, score })]
    );

    const guessId = data.rows[0].id;

    await createGuessComment({ postId, userId, guessId, score, distance });

    await eventBus.publish('post', 'guessed', {
      postId: +postId,
      guessType: 'gps-guess',
      authorId: +post!.userId,
      authorAlias: post!.author,
      userId: +user.userId,
      userAlias: user.alias,
      score,
      zoneId: +(post!.zoneId ?? 0),
      zoneSlug: post!.zoneSlug || 'public',
    } as PostGuessedEvent);

    return {
      id: guessId,
      postId: postId,
      userId: userId,
      author: user.alias,
      type: 'gps-guess',
      createdAt: data.rows[0].created_at,
      distance: distance,
      score: score,
    };
  } catch (err) {
    await logerror('createPostGuess error', [err]);
    return null;
  }
}

// Web entry point — the mobile API calls createPhotoGuessForUser directly.
export async function createPhotoGuess(input: {
  postId: number;
  coordinates: { latitude: number; longitude: number };
  distance: number;
  score: number;
  imageUrl: string;
}): Promise<PhotoGuessType | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  return createPhotoGuessForUser(user.userId, user.alias, input);
}

// Same as createPhotoGuess, by explicit user — shared by the web flow and /api/v1.
// Idempotent: a user who already guessed this post gets their existing guess back, with no
// items — only the guess that was just made rolls loot.
export async function createPhotoGuessForUser(
  userId: number,
  alias: string,
  { postId, coordinates, distance, score, imageUrl }: {
    postId: number;
    coordinates: { latitude: number; longitude: number };
    distance: number;
    score: number;
    imageUrl: string;
  }
): Promise<PhotoGuessType | null> {
  try {
    if (!(await canUserInteractWithPost(userId, postId))) return null;

    const post = await getPostById(postId);
    if (!post) return null;

    const exists = await query(
      `select pg.id, pg.post_id, pg.user_id, pg.type, pg.details, pg.created_at, u.alias as author_alias
       from post_guesses pg
       join users u on pg.user_id = u.id
       where pg.post_id = $1 and pg.user_id = $2 limit 1`,
      [postId, userId]
    );
    if ((exists?.rowCount ?? 0) > 0) {
      const r = exists.rows[0];
      return {
        id: r.id,
        postId: r.post_id,
        userId: r.user_id,
        author: r.author_alias,
        type: r.type,
        createdAt: r.created_at,
        distance: r.details?.distance ?? null,
        score: r.details?.score ?? null,
        foundItems: [],
      };
    }

    const data = await query(
      `insert into post_guesses (post_id, user_id, type, details) values ($1, $2, $3, $4) returning id, created_at`,
      [postId, userId, 'gps-photo-guess', JSON.stringify({ coordinates, distance, score })]
    );

    const guessId = data.rows[0].id;

    // Same treatment post photos get: downscaled feed/thumb WebPs beside the master,
    // so the comment thread renders a small image instead of the full-size upload.
    // On failure `processed` is null and the master URL is used alone, as before.
    const processed = await processUploadedPhoto(imageUrl);
    const storedUrl = processed?.displayUrl ?? imageUrl;
    const imageVariants = processed?.variants ?? null;

    await query(
      `insert into user_content (user_id, type, public_url, details)
       values ($1, 'guess-photo', $2, $3)`,
      [userId, storedUrl, JSON.stringify({ guessId, postId, ...(imageVariants ? { variants: imageVariants } : {}) })]
    );

    const commentId = await createGuessComment({ postId, userId, guessId, score, distance, type: 'gps-photo-guess-comment', imageUrl: storedUrl, imageVariants });

    // The photo's own GPS is where the guesser stood, so it can find items like a post photo
    // does — good guess or bad. Granted inline so the guesser sees the find at once; the
    // follow-up notification comes from gspot-services. See grantItemsForGuess for the
    // farming guard.
    const foundItems = await grantItemsForGuess({
      userId,
      userAlias: alias,
      postId,
      guessId: Number(guessId),
      commentId,
      coordinates,
    });

    await eventBus.publish('post', 'guessed', {
      postId: +postId,
      guessType: 'gps-photo-guess',
      authorId: +post.userId,
      authorAlias: post.author,
      userId: +userId,
      userAlias: alias,
      score,
      zoneId: +(post.zoneId ?? 0),
      zoneSlug: post.zoneSlug || 'public',
    } as PostGuessedEvent);

    return {
      id: guessId,
      postId: postId,
      userId: userId,
      author: alias,
      type: 'gps-photo-guess',
      createdAt: data.rows[0].created_at,
      distance: distance,
      score: score,
      foundItems,
    };
  } catch (err) {
    await logerror('createPhotoGuessForUser error', [err]);
    return null;
  }
}

// Web entry point — the mobile API calls getPhotoCoordinatesForUser directly.
export async function getPhotoCoordinates({ postId }: { postId: number }): Promise<{ coordinates: { latitude: number; longitude: number } } | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  return getPhotoCoordinatesForUser(user.userId, postId);
}

// The post photo's true coordinates — used to score a guess, so it is gated like one: only
// a member of the zone may ask for the answer.
export async function getPhotoCoordinatesForUser(
  userId: number,
  postId: number
): Promise<{ coordinates: { latitude: number; longitude: number } } | null> {
  try {
    if (!(await canUserInteractWithPost(userId, postId))) return null;

    const data = await query(
      `select details from posts p
    join post_content pc on p.id = pc.post_id
         join user_content uc on uc.id = pc.content_id
where p.id = $1`,
      [postId]
    );

    return { coordinates: data.rows[0].details.coordinates };
  } catch (err) {
    await logerror('getPhotoCoordinatesForUser error', [err]);
    return null;
  }
}

// Web entry point — the mobile API calls getPostGuessMapPointsForUser directly.
export async function getPostGuessMapPoints(postId: number): Promise<PostGuessMapDataType> {
  const user = await getCurrentUser();
  if (!user) return { guessPoints: [], photoCoordinates: null };
  return getPostGuessMapPointsForUser(user.userId, postId);
}

// Every guess placed on a post, plus the real photo location. Author-only — revealing the
// true coordinates to anyone else would give the answer away. The one exception is the zone's
// owners and admins, and only while the post is under dispute: they cannot judge a contested
// location without seeing it.
export async function getPostGuessMapPointsForUser(
  userId: number,
  postId: number
): Promise<PostGuessMapDataType> {
  try {
    const ownerRes = await query(
      `select user_id from posts where id = $1 limit 1`,
      [postId]
    );

    if (ownerRes.rowCount === 0) return { guessPoints: [], photoCoordinates: null };
    if (
      Number(ownerRes.rows[0].user_id) !== Number(userId) &&
      !(await canReviewPostLocation(userId, postId))
    ) {
      return { guessPoints: [], photoCoordinates: null };
    }

    const data = await query(
      `select pg.details, u.alias as author_alias
from post_guesses pg
join users u on pg.user_id = u.id
where pg.post_id = $1
order by pg.created_at desc`,
      [postId]
    );

    const points: PostGuessMapPointType[] = [];
    for (const r of data.rows) {
      const lat = Number(r.details?.coordinates?.latitude);
      const lng = Number(r.details?.coordinates?.longitude);
      if (!isFinite(lat) || !isFinite(lng)) continue;

      points.push({
        author: r.author_alias,
        score: r.details?.score ?? null,
        distance: r.details?.distance ?? null,
        coordinates: { latitude: lat, longitude: lng },
      });
    }

    const photoRes = await query(
      `select uc.details from posts p
       join post_content pc on p.id = pc.post_id
       join user_content uc on uc.id = pc.content_id
       where p.id = $1 limit 1`,
      [postId]
    );

    let photoCoordinates: { latitude: number; longitude: number } | null = null;
    if (photoRes.rowCount && photoRes.rowCount > 0) {
      const lat = Number(photoRes.rows[0].details?.coordinates?.latitude);
      const lng = Number(photoRes.rows[0].details?.coordinates?.longitude);
      if (isFinite(lat) && isFinite(lng)) {
        photoCoordinates = { latitude: lat, longitude: lng };
      }
    }

    return { guessPoints: points, photoCoordinates };
  } catch (err) {
    await logerror('getPostGuessMapPointsForUser error', [err]);
    return { guessPoints: [], photoCoordinates: null };
  }
}

// Web entry point — the mobile API calls updatePostTitleForUser directly.
export async function updatePostTitle(postId: number, newTitle: string) {
  const user = await getCurrentUser();
  if (!user) return false;
  return updatePostTitleForUser(user.userId, postId, newTitle);
}

// Renames a post. The `user_id` predicate is the ownership check — a non-owner
// simply matches no rows.
export async function updatePostTitleForUser(userId: number, postId: number, newTitle: string) {
  try {
    const res = await query(
      `update posts set title = $1 where id = $2 and user_id = $3 returning id`,
      [newTitle, postId, userId]
    );

    return res.rowCount === 1;
  } catch (err) {
    await logerror('updatePostTitleForUser error', [err]);
    return false;
  }
}

export async function deletePost(postId: number) {
  try {
    const user = await getCurrentUser();
    if (!user) return false;

    const postRes = await query(
      `select p.id, p.type, p.user_id, p.zone_id, z.slug as zone_slug, u.alias as author_alias
       from posts p
       join zones z on z.id = p.zone_id
       join users u on p.user_id = u.id
       where p.id = $1 and p.status != 'deleted'`,
      [postId]
    );

    if (postRes.rowCount === 0) {
      return false;
    }

    const post = postRes.rows[0];

    if (user.userId != +post.user_id) {
      return false;
    }

    await query(`update posts set status = 'deleted', deleted_at = now() where id = $1`, [postId]);

    await eventBus.publish('post', 'deleted', {
      postId: +postId,
      postType: post.type,
      authorId: +post.user_id,
      authorAlias: post.author_alias,
      zoneId: +post.zone_id,
      zoneSlug: post.zone_slug,
    } as PostDeletedEvent);

    return true;
  } catch (err) {
    await logerror('deletePost error', [err]);
    return false;
  }
}
