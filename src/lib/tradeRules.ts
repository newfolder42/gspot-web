// How many times a user may take an offer right now. Pure, with no imports: the trade window
// uses it to say what is possible, and the trade itself to decide, over locked rows.

/** The most exchanges one confirmed trade may take. */
export const MAX_TRADE_QUANTITY = 100;

/** Why an offer cannot be taken, apart from where the user and the character are. */
export type OfferBlock =
  | 'unavailable'
  | 'sold_out'
  | 'limit_reached'
  | 'cannot_receive'
  | 'not_enough_items'
  | 'not_enough_currency';

export type CostState = {
  /** per exchange */
  quantity: number;
  /** free to spend: what is held, less what the user's waiting requests have set aside */
  held: number;
  tradable: boolean;
};

export type RewardState = {
  /** per exchange */
  quantity: number;
  /** a disabled catalog item cannot be given */
  active: boolean;
  stackable: boolean;
  /** held, plus what the user's waiting requests are going to bring */
  held: number;
  /** everything ever received, plus the same */
  lifetimeCount: number;
  lifetimeLimit: number | null;
};

export type CurrencyCostState = {
  /** per exchange */
  amount: number;
  /** free to spend: the balance, less what the user's waiting requests have set aside */
  held: number;
  /** a disabled currency cannot be taken */
  active: boolean;
};

export type CurrencyRewardState = {
  /** a disabled currency cannot be given */
  active: boolean;
};

export type OfferState = {
  costs: CostState[];
  currencyCosts: CurrencyCostState[];
  /** item rewards; an offer with another kind of reward may have none */
  rewards: RewardState[];
  currencyRewards: CurrencyRewardState[];
  /** experience paid per exchange; 0 for none */
  xpReward: number;
  hasRealReward: boolean;
  /** a real thing the user hands the approver */
  hasRealCost: boolean;
  /** exchanges the character still has to give; null means no end */
  stockRemaining: number | null;
  /** exchanges this user may still take; null means no cap */
  userRemaining: number | null;
};

export type OfferEvaluation = {
  /** the most exchanges possible at once; 0 when blocked */
  maxQuantity: number;
  block: OfferBlock | null;
};

/** An offer someone put together wrong, or that holds a retired or no longer tradable item. */
function isUnavailable(offer: OfferState): boolean {
  const { costs, currencyCosts, rewards, currencyRewards } = offer;
  const hasCost = costs.length > 0 || currencyCosts.length > 0 || offer.hasRealCost;
  const hasReward =
    rewards.length > 0 || currencyRewards.length > 0 || offer.xpReward > 0 || offer.hasRealReward;

  return (
    !hasCost ||
    !hasReward ||
    costs.some((c) => !c.tradable) ||
    currencyCosts.some((c) => !c.active) ||
    currencyRewards.some((c) => !c.active) ||
    rewards.some((r) => !r.active || (!r.stackable && r.quantity !== 1))
  );
}

/** How many exchanges' worth of one reward the user can still take in. */
function rewardRoom(reward: RewardState): number {
  // a unique item is held once or not at all
  const byHolding = reward.stackable ? Number.POSITIVE_INFINITY : reward.held > 0 ? 0 : 1;
  const byLifetime =
    reward.lifetimeLimit === null
      ? Number.POSITIVE_INFINITY
      : Math.floor(Math.max(0, reward.lifetimeLimit - reward.lifetimeCount) / reward.quantity);
  return Math.min(byHolding, byLifetime);
}

/**
 * The room each constraint leaves, most telling first: a user who can never receive the
 * reward is told that rather than to go and collect the price.
 */
function limits(offer: OfferState): [OfferBlock, number][] {
  return [
    ['sold_out', offer.stockRemaining ?? Number.POSITIVE_INFINITY],
    ['limit_reached', offer.userRemaining ?? Number.POSITIVE_INFINITY],
    ['cannot_receive', Math.min(...offer.rewards.map(rewardRoom))],
    ['not_enough_items', Math.min(...offer.costs.map((c) => Math.floor(c.held / c.quantity)))],
    ['not_enough_currency', Math.min(...offer.currencyCosts.map((c) => Math.floor(c.held / c.amount)))],
  ];
}

export function evaluateOffer(offer: OfferState): OfferEvaluation {
  if (isUnavailable(offer)) return { maxQuantity: 0, block: 'unavailable' };

  const rooms = limits(offer);
  const maxQuantity = Math.max(0, Math.min(MAX_TRADE_QUANTITY, ...rooms.map(([, room]) => room)));
  const empty = rooms.find(([, room]) => room <= 0);
  return { maxQuantity, block: empty ? empty[0] : null };
}

/** Why exactly `quantity` exchanges cannot be taken, or null when they can. */
export function refusalFor(offer: OfferState, quantity: number): OfferBlock | null {
  if (isUnavailable(offer)) return 'unavailable';
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_TRADE_QUANTITY) return 'unavailable';
  return limits(offer).find(([, room]) => room < quantity)?.[0] ?? null;
}
