import { NextRequest, NextResponse } from 'next/server';
import { requireMobileUser } from '@/app/api/v1/_utils/auth';
import { logerror } from '@/lib/logger';
import { cancelTrade } from '@/lib/trades';

type Context = { params: Promise<{ tradeId: string }> };

// POST /api/v1/trades/:tradeId/cancel — the asker takes a waiting request back. `success`
// is false when there was nothing of theirs still waiting.
export async function POST(req: NextRequest, context: Context) {
  try {
    const auth = await requireMobileUser(req);
    if (auth.response) return auth.response;

    const tradeId = Number((await context.params).tradeId);
    if (!Number.isInteger(tradeId) || tradeId <= 0) {
      return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    }

    return NextResponse.json({ success: await cancelTrade(auth.user.userId, tradeId) });
  } catch (err) {
    await logerror('POST /api/v1/trades/[tradeId]/cancel error', { error: String(err) });
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
