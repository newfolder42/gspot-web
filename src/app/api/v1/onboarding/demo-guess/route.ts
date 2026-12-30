import { NextRequest, NextResponse } from 'next/server';
import { requireMobileUser } from '@/app/api/v1/_utils/auth';
import { scoreGuestGuess } from '@/lib/guestDemo';
import { logerror } from '@/lib/logger';

/**
 * One try at a welcome-flow photo (`demoPosts` of `GET /onboarding`). Body:
 * `{ postId, latitude, longitude }`. Answers `{ distance }` — rounded metres, 0 meaning
 * under 100 — or `{ outside: true }` for a pin outside Georgia. Nothing is saved.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireMobileUser(req);
    if (auth.response) return auth.response;

    const body = await req.json().catch(() => null);
    const result = await scoreGuestGuess(body?.postId, {
      latitude: body?.latitude,
      longitude: body?.longitude,
    });
    if (!result) {
      return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch (err) {
    await logerror('POST /api/v1/onboarding/demo-guess error', { error: String(err) });
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
