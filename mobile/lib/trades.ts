import * as Location from 'expo-location';
import { apiClient } from '@/lib/api';
import type {
  ReviewDecision,
  ReviewResult,
  TradeListsType,
  TradePosition,
  TradeRequest,
  TradeResult,
  TradeWindowType,
} from '@/types/trade';

const POSITION_TIMEOUT_MS = 15_000;

export const tradesApi = {
  /** A character's offers, with what the caller holds, may still take, and why not. */
  getWindow: (characterId: number): Promise<TradeWindowType> =>
    apiClient.get<TradeWindowType>(`/map/characters/${characterId}/trade`).then((r) => r.data),

  /** A refusal comes back as a normal answer with its reason. */
  trade: (request: TradeRequest): Promise<TradeResult> =>
    apiClient.post<TradeResult>('/trades', request).then((r) => r.data),

  /** My own trades, and the requests waiting for my approval. */
  getLists: (): Promise<TradeListsType> => apiClient.get<TradeListsType>('/trades').then((r) => r.data),

  /** false when there was nothing of mine still waiting. */
  cancel: (tradeId: number): Promise<boolean> =>
    apiClient.post<{ success: boolean }>(`/trades/${tradeId}/cancel`).then((r) => r.data.success),

  review: (tradeId: number, decision: ReviewDecision, reason?: string): Promise<ReviewResult> =>
    apiClient.post<ReviewResult>(`/trades/${tradeId}/review`, { decision, reason }).then((r) => r.data),
};

/**
 * A fresh reading at the moment of the trade, with Android's mocked-location flag, which the
 * server refuses. null when no fix comes in time.
 */
export async function readTradePosition(): Promise<TradePosition | null> {
  try {
    const fix = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), POSITION_TIMEOUT_MS)),
    ]);
    if (!fix) return null;

    return {
      latitude: fix.coords.latitude,
      longitude: fix.coords.longitude,
      accuracy: fix.coords.accuracy,
      mocked: fix.mocked ?? false,
    };
  } catch {
    return null;
  }
}

/** A random version-4 UUID: one per confirmed trade, so the server can spot a repeat. */
export function newRequestKey(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
