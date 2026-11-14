"use server";

import { query } from '@/lib/db';
import { getCurrentUser } from '@/lib/session';
import { canUserInteractWithPost } from '@/lib/post-access';
import { logerror } from '@/lib/logger';
import type { PostCommentType } from '@/types/post-comment';
import type { ItemQuality, PostItemType } from '@/types/item';
import type { PostImageVariants } from '@/types/post';
import { canSeeCheckPhoto } from '@/types/hide-and-seek';
import { eventBus } from '@/lib/eventBus';
import type { PostCommentCreatedEvent } from '@/types/events/post-comment-created';

/**
 * Check photos stay hidden while a დამალობანა runs — only the seeker who took it and
 * the host can see it before the game ends. Distance is public by design. Stripping here
 * rather than in the component matters: the URL must never reach the client at all.
 */
function redactCheckPhoto(row: any, viewerId?: number | null): PostCommentType['metadata'] {
  const metadata = row.metadata ?? null;
  if (!metadata || row.type !== 'hide-and-seek-check-comment') return metadata;

  if (canSeeCheckPhoto(viewerId, Number(row.user_id), Number(row.game_host_id), row.game_status)) {
    return metadata;
  }

  const { imageUrl: _imageUrl, imageVariants: _imageVariants, ...visible } = metadata;
  return visible;
}

// The items each on-site guess found, from `comment_items` joined to the live catalog row —
// like `fetchPostItems` in lib/posts.ts, the icon is read here and never stored on the
// comment. Decoration only: a failed read is logged and the thread renders without it.
async function fetchCommentItems(ids: number[]): Promise<Map<number, PostItemType[]>> {
  const map = new Map<number, PostItemType[]>();
  if (ids.length === 0) return map;

  try {
    const res = await query(
      `select ci.comment_id, i.alias, i.name, i.description, i.icon_url, i.quality, i.stackable
         from comment_items ci
         join items i on i.id = ci.item_id
        where ci.comment_id = any($1::int[])
        order by ci.comment_id, ci.sort, ci.item_id`,
      [ids]
    );

    for (const r of res.rows) {
      const commentId = Number(r.comment_id);
      const list = map.get(commentId) ?? [];
      list.push({
        alias: r.alias,
        name: r.name,
        description: r.description ?? null,
        iconUrl: r.icon_url ?? null,
        quality: (r.quality ?? 'common') as ItemQuality,
        stackable: Boolean(r.stackable),
      });
      map.set(commentId, list);
    }
  } catch (err) {
    await logerror('fetchCommentItems error', [err]);
  }
  return map;
}

export async function getPostComments(postId: number, currentUserId?: number | null): Promise<PostCommentType[]> {
  try {
    const res = await query(
      `select c.id, c.post_id, c.user_id, c.parent_id, c.body, c.type, c.metadata, c.guess_id, c.created_at, c.deleted_at,
              u.alias as author_alias, ux.level as author_level,
              coalesce(vx.score, 0) as vote_score,
              uv.value as user_vote,
              coalesce(rx.rewards, '[]'::json) as rewards,
              ur.reward_key as user_reward,
              hsg.user_id as game_host_id, hsg.status as game_status
       from post_comments c
       join users u on u.id = c.user_id
       left join user_xp ux on ux.user_id = u.id
       left join lateral (
         select sum(v.value)::int as score
         from post_votes v
         where v.comment_id = c.id and v.deleted_at is null
       ) vx on true
       left join post_votes uv on uv.comment_id = c.id and uv.user_id = $2 and uv.deleted_at is null
       left join lateral (
         select json_agg(json_build_object('key', t.reward_key, 'count', t.cnt, 'name', t.name, 'iconUrl', t.icon_url) order by t.cnt desc, t.reward_key) as rewards
         from (
           select r.reward_key, count(*)::int as cnt, rw.name, rw.icon_url
           from post_rewards r
           join rewards rw on rw.key = r.reward_key
           where r.comment_id = c.id and r.deleted_at is null
           group by r.reward_key, rw.name, rw.icon_url
         ) t
       ) rx on true
       left join post_rewards ur on ur.comment_id = c.id and ur.user_id = $2 and ur.deleted_at is null
       left join hide_and_seek_games hsg on hsg.post_id = c.post_id
       where c.post_id = $1
       order by c.created_at desc, c.id desc`,
      [postId, currentUserId ?? 0]
    );

    // Only an on-site guess's comment can carry items, so only those ids are looked up.
    const photoGuessIds = res.rows
      .filter(r => r.type === 'gps-photo-guess-comment')
      .map(r => Number(r.id));
    const commentItems = await fetchCommentItems(photoGuessIds);

    return res.rows.map(r => ({
      id: r.id,
      postId: r.post_id,
      userId: r.user_id,
      author: r.author_alias,
      parentId: r.parent_id ?? null,
      body: r.body,
      type: r.type,
      metadata: redactCheckPhoto(r, currentUserId),
      guessId: r.guess_id ?? null,
      createdAt: r.created_at,
      deletedAt: r.deleted_at ?? null,
      authorLevel: r.author_level ?? null,
      voteScore: Number(r.vote_score ?? 0),
      userVote: r.user_vote ?? null,
      rewards: r.rewards ?? [],
      userReward: r.user_reward ?? null,
      ...(commentItems.get(Number(r.id)) ? { items: commentItems.get(Number(r.id)) } : {}),
      children: [],
    }));
  } catch (err) {
    await logerror('getPostComments error', [err]);
    return [];
  }
}

export async function createPostComment(
  postId: number,
  body: string,
  parentId?: number | null
): Promise<PostCommentType | null> {
  try {
    const user = await getCurrentUser();
    if (!user) return null;

    if (!(await canUserInteractWithPost(user.userId, postId))) return null;

    const trimmed = body.trim();
    if (!trimmed || trimmed.length > 2000) return null;

    const res = await query(
      `insert into post_comments (post_id, user_id, parent_id, body, type)
       values ($1, $2, $3, $4, 'comment')
       returning id, created_at`,
      [postId, user.userId, parentId ?? null, trimmed]
    );

    if ((res.rowCount ?? 0) === 0) return null;
    const r = res.rows[0];

    let parent: PostCommentCreatedEvent['parent'] = null;
    if (parentId !== null && parentId !== undefined) {
      const parentRes = await query(
        `select c.id as parent_id, c.user_id as commenter_id, u.alias as commenter_alias
         from post_comments c
         join users u on u.id = c.user_id
         where c.id = $1 and c.post_id = $2
         limit 1`,
        [parentId, postId]
      );

      if ((parentRes.rowCount ?? 0) > 0) {
        const parentRow = parentRes.rows[0];
        parent = {
          id: Number(parentRow.parent_id),
          commenterId: Number(parentRow.commenter_id),
          commenterAlias: parentRow.commenter_alias,
        };
      }
    }

    const postRes = await query(
      `select p.user_id as post_author_id, u.alias as post_author_alias, p.zone_id, z.slug as zone_slug
       from posts p
       join users u on u.id = p.user_id
       join zones z on z.id = p.zone_id
       where p.id = $1
       limit 1`,
      [postId]
    );

    if ((postRes.rowCount ?? 0) > 0) {
      const postRow = postRes.rows[0];
      await eventBus.publish('post', 'comment-created', {
        postId: +postId,
        commentId: r.id,
        parent,
        commentType: 'comment',
        commentBody: trimmed,
        postAuthorId: Number(postRow.post_author_id),
        postAuthorAlias: postRow.post_author_alias,
        commenterId: user.userId,
        commenterAlias: user.alias,
        zoneId: Number(postRow.zone_id),
        zoneSlug: postRow.zone_slug,
      } as PostCommentCreatedEvent);
    }

    return {
      id: r.id,
      postId,
      userId: user.userId,
      author: user.alias,
      parentId: parentId ?? null,
      body: trimmed,
      type: 'comment',
      metadata: null,
      guessId: null,
      createdAt: r.created_at,
      deletedAt: null,
      children: [],
    };
  } catch (err) {
    await logerror('createPostComment error', [err]);
    return null;
  }
}

export async function createGuessComment({
  postId,
  userId,
  guessId,
  score,
  distance,
  type = 'gps-guess-comment',
  imageUrl,
  imageVariants,
}: {
  postId: number;
  userId: number;
  guessId: number;
  score: number;
  distance: number;
  type?: 'gps-guess-comment' | 'gps-photo-guess-comment';
  imageUrl?: string;
  imageVariants?: PostImageVariants | null;
}): Promise<number | null> {
  try {
    const res = await query(
      `insert into post_comments (post_id, user_id, body, type, metadata, guess_id)
       values ($1, $2, '', $3, $4, $5)
       returning id`,
      [
        postId,
        userId,
        type,
        JSON.stringify({
          score,
          distance,
          ...(imageUrl ? { imageUrl } : {}),
          ...(imageVariants ? { imageVariants } : {}),
        }),
        guessId,
      ]
    );
    return Number(res.rows[0].id);
  } catch (err) {
    await logerror('createGuessComment error', [err]);
    return null;
  }
}
