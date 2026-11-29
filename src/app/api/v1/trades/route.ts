import { NextRequest, NextResponse } from 'next/server';
import { requireMobileUser } from '@/app/api/v1/_utils/auth';
import { logerror } from '@/lib/logger';
import { executeTrade, getTradeLists, TradeRequestSchema } from '@/lib/trades';

// GET /api/v1/trades — the caller's own trades, and the requests waiting for their decision.
export async function GET(req: NextRequest) {
  try {
    const auth = await requireMobileUser(req);
    if (auth.response) return auth.response;

    return NextResponse.json(await getTradeLists(auth.user.userId));
  } catch (err) {
    await logerror('GET /api/v1/trades error', { error: String(err) });
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}

// POST /api/v1/trades — trades with a character, or files a request, for the Android app. A
// refusal is a normal answer: 200 with `success: false` and the reason.
export async function POST(req: NextRequest) {
  try {
    const auth = await requireMobileUser(req);
    if (auth.response) return auth.response;

    const parsed = TradeRequestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });

    return NextResponse.json(await executeTrade(auth.user.userId, 'android', parsed.data));
  } catch (err) {
    await logerror('POST /api/v1/trades error', { error: String(err) });
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
