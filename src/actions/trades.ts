'use server';

import { headers } from 'next/headers';
import { isMobileUserAgent } from '@/lib/device';
import { logerror } from '@/lib/logger';
import { getCurrentUser } from '@/lib/session';
import {
  cancelTrade,
  executeTrade,
  getTradeLists,
  getTradeWindow,
  reviewTrade,
  TradeRequestSchema,
  TradeReviewSchema,
} from '@/lib/trades';
import type {
  ReviewDecision,
  ReviewResult,
  TradeListsType,
  TradeRequest,
  TradeResult,
  TradeWindowType,
} from '@/types/trade';

/** A character's trade window for the signed-in user. null when it cannot be shown. */
export async function loadTradeWindowAction(
  characterId: number
): Promise<{ viewerId: number; window: TradeWindowType } | null> {
  try {
    const user = await getCurrentUser();
    if (!user || !Number.isInteger(characterId)) return null;
    const window = await getTradeWindow(user.userId, characterId);
    return window ? { viewerId: user.userId, window } : null;
  } catch (err) {
    await logerror('loadTradeWindowAction error', [err]);
    return null;
  }
}

/**
 * A trade, or a request, from the website. Only a phone's browser may make one; on a computer
 * the location is too easy to set by hand. Like quest location tasks, this goes by the
 * browser's own word.
 */
export async function executeTradeAction(request: TradeRequest): Promise<TradeResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, reason: 'error' };

  if (!isMobileUserAgent((await headers()).get('user-agent'))) return { success: false, reason: 'device' };

  const parsed = TradeRequestSchema.safeParse(request);
  if (!parsed.success) return { success: false, reason: 'error' };

  return executeTrade(user.userId, 'web', parsed.data);
}

/** The signed-in user's trades and what waits for their decision. null when it cannot be told. */
export async function loadTradeListsAction(): Promise<TradeListsType | null> {
  try {
    const user = await getCurrentUser();
    return user ? await getTradeLists(user.userId) : null;
  } catch (err) {
    await logerror('loadTradeListsAction error', [err]);
    return null;
  }
}

export async function cancelTradeAction(tradeId: number): Promise<boolean> {
  const user = await getCurrentUser();
  if (!user || !Number.isInteger(tradeId)) return false;
  return cancelTrade(user.userId, tradeId);
}

/** An approver's decision. Any device will do: deciding needs no location. */
export async function reviewTradeAction(
  tradeId: number,
  decision: ReviewDecision,
  reason?: string
): Promise<ReviewResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, reason: 'forbidden' };

  const parsed = TradeReviewSchema.safeParse({ decision, reason });
  if (!parsed.success || !Number.isInteger(tradeId)) return { success: false, reason: 'error' };

  return reviewTrade(user.userId, tradeId, parsed.data.decision, parsed.data.reason);
}
