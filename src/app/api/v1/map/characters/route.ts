import { NextRequest, NextResponse } from 'next/server';
import { requireMobileUser } from '@/app/api/v1/_utils/auth';
import { getMapCharacters } from '@/lib/characterMap';
import { logerror } from '@/lib/logger';

// GET /api/v1/map/characters — the characters the caller can find on the map right now, one
// entry per live location. The app polls it, since schedules open and close with the clock.
export async function GET(req: NextRequest) {
  try {
    const auth = await requireMobileUser(req);
    if (auth.response) return auth.response;

    const characters = await getMapCharacters(auth.user.userId);
    if (!characters) return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });

    return NextResponse.json({ characters });
  } catch (err) {
    await logerror('GET /api/v1/map/characters error', { error: String(err) });
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
