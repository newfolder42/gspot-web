import { NextRequest, NextResponse } from 'next/server';
import { requireMobileUser } from '@/app/api/v1/_utils/auth';
import { logerror } from '@/lib/logger';
import { getTradeWindow } from '@/lib/trades';

type Context = { params: Promise<{ characterId: string }> };

// GET /api/v1/map/characters/:characterId/trade — the character's offers, with what the
// caller holds, may still take, and why not.
export async function GET(req: NextRequest, context: Context) {
  try {
    const auth = await requireMobileUser(req);
    if (auth.response) return auth.response;

    const characterId = Number((await context.params).characterId);
    if (!Number.isInteger(characterId) || characterId <= 0) {
      return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    }

    const window = await getTradeWindow(auth.user.userId, characterId);
    if (!window) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });

    return NextResponse.json(window);
  } catch (err) {
    await logerror('GET /api/v1/map/characters/[characterId]/trade error', { error: String(err) });
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
