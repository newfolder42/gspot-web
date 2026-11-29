/**
 * Published after an approver has accepted or rejected a request. gspot-services reads the
 * row and tells the user who asked.
 */
export interface TradeReviewedEvent {
  tradeId: number;
}
