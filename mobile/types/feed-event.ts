/** Mirrors web src/types/feed-event.ts */

export type FeedEventType = 'quest_completed' | 'achievement_unlocked' | 'quest_created' | 'zone_leaderboard';

export type FeedEventPhoto = {
  url: string;
  thumb: string | null;
  feed: string | null;
  objectiveTitle: string | null;
};

export type QuestCompletedDetails = {
  questId: number;
  questTitle: string;
  zoneId: number;
  zoneSlug: string;
  userAlias?: string;
  characterAvatar: string | null;
  postId: number | null;
  photos: FeedEventPhoto[];
};

export type AchievementUnlockedDetails = {
  achievementKey: string;
  achievementName: string;
  achievementType: 'one_time' | 'progressive';
  milestoneKey: string | null;
  milestoneName: string | null;
  imageUrl: string | null;
  achievedAt: string | null;
};

export type QuestCreatedDetails = {
  questId: number;
  questTitle: string;
  zoneId: number;
  zoneSlug: string;
  zoneName: string;
  characterName: string | null;
  /** Absent on events written before the slug was snapshotted. */
  characterSlug?: string | null;
  characterAvatar: string | null;
  createdByAlias?: string;
};

export type ZoneLeaderboardRow = {
  rank: number;
  userId: number;
  alias: string;
  level: number | null;
  photoUrl: string | null;
  rating: number;
};

/** A zone's standings for a week or month that just ended. */
export type ZoneLeaderboardDetails = {
  zoneId: number;
  zoneSlug: string;
  zoneName: string;
  period: 'weekly' | 'monthly';
  periodKey: string;
  players: number;
  totalRating: number;
  top: ZoneLeaderboardRow[];
};

export type FeedEventDetails = QuestCompletedDetails | AchievementUnlockedDetails | QuestCreatedDetails | ZoneLeaderboardDetails;

/** A single happening (one user's quest completion / achievement unlock). */
export type FeedEvent = {
  id: number;
  type: FeedEventType;
  groupKey: string;
  refId: number | null;
  createdAt: string;
  actorAlias: string;
  actorLevel: number | null;
  seen: boolean;
  /** Whether the current viewer has already reacted (upvoted) to this event. */
  reacted: boolean;
  details: FeedEventDetails;
};

/** One preview bubble in the strip — a quest or achievement across users. */
export type FeedEventBubble = {
  groupKey: string;
  type: FeedEventType;
  title: string;
  previewImage: string | null;
  total: number;
  hasUnseen: boolean;
  latestAt: string;
};

/** Own event, augmented with how many followers have viewed / reacted to it. */
export type OwnFeedEvent = FeedEvent & { seenCount: number; reactionCount: number };

export type FeedEventViewer = {
  alias: string;
  level: number | null;
  seenAt: string;
  reacted: boolean;
};

export function feedEventTitle(details: FeedEventDetails, type: FeedEventType): string {
  if (type === 'quest_completed') {
    return (details as QuestCompletedDetails).questTitle;
  }
  if (type === 'quest_created') {
    return (details as QuestCreatedDetails).questTitle;
  }
  if (type === 'zone_leaderboard') {
    return `ტოპ 3 · ${(details as ZoneLeaderboardDetails).zoneName}`;
  }
  const a = details as AchievementUnlockedDetails;
  return a.milestoneName || a.achievementName;
}

export function feedEventPreviewImage(details: FeedEventDetails, type: FeedEventType): string | null {
  if (type === 'quest_completed') {
    const d = details as QuestCompletedDetails;
    return d.characterAvatar ?? d.photos?.[0]?.thumb ?? d.photos?.[0]?.url ?? null;
  }
  if (type === 'quest_created') {
    return (details as QuestCreatedDetails).characterAvatar ?? null;
  }
  if (type === 'zone_leaderboard') {
    return (details as ZoneLeaderboardDetails).top[0]?.photoUrl ?? null;
  }
  return (details as AchievementUnlockedDetails).imageUrl ?? null;
}
