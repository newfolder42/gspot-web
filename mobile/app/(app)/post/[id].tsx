import { useCallback, useMemo, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardChatScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Feather } from '@expo/vector-icons';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import { LevelBadge } from '@/components/ui/LevelBadge';
import { TagBadge } from '@/components/ui/TagBadge';
import { ZoomableImage } from '@/components/ui/ZoomableImage';
import { postsApi } from '@/lib/posts';
import { useAuth } from '@/contexts/AuthContext';
import type { PostCommentType } from '@/types/post-comment';
import { getInitials } from '@/lib/getInitials';
import { NewGuess } from '@/components/NewGuess';
import { NewPhotoGuess } from '@/components/NewPhotoGuess';
import { GuessesMap } from '@/components/GuessesMap';
import { LocationReviewPanel } from '@/components/LocationReviewPanel';
import { CorrectLocationSheet } from '@/components/CorrectLocationSheet';
import { EditPostSheet } from '@/components/EditPostSheet';
import { ReportSheet } from '@/components/ReportSheet';
import { PostOptionsDialog, bookmarkOption, type PostOption } from '@/components/PostOptionsDialog';
import { VoteButtons } from '@/components/votes/VoteButtons';
import { RewardButton } from '@/components/rewards/RewardButton';
import { PostActionBar } from '@/components/PostActionBar';
import { PostPhoto } from '@/components/ui/PostPhoto';
import { PostItemsOverlay } from '@/components/inventory/PostItemsOverlay';
import { syncPostInCaches } from '@/lib/postCache';
import { useBookmarkToggle } from '@/lib/bookmarks';
import { savePhotoOption } from '@/lib/gallery';
import type { GuessResult } from '@/types/post-guess';
import { Colors, useTheme } from '@/constants/colors';
import { HideAndSeekPanel } from '@/components/hideandseek/HideAndSeekPanel';
import { ZoneJoinPrompt } from '@/components/zone/ZoneJoinPrompt';
import { formatDistance } from '@/types/hide-and-seek';
import { useLayout } from '@/lib/layout';

function formatTimeAgo(timestamp: string): string {
  const date = new Date(timestamp);
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(diffMs / 86_400_000);

  if (minutes < 1) return 'ახლახანს';
  if (minutes < 60) return `${minutes} წუთის წინ`;
  if (hours < 24) return `${hours} საათის წინ`;
  return `${days} დღის წინ`;
}

function countComments(items: PostCommentType[]): number {
  return items.reduce((acc, c) => acc + (c.type === 'comment' ? 1 : 0) + countComments(c.children), 0);
}

function addCommentToTree(
  items: PostCommentType[],
  newComment: PostCommentType,
  parentId: number | null
): PostCommentType[] {
  if (!parentId) {
    return [{ ...newComment, children: [] }, ...items];
  }

  return items.map((item) => {
    if (item.id === parentId) {
      return {
        ...item,
        children: [{ ...newComment, children: [] }, ...item.children],
      };
    }

    if (!item.children.length) return item;
    return {
      ...item,
      children: addCommentToTree(item.children, newComment, parentId),
    };
  });
}

function patchCommentInTree(
  items: PostCommentType[],
  commentId: number,
  patch: Partial<PostCommentType>
): PostCommentType[] {
  return items.map((item) => {
    if (item.id === commentId) return { ...item, ...patch };
    if (!item.children.length) return item;
    return { ...item, children: patchCommentInTree(item.children, commentId, patch) };
  });
}

function CommentItem({
  item,
  depth = 0,
  postId,
  isHideAndSeekHost = false,
  canInteract = true,
  highlightId = null,
  onReply,
}: {
  item: PostCommentType;
  depth?: number;
  postId: number;
  /** The viewer hosts this game — only they can give ცხელა/თბილა/ცივა on a check. */
  isHideAndSeekHost?: boolean;
  /** False for a viewer outside the zone: read-only, no reply, vote or reward. */
  canInteract?: boolean;
  /** The comment a link points at (?commentId=); its thread line is brand-coloured. */
  highlightId?: number | null;
  onReply: (comment: PostCommentType) => void;
}) {
  const router = useRouter();
  const theme = useTheme();
  const queryClient = useQueryClient();
  const [collapsed, setCollapsed] = useState(false);

  // Votes and rewards on a comment answer with the new summary; write it back into
  // the post-detail cache so reopening the post (inside staleTime, no refetch)
  // shows it instead of the state from before the tap.
  const patchComment = (patch: Partial<PostCommentType>) =>
    queryClient.setQueryData(['post-detail', postId], (old: any) =>
      old ? { ...old, comments: patchCommentInTree(old.comments, item.id, patch) } : old
    );
  const isTarget = highlightId === item.id;
  const initials = getInitials(item.author) || (item.author || '?').slice(0, 2).toUpperCase();

  const isGuess = item.type === 'gps-guess-comment' || item.type === 'gps-photo-guess-comment';
  const isPhotoGuess = item.type === 'gps-photo-guess-comment';
  const isCheck = item.type === 'hide-and-seek-check-comment';
  const isJoin = item.type === 'hide-and-seek-join-comment';
  // absent means the game is live and the viewer is neither the seeker nor the host
  const checkPhotoHidden = isCheck && !item.metadata?.imageUrl;

  const collapsedPreview = isJoin
    ? 'ჩაერთო ძებნაში'
    : isCheck
    ? (item.metadata?.found ? 'იპოვა!' : item.metadata?.distance != null ? formatDistance(item.metadata.distance) : 'შემოწმება')
    : isGuess
    ? [
        item.metadata?.score != null ? String(item.metadata.score) : null,
        item.metadata?.distance != null ? `${item.metadata.distance.toLocaleString('ka-GE')} მ` : null,
      ].filter(Boolean).join(' • ') || (isPhotoGuess ? 'ფოტო-გამოცნობა' : 'გამოცნობა')
    : (item.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'კომენტარი';

  // Mirrors web `pl-3 border-l-2`: nesting alone supplies the indent, so each
  // level adds just 12px + the 2px line instead of a growing marginLeft.
  // A top-level comment has no line; when it is the linked one it gets one in the
  // screen gutter (negative margin cancels the 14px) so the text does not shift.
  const line = { borderLeftWidth: 2, borderLeftColor: isTarget ? Colors.brand : theme.borderStrong, paddingLeft: 12 };
  const wrapper = depth > 0 ? line : isTarget ? { ...line, marginLeft: -14 } : {};

  const openAuthor = () =>
    router.push({ pathname: '/(app)/user/[alias]', params: { alias: item.author } });

  return (
    <View style={wrapper}>
    <View className="py-1.5">
      {/* Tapping the comment itself collapses it (Reddit-style); the author is a
          nested Pressable, so it wins the touch and opens the profile instead. */}
      <Pressable
        onPress={() => setCollapsed((v) => !v)}
        className="flex-row items-start gap-1.5"
        accessibilityRole="button"
        accessibilityLabel={collapsed ? 'კომენტარის გაშლა' : 'კომენტარის დაკეცვა'}
      >
        <View className="flex-1">
          {/* Author row */}
          <View className="flex-row items-center gap-1.5 mb-1 flex-wrap">
            <Pressable
              onPress={openAuthor}
              hitSlop={4}
              className="flex-row items-center gap-1.5"
              accessibilityRole="link"
              accessibilityLabel={`${item.author}-ის პროფილი`}
            >
              <View className="w-6 h-6 rounded-full bg-zinc-200 dark:bg-zinc-700 items-center justify-center flex-shrink-0">
                <Text className="text-[10px] font-bold text-zinc-600 dark:text-zinc-300">{initials}</Text>
              </View>
              <Text className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">&apos;{item.author}</Text>
              {item.authorLevel != null ? <LevelBadge level={item.authorLevel} /> : null}
            </Pressable>
            {isGuess ? (
              <Feather name={isPhotoGuess ? 'camera' : 'map-pin'} size={11} color="#14B8A6" />
            ) : null}
            {isCheck || isJoin ? (
              <Feather name="eye" size={11} color="#14B8A6" />
            ) : null}
            <Text className="text-xs text-zinc-500 dark:text-zinc-400">•</Text>
            <Text className="text-xs text-zinc-500 dark:text-zinc-400">{formatTimeAgo(item.createdAt)}</Text>
            {collapsed ? (
              <Text className="text-xs text-zinc-500 dark:text-zinc-400 flex-1" numberOfLines={1}>• {collapsedPreview}</Text>
            ) : null}
          </View>

          {/* Body */}
          {!collapsed ? (
            isJoin ? (
              <Text className="text-sm text-zinc-500 dark:text-zinc-400 mb-1">ჩაერთო ძებნაში</Text>
            ) : isCheck ? (
              <View className="mb-1">
                {item.metadata?.imageUrl ? (
                  <ZoomableImage
                    uri={item.metadata.imageVariants?.thumb ?? item.metadata.imageUrl}
                    fullUri={item.metadata.imageUrl}
                    title={`'${item.author} - შემოწმება`}
                    resizeMode="contain"
                    className="w-44 h-32 rounded-md overflow-hidden border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 mb-1.5"
                  />
                ) : checkPhotoHidden ? (
                  <View className="w-44 h-32 rounded-md mb-1.5 items-center justify-center flex-row gap-1.5" style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: theme.border }}>
                    <Feather name="lock" size={13} color={theme.iconFaint} />
                    <Text className="text-xs" style={{ color: theme.iconFaint }}>ფოტო თამაშის ბოლოს</Text>
                  </View>
                ) : null}
                <View className="flex-row items-center gap-3 bg-zinc-50 dark:bg-zinc-800/50 rounded px-2 py-1.5 self-start">
                  {item.metadata?.found ? (
                    <View className="flex-row items-center gap-1">
                      <Feather name="check-circle" size={14} color={Colors.brand} />
                      <Text className="text-sm font-semibold" style={{ color: Colors.brand }}>იპოვა</Text>
                    </View>
                  ) : item.metadata?.distance != null ? (
                    <View className="flex-row items-center gap-1">
                      <Text className="text-xs text-zinc-500 dark:text-zinc-400">მანძილი </Text>
                      <Text className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">{formatDistance(item.metadata.distance)}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            ) : isGuess ? (
              <View className="mb-1">
                {isPhotoGuess && item.metadata?.imageUrl ? (
                  // The items overlay is a sibling of the zoomable photo, so tapping it
                  // opens the loot window rather than the photo.
                  <View className="relative w-44 h-32 mb-1.5">
                    <ZoomableImage
                      uri={item.metadata.imageVariants?.thumb ?? item.metadata.imageUrl}
                      fullUri={item.metadata.imageUrl}
                      title={`'${item.author} - გამოცნობა ადგილზე`}
                      resizeMode="contain"
                      className="w-full h-full rounded-md overflow-hidden border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800"
                    />
                    {item.items && item.items.length > 0 ? <PostItemsOverlay items={item.items} /> : null}
                  </View>
                ) : null}
                <View className="flex-row items-center gap-3 bg-zinc-50 dark:bg-zinc-800/50 rounded px-2 py-1.5 self-start">
                  {item.metadata?.score != null ? (
                    <View className="flex-row items-center gap-1">
                      <Text className="text-xs text-zinc-500 dark:text-zinc-400">ქულა </Text>
                      <Text className="text-sm font-semibold text-teal-600 dark:text-teal-400">{item.metadata.score}</Text>
                    </View>
                  ) : null}
                  {item.metadata?.distance != null ? (
                    <View className="flex-row items-center gap-1">
                      <Text className="text-xs text-zinc-500 dark:text-zinc-400">მანძილი </Text>
                      <Text className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">{item.metadata.distance.toLocaleString('ka-GE')} მ</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            ) : (
              <Text className="text-sm text-zinc-800 dark:text-zinc-200 leading-5 mb-1">{item.body}</Text>
            )
          ) : null}
        </View>

        <Feather
          name={collapsed ? 'chevron-down' : 'chevron-up'}
          size={14}
          color={theme.icon}
          style={{ marginTop: 5 }}
        />
      </Pressable>

      {/* Actions – votes, reward (guesses only), reply. Mirrors web PostComment.
          Kept outside the collapse Pressable so a mis-tap never folds the thread. */}
      {!collapsed ? (
        <View className="flex-row items-center gap-3 mt-0.5">
          <VoteButtons
            postId={postId}
            commentId={item.id}
            score={item.voteScore ?? 0}
            userVote={item.userVote ?? null}
            size="sm"
            canInteract={canInteract}
            onChange={(next) => patchComment({ voteScore: next.score, userVote: next.userVote })}
          />
          {isGuess ? (
            <RewardButton
              postId={postId}
              commentId={item.id}
              target="comment"
              rewards={item.rewards ?? []}
              userReward={item.userReward ?? null}
              canGive={canInteract}
              size="sm"
              onChange={(next) => patchComment({ rewards: next.rewards, userReward: next.userReward })}
            />
          ) : null}
          {isCheck ? (
            <RewardButton
              postId={postId}
              commentId={item.id}
              target="hide-and-seek-check"
              rewards={item.rewards ?? []}
              userReward={item.userReward ?? null}
              canGive={isHideAndSeekHost && canInteract}
              size="sm"
              onChange={(next) => patchComment({ rewards: next.rewards, userReward: next.userReward })}
            />
          ) : null}
          {canInteract ? (
            <Pressable onPress={() => onReply(item)} hitSlop={6}>
              <Text className="text-xs text-zinc-500 dark:text-zinc-400">↩ პასუხი</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Children */}
      {!collapsed && item.children.length > 0 ? (
        <View className="mt-1.5">
          {item.children.map((child) => (
            <CommentItem key={child.id} item={child} depth={depth + 1} postId={postId} isHideAndSeekHost={isHideAndSeekHost} canInteract={canInteract} highlightId={highlightId} onReply={onReply} />
          ))}
        </View>
      ) : null}
    </View>
    </View>
  );
}

export default function PostPageScreen() {
  const theme = useTheme();
  const { id, commentId } = useLocalSearchParams<{ id: string; commentId?: string }>();
  const postId = Number(id);
  const highlightId = commentId && /^\d+$/.test(commentId) ? Number(commentId) : null;
  const queryClient = useQueryClient();
  const router = useRouter();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const { isTwoPane, isLandscape, availableWidth, photoMaxHeight, gutter } = useLayout();
  const [commentBody, setCommentBody] = useState('');
  const [replyTo, setReplyTo] = useState<PostCommentType | null>(null);
  const [showGuess, setShowGuess] = useState(false);
  const [showPhotoGuess, setShowPhotoGuess] = useState(false);
  const [showGuessMap, setShowGuessMap] = useState(false);
  const [showCorrection, setShowCorrection] = useState(false);
  const [showDispute, setShowDispute] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const inputRef = useRef<TextInput>(null);
  const bookmark = useBookmarkToggle();

  const handleReply = (comment: PostCommentType) => {
    setReplyTo(comment);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const handleGuessSubmitted = (_result: GuessResult) => {
    // Optimistic bump, here and on the feed card behind this screen, so the counter
    // reacts instantly, then refetch so the freshly created guess comment shows up
    // in the thread too.
    syncPostInCaches(queryClient, postId, (p) => ({ guessCount: (p.guessCount ?? 0) + 1, userHasGuessed: true }));
    queryClient.setQueryData(queryKey, (old: any) => (old ? { ...old, alreadyGuessed: true } : old));
    queryClient.invalidateQueries({ queryKey });
  };

  const handlePhotoGuessSubmitted = () => {
    // A photo guess is a guess row too, so it counts the same way.
    syncPostInCaches(queryClient, postId, (p) => ({ guessCount: (p.guessCount ?? 0) + 1, userHasGuessed: true }));
    queryClient.invalidateQueries({ queryKey });
  };

  const queryKey = useMemo(() => ['post-detail', postId] as const, [postId]);

  const handleLocationCorrected = () => {
    // The post is back in the feeds, with every guess re-scored against the new spot.
    queryClient.invalidateQueries({ queryKey: ['post-detail', postId] });
    queryClient.invalidateQueries({ queryKey: ['post-guess-map', postId] });
    for (const key of ['global-feed', 'to-guess-feed', 'zone-feed', 'account-posts']) {
      queryClient.invalidateQueries({ queryKey: [key] });
    }
  };

  const handleAlreadyGuessed = () => {
    // Guessed elsewhere since this page loaded: no new guess to count, but the
    // page and the feed card behind it should stop offering the guess button.
    syncPostInCaches(queryClient, postId, { userHasGuessed: true });
    queryClient.setQueryData(queryKey, (old: any) => (old ? { ...old, alreadyGuessed: true } : old));
    queryClient.invalidateQueries({ queryKey });
  };

  const query = useQuery({
    queryKey,
    queryFn: () => postsApi.getPostDetail(postId),
    enabled: Number.isFinite(postId) && postId > 0,
  });

  const refreshGame = useCallback(() => {
    // the post detail carries the game, so refetching it is enough
    queryClient.invalidateQueries({ queryKey });
    // the floating button and the games list read the same participation rows
    queryClient.invalidateQueries({ queryKey: ['hide-and-seek', 'active'] });
    queryClient.invalidateQueries({ queryKey: ['hide-and-seek', 'list'] });
  }, [queryClient, queryKey]);

  // Pull-to-refresh: driven manually so the spinner stays up for the whole
  // refetch rather than clearing the moment cached data is served.
  const [refreshing, setRefreshing] = useState(false);
  const { refetch } = query;
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      // The detail carries post + comments + their vote/reward counts; the "who
      // gave what" lists and the reward quota are their own queries, so mark them
      // stale too or a chip tapped right after the refresh opens the old list.
      await Promise.all([
        refetch(),
        queryClient.invalidateQueries({ queryKey: ['reward-users', postId] }),
        queryClient.invalidateQueries({ queryKey: ['reward-status'] }),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [refetch, queryClient, postId]);

  const addCommentMutation = useMutation({
    mutationFn: async () => postsApi.addComment(postId, commentBody.trim(), replyTo?.id ?? null),
    onSuccess: (newComment) => {
      setCommentBody('');
      setReplyTo(null);
      syncPostInCaches(queryClient, postId, (p) => ({ commentCount: (p.commentCount ?? 0) + 1 }));
      queryClient.setQueryData(queryKey, (old: any) => {
        if (!old) return old;
        const prev = old.comments as PostCommentType[];
        return {
          ...old,
          comments: addCommentToTree(prev, newComment, replyTo?.id ?? null),
        };
      });
    },
  });

  const deletePostMutation = useMutation({
    mutationFn: () => postsApi.deletePost(postId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['global-feed'] });
      // Drop the deleted post from any profile grid still mounted behind this screen.
      queryClient.invalidateQueries({ queryKey: ['account-posts'] });
      router.back();
    },
    onError: () => Alert.alert('შეცდომა', 'პოსტის წაშლა ვერ მოხერხდა'),
  });

  const handleDeletePress = () => {
    Alert.alert(
      'პოსტის წაშლა',
      'დარწმუნებული ხარ, რომ გსურს ამ პოსტის წაშლა?',
      [
        { text: 'გაუქმება', style: 'cancel' },
        { text: 'წაშლა', style: 'destructive', onPress: () => deletePostMutation.mutate() },
      ]
    );
  };

  if (!Number.isFinite(postId) || postId <= 0) {
    return (
      <View className="flex-1 items-center justify-center bg-zinc-50 dark:bg-zinc-950 px-8">
        <Text className="text-sm text-zinc-500 dark:text-zinc-400">პოსტის ID არასწორია</Text>
      </View>
    );
  }

  if (query.isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-zinc-50 dark:bg-zinc-950">
        <ActivityIndicator size="large" color="#14B8A6" />
      </View>
    );
  }

  if (query.isError || !query.data) {
    return (
      <View className="flex-1 items-center justify-center px-8 bg-zinc-50 dark:bg-zinc-950">
        <Text className="text-zinc-500 dark:text-zinc-400 text-sm text-center mb-4">ჩატვირთვა ვერ მოხერხდა</Text>
        <Pressable onPress={() => query.refetch()} className="px-4 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800">
          <Text className="text-brand text-sm font-semibold">ხელახლა ცდა</Text>
        </Pressable>
      </View>
    );
  }

  const { post, comments, alreadyGuessed, votes, rewards } = query.data;
  const commentsCount = countComments(comments);
  const isOwner = user?.id != null && Number(post.userId) === Number(user.id);
  // A public zone can be read without joining, but only its members take part in it: a
  // viewer outside it gets a join prompt where the controls would be. `undefined` (an older
  // server) shows the controls and leaves the server's NOT_A_MEMBER answer as the guard.
  const canInteract = post.viewerCanInteract !== false;
  // a suspended post (staff and the author can still open it) takes no new guesses
  const canGuess = canInteract && post.type === 'gps-photo' && post.status === 'published' && !alreadyGuessed && !isOwner;
  const locationReview = post.type === 'gps-photo' ? post.locationReview ?? null : null;
  // the guess map shows the true location: the author's, and staff's while a post is disputed
  const canSeeGuessMap = isOwner || !!locationReview?.canReview;
  const isQuest = post.type === 'quest-completion';
  const game = post.type === 'hide-and-seek' ? post.game ?? null : null;
  const gamePlayers = post.type === 'hide-and-seek' ? post.players ?? [] : [];
  const isHideAndSeekHost = !!game && Number(user?.id) === game.hostId;
  const questPhotos = post.photos ?? [];
  const questTitle = post.questTitle ? `შეასრულა მისია "${post.questTitle}"` : 'შეასრულა მისია';

  // Upright a lone quest photo is a full-width square. Sideways that square is taller
  // than the window, so it shrinks to what fits and sits in the middle of its pane.
  const paneWidth = isTwoPane ? availableWidth / 2 : availableWidth;
  const lonePhotoSide = isLandscape && questPhotos.length === 1 ? Math.min(photoMaxHeight, paneWidth) : null;

  // The ⋯ menu. Everyone can save the post (ჩამახსოვრება); the owner also edits or deletes, and
  // everyone else reports, and a guesser whose guess scored under 100 may also contest the
  // location ("გასაჩივრება" — the server decides that and rides it along on the detail).
  const saveOption = bookmarkOption(!!post.userBookmarked, () =>
    bookmark.mutate({ postId, save: !post.userBookmarked })
  );
  const savePhoto = savePhotoOption(post, isOwner);
  const postOptions: PostOption[] = isOwner
    ? [
        saveOption,
        ...(savePhoto ? [savePhoto] : []),
        { key: 'edit', label: 'რედაქტირება', icon: 'edit-2', onPress: () => setShowEdit(true) },
        { key: 'delete', label: 'პოსტის წაშლა', icon: 'trash-2', tone: 'danger', onPress: handleDeletePress },
      ]
    : [
        saveOption,
        ...(savePhoto ? [savePhoto] : []),
        ...(locationReview?.canReport
          ? [{ key: 'dispute', label: 'გასაჩივრება', icon: 'flag' as const, tone: 'amber' as const, onPress: () => setShowDispute(true) }]
          : []),
        { key: 'report', label: 'რეპორტი', icon: 'alert-octagon', tone: 'danger', onPress: () => setShowReport(true) },
      ];

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={handleRefresh}
      colors={['#14B8A6']}
      tintColor="#14B8A6"
    />
  );

  // The post itself: who, what, the photo and everything you can do with it.
  const postBlocks = (
    <>
      {/* ── Header – mirrors web PostDetailClient flex items-start p-2 ── */}
      <View className="p-2">
        <View className="flex-row items-start">
          <View className="flex-1 flex-row items-center gap-1.5 flex-wrap">
            {/* Zone avatar + slug – tappable */}
            <Pressable
              className="flex-row items-center gap-1.5"
              onPress={() => router.push({ pathname: '/(app)/zone/[slug]', params: { slug: post.zoneSlug ?? '' } })}
            >
              <ProfileAvatar name={post.zoneSlug ?? ''} photoUrl={post.zoneProfilePhoto} size={24} shape="md" />
              <Text className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">{post.zoneSlug}</Text>
            </Pressable>
            <Text className="text-xs text-zinc-500 dark:text-zinc-400">•</Text>
            {/* Author + level – tappable */}
            <Pressable
              className="flex-row items-center gap-1"
              onPress={() => router.push({ pathname: '/(app)/user/[alias]', params: { alias: post.author } })}
            >
              <Text className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">&apos;{post.author}</Text>
              {post.authorLevel != null ? <LevelBadge level={post.authorLevel} /> : null}
            </Pressable>
            <Text className="text-xs text-zinc-500 dark:text-zinc-400">•</Text>
            <Text className="text-xs text-zinc-500 dark:text-zinc-400">{formatTimeAgo(post.date)}</Text>
            {post.status === 'failed' ? (
              <View className="w-3 h-3 rounded-full bg-rose-600" />
            ) : null}
          </View>
          {/* Saved mark – the post is in ჩამახსოვრებულები */}
          {post.userBookmarked ? (
            <Feather name="bookmark" size={14} color={Colors.brand} style={{ marginLeft: 8, marginTop: 5 }} />
          ) : null}
          {/* Three-dots options menu – save, plus edit/delete for the owner or report otherwise */}
          {isOwner ? (
            <Pressable
              onPress={() => setShowOptions(true)}
              disabled={deletePostMutation.isPending}
              hitSlop={10}
              className="ml-2 p-1"
            >
              <Feather name="more-horizontal" size={18} color={theme.icon} />
            </Pressable>
          ) : user ? (
            <Pressable onPress={() => setShowOptions(true)} hitSlop={10} className="ml-2 p-1">
              <Feather name="more-horizontal" size={18} color={theme.icon} />
            </Pressable>
          ) : null}
        </View>

        {isQuest ? (
          /* Quest title – teal link → zone quest detail */
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/(app)/zone/[slug]/quests/[questId]',
                params: { slug: post.zoneSlug ?? '', questId: String(post.questId ?? '') },
              })
            }
          >
            <Text className="mt-1.5 text-sm font-semibold text-teal-600 dark:text-teal-400">
              {questTitle}
            </Text>
          </Pressable>
        ) : (
          <>
            {/* Tag – solid colour, white text */}
            {post.tag ? <TagBadge name={post.tag.name} color={post.tag.color} /> : null}
            {/* Title */}
            {post.title ? (
              <Text className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">{post.title}</Text>
            ) : null}
          </>
        )}
      </View>

      {/* ── Media block ── */}
      {isQuest ? (
        questPhotos.length > 0 ? (
          <View>
            <View className="flex-row flex-wrap" style={lonePhotoSide ? { justifyContent: 'center' } : undefined}>
              {questPhotos.map((photo, idx) => (
                <View
                  key={idx}
                  style={
                    lonePhotoSide
                      ? { width: lonePhotoSide, height: lonePhotoSide, padding: 1 }
                      : { width: questPhotos.length === 1 ? '100%' : '50%', aspectRatio: 1, padding: 1 }
                  }
                >
                  <ZoomableImage
                    uri={photo.variants?.feed ?? photo.url}
                    fullUri={photo.url}
                    title={photo.objectiveTitle}
                    className="flex-1 relative bg-zinc-100 dark:bg-zinc-900"
                    resizeMode="cover"
                  >
                    {photo.objectiveTitle ? (
                      <View pointerEvents="none" className="absolute bottom-0 inset-x-0 px-2 pt-4 pb-1.5" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }}>
                        <Text className="text-xs font-medium text-white" numberOfLines={1}>{photo.objectiveTitle}</Text>
                      </View>
                    ) : null}
                  </ZoomableImage>
                  {idx === 0 && post.items && post.items.length > 0 ? (
                    <PostItemsOverlay items={post.items} raised={!!photo.objectiveTitle} />
                  ) : null}
                </View>
              ))}
            </View>
          </View>
        ) : null
      ) : post.image ? (
        // The feed rendition is what the list already painted and cached (no thumb
        // placeholder, it would only stage a cold thumb under a cached image), and at
        // h-80 it out-resolves the slot anyway; the master is only worth its several
        // MB once the photo is pinch-zoomed.
        <PostPhoto
          uri={post.imageVariants?.feed ?? post.image}
          fullUri={post.image}
          title={post.title}
          dateTaken={post.dateTaken}
          items={post.items}
        />
      ) : null}

      {/* ── Post action bar – votes, reward, stats. Mirrors web PostComments header. ── */}
      <PostActionBar
        postId={post.id}
        voteScore={votes.score}
        userVote={votes.userVote}
        rewards={rewards.rewards}
        userReward={rewards.userReward}
        guessCount={post.type === 'gps-photo' ? (post.guessCount ?? 0) : null}
        // the detail carries `alreadyGuessed`; the feed cards' `userHasGuessed` is not on it
        userHasGuessed={alreadyGuessed || (post.userHasGuessed ?? false)}
        commentCount={commentsCount}
        canInteract={canInteract}
        className="px-4 pt-3"
      />

      {/* ── Guess actions – mirrors web: "რუკაზე" + "ადგილზე" for guessers who have not
           guessed yet (afterwards the lit pin in the bar above says so), "რუკაზე ნახვა"
           for the author once guesses exist. ── */}
      {canGuess ? (
        <View className="flex-row gap-2 px-4 pt-3">
          <Pressable
            onPress={() => setShowGuess(true)}
            className="flex-1 h-11 rounded-xl bg-teal-600 flex-row items-center justify-center gap-2 active:opacity-80"
          >
            <Feather name="map-pin" size={16} color="#fff" />
            <Text className="text-sm font-semibold text-white">რუკაზე</Text>
          </Pressable>
          <Pressable
            onPress={() => setShowPhotoGuess(true)}
            className="flex-1 h-11 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex-row items-center justify-center gap-2 active:opacity-80"
          >
            <Feather name="camera" size={16} color={theme.icon} />
            <Text className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">ადგილზე</Text>
          </Pressable>
        </View>
      ) : null}

      {isOwner && !isQuest && (post.guessCount ?? 0) > 0 ? (
        <View className="px-4 pt-3">
          <Pressable
            onPress={() => setShowGuessMap(true)}
            className="h-11 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex-row items-center justify-center gap-2 active:opacity-80"
          >
            <Feather name="map" size={16} color={theme.icon} />
            <Text className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">რუკაზე ნახვა</Text>
          </Pressable>
        </View>
      ) : null}

      {/* ── Contested location: review for zone staff, correction for the author of a
           suspended post. A guesser contests from the post's ⋯ menu. ── */}
      {locationReview ? (
        <LocationReviewPanel
          postId={post.id}
          review={locationReview}
          hasGuesses={canSeeGuessMap && (post.guessCount ?? 0) > 0}
          onOpenGuessMap={() => setShowGuessMap(true)}
          onOpenCorrection={() => setShowCorrection(true)}
          disputeOpen={showDispute}
          onDisputeClose={() => setShowDispute(false)}
        />
      ) : null}

      {game ? (
        <View className="pt-3">
          <HideAndSeekPanel
            game={game}
            players={gamePlayers}
            currentUserId={user?.id != null ? Number(user.id) : null}
            onChanged={refreshGame}
            canInteract={canInteract}
          />
        </View>
      ) : null}
    </>
  );

  // The thread under it.
  const commentsBlock = (
    <>
      {/* ── Comments ── */}
      <View className="px-4 pt-4">
        <Text className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 mb-2">კომენტარები</Text>
        {comments.length === 0 ? (
          <Text className="text-sm text-zinc-500 dark:text-zinc-400">ჯერ კომენტარი არ არის</Text>
        ) : (
          comments.map((comment) => (
            <CommentItem key={comment.id} item={comment} postId={postId} isHideAndSeekHost={isHideAndSeekHost} canInteract={canInteract} highlightId={highlightId} onReply={handleReply} />
          ))
        )}
      </View>
    </>
  );

  // The comment box, sticking to the top of the keyboard when it is up — or, for a viewer
  // who is not a member of the zone, the way in: joining is what lets them comment.
  const composer = !canInteract ? (
    <View
      className="bg-white dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 px-3 pt-3"
      style={{ paddingBottom: insets.bottom + 12 }}
    >
      <ZoneJoinPrompt
        slug={post.zoneSlug ?? ''}
        status={post.viewerMembership ?? null}
        joinPolicy={post.zoneJoinPolicy ?? 'open'}
        onJoined={() => {
          // the server decides what a freshly joined viewer may do — ask it again
          query.refetch();
        }}
      />
    </View>
  ) : (
    <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
      <View className="bg-white dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800" style={{ paddingBottom: insets.bottom }}>
      {replyTo ? (
        <View className="px-3 pt-2 flex-row items-center justify-between">
          <Text className="text-xs text-teal-700 dark:text-teal-300 flex-1 mr-2" numberOfLines={1}>
            ↩ პასუხობ &apos;{replyTo.author}-ს
          </Text>
          <Pressable onPress={() => setReplyTo(null)} hitSlop={8}>
            <Feather name="x" size={14} color="#14B8A6" />
          </Pressable>
        </View>
      ) : null}
      <View className="flex-row items-end gap-2 px-3 py-2">
        <TextInput
          disableFullscreenUI
          ref={inputRef}
          value={commentBody}
          onChangeText={setCommentBody}
          placeholder={replyTo ? 'დაწერე პასუხი...' : 'დაწერე კომენტარი...'}
          placeholderTextColor={theme.textMuted}
          multiline
          maxLength={2000}
          className="text-zinc-900 dark:text-zinc-50"
          style={{
            flex: 1,
            maxHeight: 96,
            backgroundColor: 'transparent',
            fontSize: 14,
            lineHeight: 20,
            paddingVertical: 8,
          }}
        />
        <Pressable
          onPress={() => addCommentMutation.mutate()}
          disabled={!commentBody.trim() || addCommentMutation.isPending}
          className="mb-1 w-9 h-9 rounded-full bg-teal-600 items-center justify-center"
          style={{ opacity: !commentBody.trim() || addCommentMutation.isPending ? 0.4 : 1 }}
        >
          {addCommentMutation.isPending
            ? <ActivityIndicator size="small" color="#fff" />
            : <Feather name="send" size={16} color="#fff" />}
        </Pressable>
      </View>
      </View>
    </KeyboardStickyView>
  );

  return (
    <View style={{ flex: 1 }}>
      {isTwoPane ? (
        // Sideways: the post on the left, its thread on the right. The comment box
        // rides above the keyboard inside the thread's pane, so typing a reply
        // never pushes the photo away.
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <ScrollView
            style={{ flex: 1, backgroundColor: theme.bg }}
            contentContainerStyle={{ paddingBottom: 16 }}
            refreshControl={refreshControl}
          >
            {postBlocks}
          </ScrollView>
          <View style={{ flex: 1, backgroundColor: theme.bg, borderLeftWidth: 1, borderLeftColor: theme.border }}>
            <KeyboardChatScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingBottom: 16 }}
              keyboardShouldPersistTaps="handled"
              offset={insets.bottom}
              refreshControl={refreshControl}
            >
              {commentsBlock}
            </KeyboardChatScrollView>
            {composer}
          </View>
        </View>
      ) : (
        <>
          <KeyboardChatScrollView
            style={{ flex: 1, backgroundColor: theme.bg }}
            contentContainerStyle={{ paddingBottom: 16, paddingHorizontal: gutter }}
            keyboardShouldPersistTaps="handled"
            offset={insets.bottom}
            refreshControl={refreshControl}
          >
            {postBlocks}
            {commentsBlock}
          </KeyboardChatScrollView>
          {composer}
        </>
      )}
      {showGuess ? (
        <NewGuess
          post={post}
          onClose={() => setShowGuess(false)}
          onSubmitted={handleGuessSubmitted}
          onAlreadyGuessed={handleAlreadyGuessed}
        />
      ) : null}
      {showPhotoGuess ? (
        <NewPhotoGuess
          postId={post.id}
          onClose={() => setShowPhotoGuess(false)}
          onSubmitted={handlePhotoGuessSubmitted}
        />
      ) : null}
      {showGuessMap ? (
        <GuessesMap postId={post.id} onClose={() => setShowGuessMap(false)} />
      ) : null}
      {showCorrection ? (
        <CorrectLocationSheet
          post={post}
          onClose={() => setShowCorrection(false)}
          onCorrected={handleLocationCorrected}
          rules={locationReview?.rules}
        />
      ) : null}
      {showEdit ? (
        <EditPostSheet
          postId={post.id}
          zoneSlug={post.zoneSlug ?? ''}
          currentTitle={post.title ?? ''}
          currentTagId={post.tag?.id ?? null}
          showTags={!isQuest}
          onClose={() => setShowEdit(false)}
          onSaved={() => queryClient.invalidateQueries({ queryKey })}
        />
      ) : null}
      {showOptions ? (
        <PostOptionsDialog options={postOptions} onClose={() => setShowOptions(false)} />
      ) : null}
      {showReport ? (
        <ReportSheet targetType="post" targetId={post.id} onClose={() => setShowReport(false)} />
      ) : null}
    </View>
  );
}
