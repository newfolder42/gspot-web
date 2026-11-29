/** Mirrors web src/types/trade.ts (and the offer reasons of src/lib/tradeRules.ts). */
import type { PostItemType } from '@/types/item';

export type OfferBlock = 'unavailable' | 'sold_out' | 'limit_reached' | 'cannot_receive' | 'not_enough_items';

export type TradeLimitPeriod = 'day' | 'week' | 'lifetime';

/** `auto`: items move on confirm. `manual`: an approver has to accept the request first. */
export type TradeMode = 'auto' | 'manual';

/** How long a request waits for an approver. */
export const TRADE_REQUEST_HOURS = 48;

/** The longest reason an approver may give for saying no. */
export const TRADE_REJECT_REASON_MAX = 300;

export type TradeItemAmount = {
  item: PostItemType;
  quantity: number;
};

export type TradeLineType = TradeItemAmount & {
  /** how many of this item the viewer is free to spend now */
  held: number;
  /** how many more are set aside by the viewer's waiting requests */
  reserved: number;
};

export type TradeOfferType = {
  id: number;
  title: string | null;
  mode: TradeMode;
  /** quantities are per single exchange */
  costs: TradeLineType[];
  rewards: TradeLineType[];
  /** something the app does not hand out itself, in words; per single exchange */
  realReward: string | null;
  /** exchanges the character still has to give; null means no end */
  stockRemaining: number | null;
  limit: { max: number; period: TradeLimitPeriod; remaining: number } | null;
  /** YYYY-MM-DD, the offer's last day */
  endsOn: string | null;
  /** the most exchanges the viewer can take at once, before range is considered */
  maxQuantity: number;
  block: OfferBlock | null;
};

export type TradeStatus = 'pending' | 'completed' | 'rejected' | 'cancelled' | 'expired';

/** One trade or request, as its user and its approvers see it. */
export type TradeRecordType = {
  id: number;
  status: TradeStatus;
  /** how many exchanges were taken; the lines below are per single one */
  quantity: number;
  createdAt: string;
  /** requests only */
  expiresAt: string | null;
  /** what the user shows the approver; only while waiting */
  code: string | null;
  rejectReason: string | null;
  characterName: string | null;
  zoneName: string | null;
  userAlias: string;
  costs: TradeItemAmount[];
  rewards: TradeItemAmount[];
  realReward: string | null;
};

export type TradeMemberStatus = 'active' | 'left' | 'banned' | 'pending';

/** What a character's trade window shows. */
export type TradeWindowType = {
  character: {
    id: number;
    name: string;
    avatarUrl: string | null;
    zoneId: number;
    zoneSlug: string;
    zoneName: string;
  };
  /** only an active member may trade; anyone who sees the character may look */
  membership: { status: TradeMemberStatus | null; joinPolicy: string };
  offers: TradeOfferType[];
  /** the viewer's own requests still waiting at this character */
  requests: TradeRecordType[];
};

/** The "my trades" screen: the viewer's own, and what waits for their approval. */
export type TradeListsType = {
  mine: TradeRecordType[];
  /** oldest first: first come, first served */
  approvals: TradeRecordType[];
  /** whether to offer the approvals tab at all */
  canApprove: boolean;
};

/** Everything that can stop a trade: the offer's own reasons and the user's situation. */
export type TradeRefusal =
  | OfferBlock
  | 'character_away'
  | 'out_of_range'
  | 'mocked_location'
  | 'no_location'
  | 'not_member'
  | 'device'
  | 'error';

/** Why an approver's decision did not go through. */
export type ReviewRefusal =
  | 'not_found'
  | 'forbidden'
  | 'not_pending'
  | 'expired'
  | 'not_member'
  | 'not_enough_items'
  | 'cannot_receive'
  | 'unavailable'
  | 'error';

export type ReviewDecision = 'approve' | 'reject';

export type TradePosition = {
  latitude: number;
  longitude: number;
  /** metres, as the device estimates it */
  accuracy?: number | null;
  /** Android reports a location fed in by another app */
  mocked?: boolean;
};

export type TradeRequest = {
  offerId: number;
  /** the place on the map the user is trading at */
  locationId: number;
  quantity: number;
  /** a UUID made once per confirmed trade, so a repeat trades once */
  requestKey: string;
  position: TradePosition;
};

export type TradeResult =
  /** `pending` is set when the offer is manual: the code to show, and until when it waits */
  | { success: true; pending: { tradeId: number; code: string; expiresAt: string } | null }
  | { success: false; reason: TradeRefusal };

export type ReviewResult = { success: true } | { success: false; reason: ReviewRefusal };

export const TRADE_REFUSAL_LABELS: Record<TradeRefusal, string> = {
  unavailable: 'ეს შეთავაზება ამჟამად მიუწვდომელია',
  sold_out: 'ამოიწურა',
  limit_reached: 'შენი ლიმიტი ამოწურულია',
  cannot_receive: 'ამ ნივთს ვეღარ მიიღებ',
  not_enough_items: 'საკმარისი ნივთები არ გაქვს',
  character_away: 'პერსონაჟი აქ აღარ არის',
  out_of_range: 'გასაცვლელად პერსონაჟს მიუახლოვდი',
  mocked_location: 'აღმოჩენილია ყალბი ლოკაცია. გამორთე ლოკაციის სიმულაცია',
  no_location: 'ლოკაცია ვერ დადგინდა',
  not_member: 'გასაცვლელად ჯერ საბზონაში გაწევრიანდი',
  device: 'გაცვლა შესაძლებელია მხოლოდ ტელეფონიდან',
  error: 'შეცდომა მოხდა. სცადე თავიდან.',
};

export const REVIEW_REFUSAL_LABELS: Record<ReviewRefusal, string> = {
  not_found: 'მოთხოვნა ვერ მოიძებნა',
  forbidden: 'ამ მოთხოვნაზე გადაწყვეტილების უფლება არ გაქვს',
  not_pending: 'მოთხოვნა უკვე დამუშავებულია',
  expired: 'მოთხოვნას ვადა გაუვიდა',
  not_member: 'მომხმარებელი აღარ არის საბზონის წევრი',
  not_enough_items: 'მომხმარებელს საკმარისი ნივთები აღარ აქვს',
  cannot_receive: 'მომხმარებელი ამ ნივთს ვეღარ მიიღებს',
  unavailable: 'ნივთი ამჟამად მიუწვდომელია',
  error: 'შეცდომა მოხდა. სცადე თავიდან.',
};

export const TRADE_STATUS_LABELS: Record<TradeStatus, string> = {
  pending: 'ელოდება დადასტურებას',
  completed: 'შესრულებული',
  rejected: 'უარყოფილი',
  cancelled: 'გაუქმებული',
  expired: 'ვადაგასული',
};

export const TRADE_LIMIT_PERIOD_LABELS: Record<TradeLimitPeriod, string> = {
  day: 'დღეში',
  week: 'კვირაში',
  lifetime: 'სულ',
};

export const TRADE_MANUAL_LABEL = 'საჭიროებს დადასტურებას';
export const TRADE_MANUAL_CONFIRM_TEXT = `ნივთები ${TRADE_REQUEST_HOURS} საათით დაიჯავშნება და მხოლოდ დადასტურების შემდეგ ჩამოგეჭრება.`;
export const TRADE_AUTO_CONFIRM_TEXT = 'ნამდვილად გაცვლი? ნივთები უკან აღარ დაბრუნდება.';
export const TRADE_SHOW_CODE_TEXT = 'აჩვენე ეს კოდი დამდასტურებელს';

/** What a viewer who is not an active member is told, as far as joining can help them. */
export function tradeMembershipMessage(status: TradeMemberStatus | null, joinPolicy: string): string {
  if (status === 'banned') return 'ამ საბზონაში მონაწილეობა შეზღუდულია';
  if (status === 'pending') return 'გაწევრიანება ჯერ არ დადასტურებულა';
  if (joinPolicy === 'invite_only') return 'ამ საბზონაში მონაწილეობა მხოლოდ მოწვევით შეიძლება';
  return TRADE_REFUSAL_LABELS.not_member;
}

export function formatTradeLimit(limit: NonNullable<TradeOfferType['limit']>): string {
  return `ლიმიტი: ${limit.max} ${TRADE_LIMIT_PERIOD_LABELS[limit.period]}, დარჩა ${limit.remaining}`;
}

/** The Tbilisi date and time a request stops waiting. */
export function formatTradeDeadline(iso: string): string {
  return new Date(iso).toLocaleString('ka-GE', {
    timeZone: 'Asia/Tbilisi',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
