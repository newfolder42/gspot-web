/**
 * Published after a trade's transaction has committed — the items have already moved, whether
 * on the user's confirm or on an approver's. gspot-services only recounts the
 * items_collected achievement.
 */
export interface TradeCompletedEvent {
  userId: number;
  tradeId: number;
  /** null when the offer has been removed since the request */
  offerId: number | null;
}
