import { NextRequest, NextResponse } from 'next/server';
import { requireMobileUser } from '@/app/api/v1/_utils/auth';
import { logerror } from '@/lib/logger';
import { reviewTrade, TradeReviewSchema } from '@/lib/trades';

type Context = { params: Promise<{ tradeId: string }> };

// POST /api/v1/trades/:tradeId/review — an approver accepts or rejects a waiting request.
// Who may is checked with the decision; a refusal is 200 with `success: false` and why.
export async function POST(req: NextRequest, context: Context) {
  try {
    const auth = await requireMobileUser(req);
    if (auth.response) return auth.response;

    const tradeId = Number((await context.params).tradeId);
    const parsed = TradeReviewSchema.safeParse(await req.json().catch(() => null));
    if (!Number.isInteger(tradeId) || tradeId <= 0 || !parsed.success) {
      return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    }

    return NextResponse.json(
      await reviewTrade(auth.user.userId, tradeId, parsed.data.decision, parsed.data.reason)
    );
  } catch (err) {
    await logerror('POST /api/v1/trades/[tradeId]/review error', { error: String(err) });
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
