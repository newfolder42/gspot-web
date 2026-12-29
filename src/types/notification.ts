import { LOCATION_DISPUTE_REASON_LABELS, type LocationDisputeReason } from './post-location';
import type { ItemQuality } from './item';
import type { RewardTargetKind } from './reward';

export type NotificationType = {
  id: string;
  type: 'gps-guess' | 'gps-photo-guess' | 'connection-created-gps-post' | 'connection-created-quest-post' | 'gps-post-failed' | 'user-started-following' | 'user-achievement-achieved' | 'post-comment-created' | 'post-vote-created' | 'comment-vote-created' | 'post-reward-created' | 'comment-reward-created' | 'feed-event-reaction' | 'zone-leaderboard-placed' | 'zone-member-invitation' | 'zone-quest-created' | 'zone-quest-completed' | 'zone-quest-objective-rejected' | 'zone-quest-objective-accepted' | 'zone-quest-objective-submitted' | 'connection-completed-zone-quest' | 'hide-and-seek-created' | 'hide-and-seek-joined' | 'hide-and-seek-checked' | 'hide-and-seek-found' | 'hide-and-seek-ended' | 'item-found'
    | 'trade-requested'
    | 'trade-approved'
    | 'trade-rejected'
    | 'trade-expired'
    | 'post-location-disputed'
    | 'post-location-flagged'
    | 'post-location-correction-needed'
    | 'post-suspended'
    | 'post-location-corrected'
    | 'post-discarded';
  user: {
    userId: number;
    alias: string;
  };
  details: NotificationGpsGuessDetailsType | NotificationConnectionPublishedGpsPostDetailsType
  | NotificationConnectionCreatedQuestPostDetailsType
  | NotificationGpsPostPublishFailedDetailsType | NotificationUserStartedFollowingDetailsType
  | NotificationUserAchievementAchievedDetailsType | NotificationPostCommentCreatedDetailsType
  | NotificationPostVoteCreatedDetailsType | NotificationPostRewardCreatedDetailsType
  | NotificationFeedEventReactionDetailsType
  | NotificationZoneLeaderboardPlacedDetailsType
  | NotificationZoneMemberInvitationDetailsType
  | NotificationZoneQuestCreatedDetailsType | NotificationZoneQuestCompletedDetailsType | NotificationZoneQuestObjectiveRejectedDetailsType
  | NotificationZoneQuestObjectiveAcceptedDetailsType | NotificationZoneQuestObjectiveSubmittedDetailsType
  | NotificationConnectionCompletedZoneQuestDetailsType
  | NotificationHideAndSeekDetailsType
  | NotificationItemFoundDetailsType
    | NotificationTradeDetailsType
  | NotificationPostLocationDetailsType;
  timestamp: string | null;
  seen: boolean;
}

export type NotificationGpsGuessDetailsType = NotificationGroupedByUsers & {
  postId: number,
  userId: number,
  userAlias: string,
  score: number,
}

export type NotificationConnectionPublishedGpsPostDetailsType = {
  postId: number,
  authorId: number,
  authorAlias: string,
  postType: string,
  title: string,
}

export type NotificationConnectionCreatedQuestPostDetailsType = {
  postId: number,
  authorId: number,
  authorAlias: string,
  postType: string,
  title: string,
}

export type NotificationGpsPostPublishFailedDetailsType = {
  postId: number,
  userId: number,
  userAlias: string,
  postType: string,
  title: string,
  reason: string,
}

export type NotificationUserStartedFollowingDetailsType = {
  id: number,
  followerId: number,
  followerAlias: string,
}

export type NotificationUserAchievementAchievedDetailsType = {
  userId: number,
  achievementKey: string,
  achievementName: string,
  achievementType: 'one_time' | 'progressive',
  milestoneKey?: string,
  milestoneName?: string,
  achievedAt: string | null,
  currentValue?: number,
}

export type NotificationPostCommentCreatedDetailsType = {
  postId: number,
  commentId: number,
  parent?: {
    id: number,
    commenterId: number,
    commenterAlias: string,
  } | null,
  commenterId: number,
  commenterAlias: string,
  commentType: 'comment' | 'gps-guess-comment'| 'gps-photo-guess-comment',
}

export type NotificationPostVoteCreatedDetailsType = NotificationGroupedByUsers & {
  postId: number,
  commentId?: number | null,
  targetType?: RewardTargetKind,
  value: 1 | -1,
  voterId: number,
  voterAlias: string,
}

export type NotificationPostRewardCreatedDetailsType = {
  postId: number,
  commentId?: number | null,
  // what the reward was attached to; absent on rows written before this existed
  targetType?: RewardTargetKind,
  rewardKey: string,
  // denormalized at grant time so this reads correctly even if the reward is later renamed/disabled
  rewardName: string,
  giverId: number,
  giverAlias: string,
}

export type NotificationZoneLeaderboardPlacedDetailsType = {
  zoneId: number,
  zoneSlug: string,
  zoneName: string,
  period: 'weekly' | 'monthly',
  periodKey: string,
  rank: number,
  rating: number,
}

export type NotificationFeedEventReactionDetailsType = NotificationGroupedByUsers & {
  eventId: number,
  eventType: string,
  reaction: 'upvote',
  reactorId: number,
  reactorAlias: string,
}

export type NotificationZoneMemberInvitationDetailsType = {
  zoneSlug: number;
  userAlias: number;
};

export type NotificationZoneQuestCreatedDetailsType = {
  questId: number,
  questTitle: string,
  zoneId: number,
  zoneSlug: string,
  character: {
    id: number,
    name: string,
    slug: string,
    avatarUrl: string | null,
  } | null,
  requiredLevel: number | null,
  createdBy: number,
  createdByAlias: string,
}

export type NotificationZoneQuestCompletedDetailsType = {
  zoneSlug: string,
  questId: number,
  questTitle: string,
}

export type NotificationZoneQuestObjectiveRejectedDetailsType = {
  zoneSlug: string,
  questId: number,
  objectiveId: number,
  objectiveTitle?: string | null,
  rejectionReason?: string | null,
}

export type NotificationZoneQuestObjectiveAcceptedDetailsType = {
  zoneSlug: string,
  questId: number,
  objectiveId: number,
  objectiveTitle?: string | null,
}

export type NotificationZoneQuestObjectiveSubmittedDetailsType = NotificationGroupedByUsers & {
  zoneSlug: string,
  questId: number,
  questTitle: string,
  objectiveId: number,
  objectiveTitle?: string | null,
  submitterAlias: string,
}

export type NotificationConnectionCompletedZoneQuestDetailsType = NotificationGroupedByUsers & {
  userId: number,
  userAlias: string,
  zoneId: number,
  zoneSlug: string,
  questId: number,
  questTitle: string,
  postId?: number,
}

export type NotificationHideAndSeekDetailsType = NotificationGroupedByUsers & {
  gameId: number,
  postId: number,
  title: string,
  hostId: number,
  hostAlias: string,
  // the recipient's own side of the game, so one event can word itself two ways
  role: 'host' | 'seeker',
  userId?: number,
  userAlias?: string,
  distanceMeters?: number,
  reason?: 'expired' | 'host_ended' | 'first_found',
}

export type NotificationPostLocationDetailsType = {
  postId: number,
  postTitle?: string,
  zoneSlug: string,
  // who disputed it (post-location-disputed), suspended / discarded it, or corrected it
  reporterAlias?: string,
  actorAlias?: string,
  authorAlias?: string,
  disputeCount?: number,
  // why it was contested (a LocationDisputeReason key) and the guesser's own words
  reason?: string | null,
  // post-location-disputed / -flagged: the guesser's words; -correction-needed: the admin's
  note?: string | null,
}

export type NotificationItemFoundDetailsType = {
  postId: number,
  itemAlias: string,
  // denormalized at grant time, so the line still reads right if the item is renamed
  itemName: string,
  itemQuality: ItemQuality,
  itemIconUrl: string | null,
  // how many the user holds after the grant — above 1 only for a stackable item
  itemCount?: number,
  locationName?: string,
}

export type NotificationTradeDetailsType = {
  tradeId: number,
  // denormalized, so the line still reads right if the character is renamed or removed
  characterName: string,
  zoneSlug: string,
  // trade-requested: who is asking
  userAlias?: string,
  // trade-rejected: the approver's words, if any
  reason?: string,
}

// Normalize `details` to a plain object regardless of input shape.
// - If a JSON string, attempts to parse.
// - If already an object, returns as-is.
// - Otherwise or on failure, returns an empty object.
export function normalizeDetails(value: unknown): NotificationType['details'] {
  if (value === null || value === undefined) return {} as NotificationType['details'];
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return {} as NotificationType['details'];
    try {
      return JSON.parse(text) as NotificationType['details'];
    } catch {
      return {} as NotificationType['details'];
    }
  }
  if (typeof value === "object") {
    return (value ?? {}) as NotificationType['details'];
  }
  return {} as NotificationType['details'];
}

// Opt-in shape for a notification that collapses many PEOPLE doing the same thing to the
// same object into one row (votes, guesses, reactions, ...). Types grouped by something
// else must not reuse it. `users` lists the people newest first (capped), `userCount` is
// how many there were in all. The flat fields (voterAlias, userAlias, ...) keep describing
// the newest person, which is all a version of the app from before grouping reads.
export type NotificationGroupUser = { userId: number; alias: string };

export type NotificationGroupedByUsers = {
  users?: NotificationGroupUser[];
  userCount?: number;
};

function hasSeveralUsers(d: NotificationGroupedByUsers): boolean {
  return (d.userCount ?? 1) > 1;
}

// "A-მა და B-მა", "A-მა, B-მა და კიდევ 3-მა"; without ergative the -მა is dropped.
function groupActors(d: NotificationGroupedByUsers, latestAlias: string, ergative = true): string {
  const ma = ergative ? '-მა' : '';
  const count = d.userCount ?? 1;
  const first = d.users?.[0]?.alias ?? latestAlias;
  const second = d.users?.[1]?.alias;
  if (count === 2 && second) return `${first}${ma} და ${second}${ma}`;
  if (count > 2 && second) return `${first}${ma}, ${second}${ma} და კიდევ ${count - 2}${ma}`;
  return `${first}${ma} და კიდევ ${count - 1}${ma}`;
}

function locationReasonSuffix(d: { reason?: string | null }): string {
  const label = d.reason ? LOCATION_DISPUTE_REASON_LABELS[d.reason as LocationDisputeReason] : undefined;
  return label ? ` (${label})` : '';
}

function locationNoteSuffix(d: { note?: string | null }): string {
  const note = d.note?.trim();
  return note ? ` — ${note}` : '';
}

function postTitleSuffix(d: { postTitle?: string }): string {
  const title = d.postTitle?.trim();
  return title ? `: ${title}` : '';
}

export function getNotificationContentMessage(type: NotificationType['type'], details: NotificationType['details']): string {
  switch (type) {
    case 'gps-guess': {
      const d = details as NotificationGpsGuessDetailsType;
      if (hasSeveralUsers(d)) return `${groupActors(d, d.userAlias)} შენს პოსტზე სცადეს გამოცნობა`;
      return `${d.userAlias}-მა შენს პოსტზე სცადა გამოცნობა (${d.score} ქულა)`;
    }
    case 'gps-photo-guess': {
      const d = details as NotificationGpsGuessDetailsType;
      if (hasSeveralUsers(d)) return `${groupActors(d, d.userAlias)} შენს პოსტზე სცადეს გამოცნობა ადგილზე ფოტოს გადაღებით`;
      return `${d.userAlias}-მა შენს პოსტზე სცადა გამოცნობა ადგილზე ფოტოს გადაღებით (${d.score} ქულა)`;
    }
    case 'connection-created-gps-post': {
      const d = details as NotificationConnectionPublishedGpsPostDetailsType;
      const title = d.title?.trim();
      return title
        ? `${d.authorAlias}-მა გამოაქვეყნა: ${title}`
        : `${d.authorAlias}-მა გამოაქვეყნა ახალი პოსტი`;
    }
    case 'connection-created-quest-post': {
      const d = details as NotificationConnectionCreatedQuestPostDetailsType;
      return `${d.authorAlias}-მა შეასრულა მისია: "${d.title}"`;
    }
    case 'gps-post-failed': {
      const d = details as NotificationGpsPostPublishFailedDetailsType;
      const title = d.title?.trim();
      return title
        ? `შენს პოსტი "${title}" ვერ განთავსდა (${d.reason}`
        : `შენს პოსტი ვერ განთავსდა (${d.reason}`;
    }
    case 'user-started-following': {
      const d = details as NotificationUserStartedFollowingDetailsType;
      return `ახალი ფოლოვერი ${d.followerAlias}`;
    }
    case 'user-achievement-achieved': {
      const d = details as NotificationUserAchievementAchievedDetailsType;
      if (d.achievementType === 'progressive')
        return `ახალი მიღწევა: ${d.milestoneName ?? d.achievementName}`;
      if (d.achievementType === 'one_time')
        return `ახალი მიღწევა: ${d.achievementName}`;
      return 'ახალი მიღწევა';
    }
    case 'post-comment-created': {
      const d = details as NotificationPostCommentCreatedDetailsType;
      return d.parent
        ? `${d.commenterAlias}-მა დაგიტოვა კომენტარი`
        : `${d.commenterAlias}-მა დატოვა კომენტარი პოსტზე`;
    }
    case 'post-vote-created': {
      const d = details as NotificationPostVoteCreatedDetailsType;
      if (hasSeveralUsers(d)) return `${groupActors(d, d.voterAlias)} მოიწონეს შენი პოსტი`;
      return d.value === 1
        ? `${d.voterAlias}-მა მოიწონა შენი პოსტი`
        : `${d.voterAlias}-მა არ მოიწონა შენი პოსტი`;
    }
    case 'comment-vote-created': {
      const d = details as NotificationPostVoteCreatedDetailsType;
      if (hasSeveralUsers(d)) return `${groupActors(d, d.voterAlias)} მოიწონეს შენი ${d.targetType === 'guess-comment' ? 'გამოცნობა' : 'კომენტარი'}`;
      const what = d.targetType === 'guess-comment' ? 'გამოცნობა' : 'კომენტარი';
      return d.value === 1
        ? `${d.voterAlias}-მა მოიწონა შენი ${what}`
        : `${d.voterAlias}-მა არ მოიწონა შენი ${what}`;
    }
    case 'post-reward-created': {
      const d = details as NotificationPostRewardCreatedDetailsType;
      return `${d.giverAlias}-მა დააჯილდოვა შენი პოსტი: ${d.rewardName}`;
    }
    case 'comment-reward-created': {
      const d = details as NotificationPostRewardCreatedDetailsType;
      if (d.targetType === 'hide-and-seek-check') return `${d.giverAlias}: ${d.rewardName}`;
      if (d.targetType === 'comment') return `${d.giverAlias}-მა დააჯილდოვა შენი კომენტარი: ${d.rewardName}`;
      return `${d.giverAlias}-მა დააჯილდოვა შენი გამოცნობა: ${d.rewardName}`;
    }
    case 'feed-event-reaction': {
      const d = details as NotificationFeedEventReactionDetailsType;
      if (hasSeveralUsers(d)) return `${groupActors(d, d.reactorAlias)} მოიწონეს შენი ამბავი`;
      return `${d.reactorAlias}-მა მოიწონა შენი ამბავი`;
    }
    case 'zone-leaderboard-placed': {
      const d = details as NotificationZoneLeaderboardPlacedDetailsType;
      const place = ['პირველი', 'მეორე', 'მესამე'][d.rank - 1];
      const board = d.period === 'monthly' ? 'თვის' : 'კვირის';
      return `დაიკავე ${place} ადგილი ${board} ლიდერბორდზე: ${d.zoneName}`;
    }
    case 'zone-member-invitation': {
      const d = details as NotificationZoneMemberInvitationDetailsType;
      return `${d.userAlias}-მა მოგიწვია საბზონაში: ${d.zoneSlug}`;
    }
    case 'zone-quest-created': {
      const d = details as NotificationZoneQuestCreatedDetailsType;
      return d.character
        ? `${d.character.name}ს შენთვის ახალი მისია აქვს: ${d.questTitle}`
        : `ახალი მისია: ${d.questTitle}`;
    }
    case 'zone-quest-completed': {
      const d = details as NotificationZoneQuestCompletedDetailsType;
      return `მისია შესრულებულია: ${d.questTitle}`;
    }
    case 'zone-quest-objective-rejected': {
      const d = details as NotificationZoneQuestObjectiveRejectedDetailsType;
      return `ამოცანა "${d.objectiveTitle ?? ''}" დაიწუნა, სცადე თავიდან`;
    }
    case 'zone-quest-objective-accepted': {
      const d = details as NotificationZoneQuestObjectiveAcceptedDetailsType;
      return `ამოცანა "${d.objectiveTitle ?? ''}" დადასტურდა`;
    }
    case 'zone-quest-objective-submitted': {
      const d = details as NotificationZoneQuestObjectiveSubmittedDetailsType;
      if (hasSeveralUsers(d)) return `${groupActors(d, d.submitterAlias)} გამოაგზავნეს ამოცანები შესაფასებლად: ${d.questTitle}`;
      return `${d.submitterAlias}-მა გამოაგზავნა "${d.objectiveTitle ?? ''}" შესაფასებლად`;
    }
    case 'connection-completed-zone-quest': {
      const d = details as NotificationConnectionCompletedZoneQuestDetailsType;
      if (hasSeveralUsers(d)) return `${groupActors(d, d.userAlias)} შეასრულეს მისია: "${d.questTitle}"`;
      return `${d.userAlias}-მა შეასრულა მისია: "${d.questTitle}"`;
    }
    case 'hide-and-seek-created': {
      const d = details as NotificationHideAndSeekDetailsType;
      return `${d.hostAlias}-მა დაიწყო დამალობანა: ${d.title}`;
    }
    case 'hide-and-seek-joined': {
      const d = details as NotificationHideAndSeekDetailsType;
      if (hasSeveralUsers(d)) return `${groupActors(d, d.userAlias ?? '', false)} შენს დამალობანაში ჩაერთნენ`;
      return `${d.userAlias} შენს დამალობანაში ჩაერთო`;
    }
    case 'hide-and-seek-checked': {
      const d = details as NotificationHideAndSeekDetailsType;
      return `${d.userAlias} მოგიახლოვდა ${d.distanceMeters} მეტრზე`;
    }
    case 'hide-and-seek-found': {
      const d = details as NotificationHideAndSeekDetailsType;
      return d.role === 'host'
        ? `${d.userAlias}-მა გიპოვა!`
        : `იპოვე ${d.hostAlias}!`;
    }
    case 'hide-and-seek-ended': {
      const d = details as NotificationHideAndSeekDetailsType;
      return `დამალობანა დასრულდა: ${d.title}`;
    }
    case 'item-found': {
      const d = details as NotificationItemFoundDetailsType;
      return `შენს ინვენტარში მატებაა - ${d.itemName}`;
    }
    case 'trade-requested': {
      const d = details as NotificationTradeDetailsType;
      return `${d.userAlias}-მა მოითხოვა გაცვლა: ${d.characterName}`;
    }
    case 'trade-approved':
      return `შენი გაცვლა დადასტურდა: ${(details as NotificationTradeDetailsType).characterName}`;
    case 'trade-rejected': {
      const d = details as NotificationTradeDetailsType;
      return `შენი გაცვლა უარყოფილია: ${d.characterName}${d.reason ? `. ${d.reason}` : ''}`;
    }
    case 'trade-expired':
      return `გაცვლის მოთხოვნას ვადა გაუვიდა: ${(details as NotificationTradeDetailsType).characterName}`;
    case 'post-location-disputed': {
      const d = details as NotificationPostLocationDetailsType;
      return `${d.reporterAlias}-მა გაასაჩივრა პოსტის ლოკაცია${locationReasonSuffix(d)}${postTitleSuffix(d)}`;
    }
    case 'post-location-flagged': {
      const d = details as NotificationPostLocationDetailsType;
      return `შენი პოსტის ლოკაცია გასაჩივრდა${locationReasonSuffix(d)}${postTitleSuffix(d)}`;
    }
    case 'post-location-correction-needed': {
      const d = details as NotificationPostLocationDetailsType;
      return `შენი პოსტი შეჩერდა, გაასწორე ლოკაცია${postTitleSuffix(d)}${locationNoteSuffix(d)}`;
    }
    case 'post-suspended': {
      const d = details as NotificationPostLocationDetailsType;
      return `${d.actorAlias}-მა შეაჩერა პოსტი ლოკაციის გამო${postTitleSuffix(d)}`;
    }
    case 'post-location-corrected': {
      const d = details as NotificationPostLocationDetailsType;
      return `${d.authorAlias}-მა გაასწორა პოსტის ლოკაცია, პოსტი აღდგა${postTitleSuffix(d)}`;
    }
    case 'post-discarded': {
      const d = details as NotificationPostLocationDetailsType;
      return `შენი პოსტი სამუდამოდ შეჩერებულია${postTitleSuffix(d)}`;
    }
    default:
      return "ახალი შეტყობინება";
  }
}

export function getNotificationRoute(notification: NotificationType): string | null {
  switch (notification.type) {
    case 'gps-guess': {
      const d = notification.details as NotificationGpsGuessDetailsType;
      return `/post/${d.postId}`;
    }
    case 'gps-photo-guess': {
      const d = notification.details as NotificationGpsGuessDetailsType;
      return `/post/${d.postId}`;
    }
    case 'connection-created-gps-post': {
      const d = notification.details as NotificationConnectionPublishedGpsPostDetailsType;
      return `/post/${d.postId}`;
    }
    case 'connection-created-quest-post': {
      const d = notification.details as NotificationConnectionCreatedQuestPostDetailsType;
      return `/post/${d.postId}`;
    }
    case 'gps-post-failed': {
      const d = notification.details as NotificationGpsPostPublishFailedDetailsType;
      return `/post/${d.postId}`;
    }
    case 'user-started-following': {
      const d = notification.details as NotificationUserStartedFollowingDetailsType;
      return `/account/${d.followerAlias}`;
    }
    case 'user-achievement-achieved': {
      return `/account/${notification.user.alias}/achievements`;
    }
    case 'post-comment-created': {
      const d = notification.details as NotificationPostCommentCreatedDetailsType;
      return `/post/${d.postId}?commentId=${d.commentId}`;
    }
    case 'post-vote-created': {
      const d = notification.details as NotificationPostVoteCreatedDetailsType;
      return `/post/${d.postId}`;
    }
    case 'comment-vote-created': {
      const d = notification.details as NotificationPostVoteCreatedDetailsType;
      return d.commentId ? `/post/${d.postId}?commentId=${d.commentId}` : `/post/${d.postId}`;
    }
    case 'post-reward-created': {
      const d = notification.details as NotificationPostRewardCreatedDetailsType;
      return `/post/${d.postId}`;
    }
    case 'comment-reward-created': {
      const d = notification.details as NotificationPostRewardCreatedDetailsType;
      return d.commentId ? `/post/${d.postId}?commentId=${d.commentId}` : `/post/${d.postId}`;
    }
    case 'feed-event-reaction': {
      // opens the "ამბები" strip on the home feed with the user's own stories
      return `/?story=own`;
    }
    case 'zone-leaderboard-placed': {
      const d = notification.details as NotificationZoneLeaderboardPlacedDetailsType;
      return `/zone/${d.zoneSlug}/leaderboard?period=${d.periodKey}`;
    }
    case 'zone-member-invitation': {
      const d = notification.details as NotificationZoneMemberInvitationDetailsType;
      return `/zone/${d.zoneSlug}`;
    }
    case 'zone-quest-created': {
      const d = notification.details as NotificationZoneQuestCreatedDetailsType;
      return `/zone/${d.zoneSlug}/quests/${d.questId}`;
    }
    case 'zone-quest-completed': {
      const d = notification.details as NotificationZoneQuestCompletedDetailsType;
      return `/zone/${d.zoneSlug}/quests/${d.questId}`;
    }
    case 'zone-quest-objective-rejected': {
      const d = notification.details as NotificationZoneQuestObjectiveRejectedDetailsType;
      return `/zone/${d.zoneSlug}/quests/${d.questId}`;
    }
    case 'zone-quest-objective-accepted': {
      const d = notification.details as NotificationZoneQuestObjectiveAcceptedDetailsType;
      return `/zone/${d.zoneSlug}/quests/${d.questId}`;
    }
    case 'zone-quest-objective-submitted': {
      const d = notification.details as NotificationZoneQuestObjectiveSubmittedDetailsType;
      return `/zone/${d.zoneSlug}/quests/${d.questId}/moderation`;
    }
    case 'connection-completed-zone-quest': {
      const d = notification.details as NotificationConnectionCompletedZoneQuestDetailsType;
      return d.postId ? `/post/${d.postId}` : `/zone/${d.zoneSlug}/quests/${d.questId}`;
    }
    case 'hide-and-seek-created':
    case 'hide-and-seek-joined':
    case 'hide-and-seek-checked':
    case 'hide-and-seek-found':
    case 'hide-and-seek-ended': {
      const d = notification.details as NotificationHideAndSeekDetailsType;
      return `/post/${d.postId}`;
    }
    case 'item-found': {
      return '/inventory';
    }
    case 'trade-requested':
      return '/trades?tab=approvals';
    case 'trade-approved':
    case 'trade-rejected':
    case 'trade-expired':
      return '/trades';
    case 'post-location-disputed':
    case 'post-location-flagged':
    case 'post-location-correction-needed':
    case 'post-suspended':
    case 'post-location-corrected':
    case 'post-discarded': {
      const d = notification.details as NotificationPostLocationDetailsType;
      return `/post/${d.postId}`;
    }
    default:
      return null;
  }
}