// Georgian display strings and the fixed value lists behind them. Copied from the main app
// (src/types/item.ts, src/types/report.ts) rather than imported — the admin is standalone.

export const ITEM_QUALITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
export type ItemQuality = (typeof ITEM_QUALITIES)[number];

export const ITEM_QUALITY_COLORS: Record<ItemQuality, string> = {
  common: '#9d9d9d',
  uncommon: '#2ea043',
  rare: '#0070dd',
  epic: '#a335ee',
  legendary: '#ff8000',
};

export const ITEM_QUALITY_LABELS: Record<ItemQuality, string> = {
  common: 'ჩვეულებრივი',
  uncommon: 'უჩვეულო',
  rare: 'იშვიათი',
  epic: 'ეპიკური',
  legendary: 'ლეგენდარული',
};

export function itemQualityColor(quality: string): string {
  return ITEM_QUALITY_COLORS[quality as ItemQuality] ?? ITEM_QUALITY_COLORS.common;
}

export function itemQualityLabel(quality: string): string {
  return ITEM_QUALITY_LABELS[quality as ItemQuality] ?? quality;
}

/** `items.status` and `item_locations.status` */
export const ACTIVE_STATUSES = ['active', 'disabled'] as const;
export type ActiveStatus = (typeof ACTIVE_STATUSES)[number];

export const ACTIVE_STATUS_LABELS: Record<ActiveStatus, string> = {
  active: 'აქტიური',
  disabled: 'გამორთული',
};

export const SHAPE_TYPES = ['polygon', 'circle'] as const;
export type ShapeType = (typeof SHAPE_TYPES)[number];

export const SHAPE_LABELS: Record<ShapeType, string> = {
  polygon: 'მრავალკუთხედი',
  circle: 'წრე',
};

export const GRANT_MODES = ['mandatory', 'probability'] as const;
export type GrantMode = (typeof GRANT_MODES)[number];

/** `trade_offers.limit_period`: over what one user's limit is counted */
export const LIMIT_PERIODS = ['day', 'week', 'lifetime'] as const;
export type LimitPeriod = (typeof LIMIT_PERIODS)[number];

export const LIMIT_PERIOD_LABELS: Record<LimitPeriod, string> = {
  day: 'დღეში',
  week: 'კვირაში',
  lifetime: 'სულ',
};

/** `trade_offers.mode`: whether the items move on confirm or after an approver accepts */
export const TRADE_MODES = ['auto', 'manual'] as const;
export type TradeMode = (typeof TRADE_MODES)[number];

export const TRADE_MODE_LABELS: Record<TradeMode, string> = {
  auto: 'ავტომატური',
  manual: 'დასადასტურებელი',
};

export const TRADE_STATUSES = ['pending', 'completed', 'rejected', 'cancelled', 'expired'] as const;
export type TradeStatus = (typeof TRADE_STATUSES)[number];

export const TRADE_STATUS_LABELS: Record<TradeStatus, string> = {
  pending: 'ელოდება დადასტურებას',
  completed: 'შესრულებული',
  rejected: 'უარყოფილი',
  cancelled: 'გაუქმებული',
  expired: 'ვადაგასული',
};

/** How many price lines, and how many reward lines, the offer form has room for. */
export const OFFER_LINE_SLOTS = 3;

/** How many currency lines each side of the offer form has room for. */
export const OFFER_CURRENCY_SLOTS = 2;

/** ISO weekday order: index 0 is 1, Monday. */
export const WEEKDAY_LABELS = ['ორშ', 'სამ', 'ოთხ', 'ხუთ', 'პარ', 'შაბ', 'კვი'] as const;

export type ActivityKind = 'post' | 'guess' | 'comment' | 'vote' | 'reward';