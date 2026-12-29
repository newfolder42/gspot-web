import { NextRequest, NextResponse } from 'next/server';
import { requireMobileUser } from '@/app/api/v1/_utils/auth';
import { getFeedEventBubbles, getOwnFeedEvents } from '@/lib/feedEvents';
import { logerror } from '@/lib/logger';

// GET /api/v1/feed/events — the "ამბები" strip: preview bubbles (quests /
// achievements completed by people you follow) plus your own recent events.
// Zone leaderboard events are sent only to clients that ask with
// ?include=zone_leaderboard — older app builds can't render them.
export async function GET(req: NextRequest) {
  try {
    const auth = await requireMobileUser(req);
    if (auth.response) return auth.response;

    const options = { leaderboards: req.nextUrl.searchParams.get('include') === 'zone_leaderboard' };
    const [bubbles, own] = await Promise.all([
      getFeedEventBubbles(auth.user.userId, options),
      getOwnFeedEvents(auth.user.userId, options),
    ]);

    return NextResponse.json({ bubbles, own });
  } catch (err) {
    await logerror('GET /api/v1/feed/events error', { error: String(err) });
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
