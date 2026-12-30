/**
 * The "where is this?" try a newcomer gets: on the home page when logged out, and as the
 * first step of the welcome flow (web and app).
 *
 * No "use server" here on purpose: getGuestDemoAnswer reads a photo's true location,
 * so nothing in this file may be callable from the browser.
 */
import { query } from '@/lib/db';
import { logerror } from '@/lib/logger';
import { isInGeorgia } from '@/lib/geo';
import { haversineMeters } from '@/lib/gpsPhotoGuessScore';
import type { GuestDemoPost, GuestGuessResult } from '@/types/post';

// Only the most-guessed public photos are ever offered. A guest can retry as often as they
// like, so a spot in this pool can be narrowed down by repeated tries; keeping to photos that
// many players have already spent their one guess on limits what that is worth.
const POOL_SIZE = 12;

const poolSql = `
  select p.id, count(pg.id)::int as guess_count
    from posts p
    join zones z on z.id = p.zone_id
    left join post_guesses pg on pg.post_id = p.id
   where p.status = 'published' and p.type = 'gps-photo' and z.visibility = 'public'
   group by p.id
   order by count(pg.id) desc, p.id
   limit ${POOL_SIZE}`;

/** The pool in random order. Carries no coordinates and no title, either of which gives the answer away. */
export async function getGuestDemoPosts(): Promise<GuestDemoPost[]> {
  try {
    const res = await query(
      `with pool as (${poolSql})
       select p.id, u.alias as author_alias, pool.guess_count, ph.url, ph.feed_url
         from pool
         join posts p on p.id = pool.id
         join users u on u.id = p.user_id
         join lateral (
           select uc.public_url as url, uc.details->'variants'->>'feed' as feed_url
             from post_content pc
             join user_content uc on uc.id = pc.content_id
            where pc.post_id = p.id and uc.details->'coordinates'->>'latitude' is not null
            order by pc.sort
            limit 1
         ) ph on true
        order by random()`
    );

    return res.rows.map((r) => ({
      id: Number(r.id),
      author: r.author_alias,
      image: r.feed_url ?? r.url,
      guessCount: r.guess_count,
    }));
  } catch (err) {
    await logerror('getGuestDemoPosts error', [err]);
    return [];
  }
}

/** The true location of a photo in the pool; `null` for any other post. */
async function getGuestDemoAnswer(postId: number): Promise<{ latitude: number; longitude: number } | null> {
  try {
    const res = await query(
      `with pool as (${poolSql})
       select uc.details->'coordinates' as coordinates
         from pool
         join post_content pc on pc.post_id = pool.id
         join user_content uc on uc.id = pc.content_id
        where pool.id = $1 and uc.details->'coordinates'->>'latitude' is not null
        order by pc.sort
        limit 1`,
      [postId]
    );

    return res.rows[0]?.coordinates ?? null;
  } catch (err) {
    await logerror('getGuestDemoAnswer error', [err]);
    return null;
  }
}

// Coarse on purpose: an exact figure would give the spot away in three tries.
// This slows that down, it does not prevent it.
function roundDistance(meters: number): number {
  if (meters < 100) return 0;
  if (meters < 1000) return Math.round(meters / 100) * 100;
  if (meters < 10000) return Math.round(meters / 500) * 500;
  return Math.round(meters / 1000) * 1000;
}

/**
 * How far off a try at one of the pool photos was. Nothing is saved, and only the rounded
 * distance goes back — never the photo's location. A distance of 0 means under 100 m.
 * `null` when the post is not in the pool. Arguments come straight from the client.
 */
export async function scoreGuestGuess(
  postId: number,
  guess: { latitude: number; longitude: number }
): Promise<GuestGuessResult | null> {
  if (!isInGeorgia(guess?.latitude, guess?.longitude)) return { outside: true };
  if (!Number.isInteger(postId)) return null;

  const answer = await getGuestDemoAnswer(postId);
  if (!answer) return null;

  return { distance: roundDistance(haversineMeters(answer, guess)) };
}
