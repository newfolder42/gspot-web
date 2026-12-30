import { useEffect, type ReactElement } from 'react';
import { Stack, Redirect, useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import {
  markPushNotificationRead,
  registerForPushNotificationsAsync,
  savePushToken,
} from '@/lib/pushNotifications';
import { openPushNotification } from '@/lib/notificationRouting';
import { prefetchPushImages } from '@/lib/imagePrefetch';
import { onboardingApi, type OnboardingState } from '@/lib/onboarding';
import { OnboardingFlow } from '@/components/onboarding/OnboardingFlow';
import { Colors, useTheme } from '@/constants/colors';
import { OngoingGameButton } from '@/components/hideandseek/OngoingGameButton';
import { InfoButton } from '@/components/ui/InfoButton';
import { PortalHost } from '@/components/ui/Portal';
import { SideInsets } from '@/components/ui/SideInsets';
import type { InfoTopicKey } from '@/constants/infoTopics';

/**
 * Keeps each screen's content clear of the notch / navigation bar in landscape.
 * `(tabs)` is a navigator of its own: its tab bar and screens inset themselves.
 */
function screenLayout({ route, children }: { route: { name: string }; children: ReactElement }) {
  return route.name === '(tabs)' ? children : <SideInsets>{children}</SideInsets>;
}

/**
 * A cold start replays the tap that launched the app. Remembering which one we
 * already routed keeps a remount from navigating away a second time.
 */
let handledColdStartId: string | null = null;

export default function AppLayout() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const theme = useTheme();

  // Welcome flow: the server decides, on every sign-in and every cold start (this layout
  // mounts once per session). Nothing is cached on the device.
  // - staleTime Infinity: never refetched mid-session, the flow's zone list shrinks as the
  //   user joins zones and a refetch would make those rows vanish.
  // - gcTime 0: dropped as soon as this layout unmounts (logout), so the next sign-in
  //   always asks again instead of replaying a stale answer.
  const onboarding = useQuery({
    queryKey: ['onboarding', user?.id],
    queryFn: onboardingApi.get,
    enabled: !!user,
    staleTime: Infinity,
    gcTime: 0,
  });

  useEffect(() => {
    if (!user) return;
    registerForPushNotificationsAsync()
      .then((token) => { if (token) savePushToken(token); })
      .catch(() => {});
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;

    const refreshBadge = () => {
      queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };

    const handleTap = (response: Notifications.NotificationResponse) => {
      const { data } = response.notification.request.content;
      // Start the photo before the screen that wants it mounts. A no-op when the
      // delivery listener already warmed it, and the only chance on a cold start.
      prefetchPushImages(data);
      // Opening the push is the user reading it — clear it server-side, then
      // refresh so the tab badge and the list agree.
      markPushNotificationRead(data).finally(refreshBadge);
      openPushNotification(data, router).catch(() => {});
    };

    // Tapped while the app was running (foreground or background)
    const tapSub = Notifications.addNotificationResponseReceivedListener(handleTap);

    // Arrived while the app was open — the tab badge is otherwise up to 20s stale,
    // and it is the one moment we can pull the photo down before it is asked for.
    const receiveSub = Notifications.addNotificationReceivedListener((notification) => {
      refreshBadge();
      prefetchPushImages(notification.request.content.data);
    });

    // Tapped while the app was closed
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (!response) return;
        const id = response.notification.request.identifier;
        if (handledColdStartId === id) return;
        handledColdStartId = id;
        handleTap(response);
      })
      .catch(() => {});

    return () => {
      tapSub.remove();
      receiveSub.remove();
    };
  }, [user?.id, router, queryClient]);

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-zinc-50 dark:bg-zinc-950">
        <ActivityIndicator size="large" color={Colors.brand} />
      </View>
    );
  }

  if (!user) return <Redirect href="/(auth)/login" />;

  if (onboarding.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-zinc-50 dark:bg-zinc-950">
        <ActivityIndicator size="large" color={Colors.brand} />
      </View>
    );
  }

  if (onboarding.data && !onboarding.data.completed) {
    return (
      <OnboardingFlow
        alias={user.alias}
        zones={onboarding.data.zones}
        demoPosts={onboarding.data.demoPosts}
        onFinish={async () => {
          await onboardingApi.complete();
          // Flips the gate above without another request.
          queryClient.setQueryData<OnboardingState>(['onboarding', user.id], {
            completed: true,
            zones: [],
          });
        }}
      />
    );
  }

  // Reaching here with no data means the check itself failed. The app stays usable and the
  // question is asked again at the next sign-in or start, rather than locking someone out
  // over a flaky connection.

  const searchButton = (
    <Pressable onPress={() => router.push('/(app)/search')} style={{ marginRight: 4 }}>
      <Feather name="search" size={20} color={theme.icon} />
    </Pressable>
  );

  // Header for screens that explain themselves: the (?) button, then the default search icon.
  const infoAndSearch = (topic: InfoTopicKey) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
      <InfoButton topic={topic} size={20} />
      {searchButton}
    </View>
  );

  return (
    <View className="flex-1">
    <PortalHost>
    <Stack
      screenLayout={screenLayout}
      screenOptions={{
        headerStyle: { backgroundColor: theme.headerBg },
        headerTintColor: theme.headerTint,
        headerTitleStyle: { fontWeight: '700', fontSize: 17 },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: theme.bg },
        headerRight: () => searchButton,
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="post/[id]" options={{ title: 'პოსტი' }} />
      <Stack.Screen name="to-guess-feed" options={{ title: 'გამოსაცნობები' }} />
      <Stack.Screen name="bookmarks" options={{ title: 'ჩამახსოვრებულები' }} />
      <Stack.Screen name="zone/[slug]/index" options={{ title: 'ზონა' }} />
      <Stack.Screen name="zone/[slug]/quests/[questId]" options={{ title: 'მისია' }} />
      <Stack.Screen name="zone/[slug]/quests/[questId]/completions" options={{ title: 'შესრულებული მისიები' }} />
      <Stack.Screen name="zone/[slug]/characters/[characterSlug]" options={{ title: 'პერსონაჟი' }} />
      <Stack.Screen name="user/[alias]" options={{ title: 'პროფილი' }} />
      <Stack.Screen name="zones" options={{ title: 'საბზონები', headerRight: () => infoAndSearch('zones') }} />
      <Stack.Screen name="new-users" options={{ title: 'ახალი მომხმარებლები' }} />
      <Stack.Screen name="heatmap" options={{ title: 'პოსტების რუკა' }} />
      <Stack.Screen name="map" options={{ title: 'რუკა', headerRight: () => null }} />
      <Stack.Screen name="trades" options={{ title: 'გაცვლები', headerRight: () => null }} />
      <Stack.Screen name="about" options={{ title: 'ჩვენ შესახებ', headerRight: () => null }} />
      <Stack.Screen name="quest-log" options={{ title: 'მისიების ჟურნალი', headerRight: () => null }} />
      <Stack.Screen
        name="inventory"
        options={{ title: 'ინვენტარი', headerRight: () => <InfoButton topic="inventory" size={20} style={{ marginRight: 4 }} /> }}
      />
      <Stack.Screen name="hide-and-seek/index" options={{ title: 'დამალობანა', headerRight: () => infoAndSearch('hide-and-seek') }} />
      <Stack.Screen name="hide-and-seek/new" options={{ title: 'ახალი დამალობანა', headerRight: () => null }} />
      <Stack.Screen name="search" options={{ headerTitle: 'ძებნა', headerRight: () => null }} />
      <Stack.Screen name="settings" options={{ title: 'პარამეტრები', headerRight: () => null }} />
      <Stack.Screen name="change-password" options={{ title: 'პაროლის შეცვლა', headerRight: () => null }} />
    </Stack>
    <OngoingGameButton />
    </PortalHost>
    </View>
  );
}
