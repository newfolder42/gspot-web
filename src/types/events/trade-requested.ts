/**
 * Published after a request on a manual offer has been filed. gspot-services reads the row
 * and tells everyone who may decide on it.
 */
export interface TradeRequestedEvent {
  userId: number;
  tradeId: number;
}
