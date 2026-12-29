import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRouter } from 'expo-router';
import { notificationsApi } from '@/lib/notifications';
import { openNotificationRoute } from '@/lib/notificationRouting';
import {
  getNotificationContentMessage,
  getNotificationRoute,
  type NotificationPostVoteCreatedDetailsType,
  type NotificationType,
} from '@/types/notification';
import { BackpackIcon } from '@/components/inventory/BackpackIcon';
import { Colors, useTheme } from '@/constants/colors';
import { useLayout } from '@/lib/layout';

const PAGE_SIZE = 20;
const NOTIFICATIONS_QUERY_KEY = ['notifications'] as const;

function formatTimeAgo(timestamp: string | null): string {
  if (!timestamp) return 'ახლახანს';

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

function iconNameByType(type: NotificationType['type']): keyof typeof Feather.glyphMap {
  switch (type) {
    case 'gps-guess':
      return 'map-pin';
    case 'gps-photo-guess':
      return 'camera';
    case 'connection-created-gps-post':
      return 'image';
    case 'connection-created-quest-post':
      return 'star';
    case 'gps-post-failed':
      return 'alert-triangle';
    case 'user-started-following':
      return 'users';
    case 'user-achievement-achieved':
    case 'zone-leaderboard-placed':
      return 'award';
    case 'post-comment-created':
      return 'message-circle';
    case 'post-reward-created':
    case 'comment-reward-created':
      return 'gift';
    case 'zone-member-invitation':
      return 'compass';
    case 'zone-quest-created':
      return 'flag';
    case 'zone-quest-objective-submitted':
      return 'camera';
    case 'zone-quest-objective-accepted':
      return 'check-circle';
    case 'zone-quest-objective-rejected':
      return 'x-circle';
    case 'zone-quest-completed':
      return 'star';
    case 'connection-completed-zone-quest':
      return 'flag';
    case 'hide-and-seek-created':
    case 'hide-and-seek-joined':
    case 'hide-and-seek-checked':
    case 'hide-and-seek-found':
    case 'hide-and-seek-ended':
      return 'eye';
    case 'post-location-disputed':
    case 'post-location-flagged':
    case 'post-location-correction-needed':
    case 'post-suspended':
    case 'post-discarded':
      return 'alert-triangle';
    case 'post-location-corrected':
      return 'check-circle';
    default:
      return 'bell';
  }
}

/**
 * Mirrors web NotificationIcon — vote notifications pick their arrow from
 * `details.value`, everything else maps by type alone.
 */
function NotificationIcon({ notification }: { notification: NotificationType }) {
  const { type, details } = notification;
  const theme = useTheme();

  if (type === 'item-found') {
    return <BackpackIcon size={16} color={theme.icon} />;
  }

  if (type === 'trade-requested' || type === 'trade-approved' || type === 'trade-rejected' || type === 'trade-expired') {
    return <MaterialCommunityIcons name="swap-horizontal" size={16} color={theme.icon} />;
  }

  if (type === 'feed-event-reaction') {
    return <MaterialCommunityIcons name="arrow-up-bold" size={16} color={theme.icon} />;
  }

  if (type === 'post-vote-created' || type === 'comment-vote-created') {
    const isDownvote = (details as NotificationPostVoteCreatedDetailsType | undefined)?.value === -1;
    return (
      <MaterialCommunityIcons
        name={isDownvote ? 'arrow-down-bold' : 'arrow-up-bold'}
        size={16}
        color={theme.icon}
      />
    );
  }

  return <Feather name={iconNameByType(type)} size={16} color={theme.icon} />;
}

function NotificationRow({
  item,
  onToggleSeen,
  onPress,
}: {
  item: NotificationType;
  onToggleSeen: (item: NotificationType) => void;
  onPress: (item: NotificationType) => void;
}) {
  const theme = useTheme();

  return (
    <Pressable
      onPress={() => onPress(item)}
      className="relative pl-6 pr-12 py-2 border-b border-zinc-100 dark:border-zinc-800 active:bg-zinc-100 dark:active:bg-zinc-700"
    >
      {/* Unseen dot – matches web: left-2 top-4 h-1 w-1 bg-teal-600 */}
      {!item.seen ? (
        <View className="absolute left-2 top-4 w-1 h-1 rounded-full bg-teal-600" />
      ) : null}

      <View className="flex-row gap-3">
        <View className="pt-0.5">
          <NotificationIcon notification={item} />
        </View>

        <View className="flex-1">
          <Text className="text-sm text-zinc-600 dark:text-zinc-400 leading-5">{getNotificationContentMessage(item.type, item.details)}</Text>
          <Text className="mt-1 text-xs text-zinc-500">{formatTimeAgo(item.timestamp)}</Text>
        </View>
      </View>

      {/* Web puts this behind a ⋯ menu; on mobile a one-item menu is two taps for
          nothing, so the same action is a single icon in the same corner. */}
      <Pressable
        onPress={() => onToggleSeen(item)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={item.seen ? 'მონიშნე წაუკითხავად' : 'მონიშნე წაკითხულად'}
        className="absolute right-1.5 top-1.5 w-9 h-9 items-center justify-center rounded-full active:bg-zinc-200 dark:active:bg-zinc-800"
      >
        <MaterialCommunityIcons
          name={item.seen ? 'email-outline' : 'email-open-outline'}
          size={18}
          color={item.seen ? theme.icon : Colors.brand}
        />
      </Pressable>
    </Pressable>
  );
}

export default function NotificationsScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const theme = useTheme();
  const { gutter } = useLayout();
  const queryClient = useQueryClient();
  const [markingAll, setMarkingAll] = useState(false);

  const query = useInfiniteQuery({
    queryKey: NOTIFICATIONS_QUERY_KEY,
    queryFn: ({ pageParam }) => notificationsApi.load(PAGE_SIZE, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) => {
      if (lastPage.length < PAGE_SIZE) return undefined;
      return pages.flat().length;
    },
    refetchInterval: 20_000,
    staleTime: 10_000,
  });

  const allNotifications = useMemo(() => query.data?.pages.flat() ?? [], [query.data]);
  const unseenCount = allNotifications.reduce((acc, n) => acc + (n.seen ? 0 : 1), 0);

  const setSeenMutation = useMutation({
    mutationFn: ({ id, seen }: { id: string; seen: boolean }) => notificationsApi.setSeen(id, seen),
    onSuccess: (_res, vars) => {
      queryClient.setQueryData(NOTIFICATIONS_QUERY_KEY, (old: any) => {
        if (!old?.pages) return old;
        return {
          ...old,
          pages: old.pages.map((page: NotificationType[]) =>
            page.map((item) => (item.id === vars.id ? { ...item, seen: vars.seen } : item))
          ),
        };
      });
      queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
    },
    onError: (err) => {
      Alert.alert('შეცდომა', (err as Error).message);
    },
  });

  const markAllAsRead = useCallback(async () => {
    if (unseenCount === 0) return;
    try {
      setMarkingAll(true);
      const res = await notificationsApi.markAllAsRead();
      if (!res.ok) throw new Error('ვერ მოხერხდა მონიშვნა');

      queryClient.setQueryData(NOTIFICATIONS_QUERY_KEY, (old: any) => {
        if (!old?.pages) return old;
        return {
          ...old,
          pages: old.pages.map((page: NotificationType[]) => page.map((item) => ({ ...item, seen: true }))),
        };
      });
      queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
    } catch (err) {
      Alert.alert('შეცდომა', (err as Error).message);
    } finally {
      setMarkingAll(false);
    }
  }, [unseenCount, queryClient]);

  // A bar under the header cost a whole extra row; the action lives in the header,
  // icon only, and is only there while there is something to mark.
  useEffect(() => {
    navigation.setOptions({
      headerRight:
        unseenCount > 0
          ? () => (
              <Pressable
                onPress={markAllAsRead}
                disabled={markingAll}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="ყველას წაკითხულად მონიშვნა"
                style={{ marginRight: 14 }}
              >
                <MaterialCommunityIcons
                  name="email-open-multiple-outline"
                  size={22}
                  color={markingAll ? theme.icon : Colors.brand}
                />
              </Pressable>
            )
          : undefined,
    });
  }, [navigation, unseenCount, markingAll, markAllAsRead, theme.icon]);

  const onPressItem = async (item: NotificationType) => {
    if (!item.seen) {
      await setSeenMutation.mutateAsync({ id: item.id, seen: true });
    }
    try {
      await openNotificationRoute(getNotificationRoute(item), router);
    } catch {
      Alert.alert('ინფორმაცია', 'შეტყობინების ბმულის გახსნა ვერ მოხერხდა');
    }
  };

  if (query.isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-zinc-50 dark:bg-zinc-950">
        <ActivityIndicator size="large" color="#14B8A6" />
      </View>
    );
  }

  if (query.isError) {
    return (
      <View className="flex-1 items-center justify-center px-8 bg-zinc-50 dark:bg-zinc-950">
        <Text className="text-zinc-500 dark:text-zinc-400 text-sm text-center mb-4">ჩატვირთვა ვერ მოხერხდა</Text>
        <Pressable onPress={() => query.refetch()} className="px-4 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800">
          <Text className="text-brand text-sm font-semibold">ხელახლა ცდა</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <FlatList
        data={allNotifications}
        contentContainerStyle={{ paddingHorizontal: gutter }}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <NotificationRow
            item={item}
            onPress={onPressItem}
            onToggleSeen={(value) => setSeenMutation.mutate({ id: value.id, seen: !value.seen })}
          />
        )}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching && !query.isFetchingNextPage}
            onRefresh={() => query.refetch()}
            colors={['#14B8A6']}
            tintColor="#14B8A6"
          />
        }
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage) {
            query.fetchNextPage();
          }
        }}
        ListEmptyComponent={
          <View className="py-16 items-center">
            <Text className="text-sm text-zinc-500 dark:text-zinc-400">შეტყობინებები არ არის</Text>
          </View>
        }
        ListFooterComponent={
          query.isFetchingNextPage ? (
            <View className="py-4">
              <ActivityIndicator color="#14B8A6" />
            </View>
          ) : null
        }
      />
    </View>
  );
}
