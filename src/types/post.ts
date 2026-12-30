import type { VoteValue } from './vote';
import type { RewardCountType } from './reward';
import type { PostItemType } from './item';

/** The followed user's engagement that placed a post in the home feed; the "X commented" header. */
export type PostActivityType = {
  kind: 'guessed' | 'commented' | 'voted' | 'rewarded';
  actorId: number;
  actorAlias: string;
  at: string;
};

export type PostType = {
  id: number;
  title: string;
  userId: number;
  author: string;
  date: string;
  status: 'processing' | 'published' | 'failed' | 'deleted' | 'suspended';
  zoneId: number;
  zoneSlug: string;
  zoneProfilePhoto?: string | null;
  authorLevel?: number | null;
  commentCount?: number | null;
  voteScore?: number | null;
  /** The viewer's own vote on the post, so feed cards can vote in place. */
  userVote?: VoteValue | null;
  rewards?: RewardCountType[];
  /** The reward the viewer gave the post; rewards are one-shot, so this hides the give control. */
  userReward?: string | null;
  /** The viewer saved the post to ჩამახსოვრებულები. Absent from servers that predate it. */
  userBookmarked?: boolean;
  /**
   * Whether the viewer is an active member of the post's zone, which is what taking part in
   * it (guess, comment, vote, reward, play) takes. False for a signed-out viewer. Absent from
   * servers that predate the rule, so a client treats `undefined` as "unknown, show the
   * controls" and lets the server's NOT_A_MEMBER answer be the guard.
   */
  viewerCanInteract?: boolean;
  /** Detail only: the viewer's membership of the post's zone, null when they never joined. */
  viewerMembership?: 'active' | 'pending' | 'left' | 'banned' | null;
  /** Detail only: how the post's zone takes members, for the "join to take part" prompt. */
  zoneJoinPolicy?: 'open' | 'request' | 'invite_only';
  /**
   * Home feed only: where the post sorts, which is its creation time or later when it
   * drew engagement. The pagination cursor is built from this, not from `date`.
   */
  feedAt?: string;
  /** Home feed only: the followed user's engagement that bumped the post; null otherwise. */
  activity?: PostActivityType | null;
};

export type PostImageVariants = {
  thumb: string;
  feed: string;
};

/** How far off a try at a demo photo was (metres, rounded), or that the pin left the country. */
export type GuestGuessResult = { distance: number } | { outside: true };

/** A photo a newcomer can try to place. Nothing in it may hint at the answer. */
export type GuestDemoPost = {
  id: number;
  author: string;
  image: string;
  guessCount: number;
};

export type GpsPostType = PostType & {
  type: 'gps-photo';
  image: string;
  imageVariants?: PostImageVariants | null;
  dateTaken?: string | null;
  guessCount?: number | null;
  userHasGuessed?: boolean;
  tag?: { id: number; name: string; color: string } | null;
  /**
   * The items the author found by posting here, in the order they dropped. Home feed and
   * post detail only, and absent (not empty) when the post found nothing.
   */
  items?: PostItemType[];
}

export type QuestCompletionPhotoType = {
  url: string;
  objectiveTitle: string | null;
  variants: PostImageVariants | null;
};

export type QuestCompletionPostType = PostType & {
  type: 'quest-completion';
  photos: QuestCompletionPhotoType[];
  questId: number;
  questTitle: string | null;
  /**
   * The items this run of the quest granted, in drop order. Home feed and post detail
   * only, and absent (not empty) when it granted nothing.
   */
  items?: PostItemType[];
}

export type HideAndSeekPostType = PostType & {
  type: 'hide-and-seek';
  gameId: number;
  gameStatus: 'active' | 'ended';
  visibility: 'public' | 'private';
  endsAt: string;
  maxChecks: number;
  playerCount: number;
  foundCount: number;
  /** The viewer's own role in this game, when they have one. */
  viewerRole: 'host' | 'seeker' | null;
}

export type FeedPostType = GpsPostType | QuestCompletionPostType | HideAndSeekPostType;

export type PostSeoMetaType = {
  id: number;
  type: PostTypeType;
  title: string;
  author: string;
  date: string;
  images: string[];
  questTitle?: string | null;
  zoneName: string;
  tagName: string | null;
};

export type FeedFilter = 'all' | 'guessed' | 'not-guessed';
export type FeedType = 'public' | 'global' | 'account' | 'connection' | 'zone' | 'to-guess';
export type FeedView = 'timeline' | 'grid';
export type PostTypeType = 'gps-photo' | 'text' | 'quest-completion' | 'hide-and-seek';
