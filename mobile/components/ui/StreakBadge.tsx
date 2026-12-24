import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '@/constants/colors';

export type UserStreakInfo = {
  current: number;
  longest: number;
  activeToday: boolean;
  /** Streak freezes. Optional so an app talking to an older API still renders. */
  freezes?: number;
  /** Missed days a freeze will cover when the user is next active. */
  pendingFreezes?: number;
  /** Active days left until the next freeze. */
  nextFreezeIn?: number;
  maxFreezes?: number;
  freezeEveryDays?: number;
};

const FREEZE_COLOR = '#4ADE80';

/**
 * Mirrors web StreakBadge — flame chip, lit (orange) when the user has been
 * active today, plus the freezes in hand. Tapping shows the detail the web
 * tooltip carries on hover.
 */
export function StreakBadge({
  streak,
  showFreezes,
}: {
  streak: UserStreakInfo;
  /** Freezes are private: shown only on the viewer's own profile. */
  showFreezes: boolean;
}) {
  const [open, setOpen] = useState(false);
  const theme = useTheme();
  const lit = streak.activeToday;
  const freezes = streak.freezes ?? 0;
  const maxFreezes = streak.maxFreezes ?? 4;
  const everyDays = streak.freezeEveryDays ?? 20;
  const pending = streak.pendingFreezes ?? 0;
  const nextIn = streak.nextFreezeIn ?? everyDays;

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        className="flex-row items-center gap-1 px-2.5 py-1.5 rounded-full border"
        style={{
          borderColor: lit ? 'rgba(249,115,22,0.4)' : theme.border,
          backgroundColor: lit ? 'rgba(249,115,22,0.1)' : 'rgba(113,113,122,0.12)',
        }}
      >
        <MaterialCommunityIcons name="fire" size={15} color={lit ? '#FB923C' : theme.textMuted} />
        <Text className="text-sm font-semibold" style={{ color: lit ? '#FB923C' : theme.textMuted }}>
          {streak.current}
        </Text>
        {showFreezes && freezes > 0 ? (
          <View className="flex-row items-center gap-0.5 ml-1">
            <MaterialCommunityIcons name="plus-thick" size={14} color={FREEZE_COLOR} />
            <Text className="text-sm font-semibold" style={{ color: FREEZE_COLOR }}>
              {freezes}
            </Text>
          </View>
        ) : null}
      </Pressable>

      <Modal transparent animationType="fade" visible={open} onRequestClose={() => setOpen(false)}>
        <Pressable
          style={{ flex: 1, backgroundColor: theme.overlay }}
          className="items-center justify-center px-10"
          onPress={() => setOpen(false)}
        >
          <View className="w-full rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-4 py-3">
            <Text className="text-sm font-semibold text-zinc-900 dark:text-white">უწყვეტობა: {streak.current} დღე</Text>
            <Text className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">რეკორდი: {streak.longest} დღე</Text>
            <Text className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
              {lit ? 'დღევანდელი დღე ჩათვლილია 🔥' : 'დღეს ჯერ აქტივობა არ ყოფილა'}
            </Text>

            {showFreezes ? (
              <View className="mt-3 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                <View className="flex-row items-center gap-1">
                  <MaterialCommunityIcons name="plus-thick" size={15} color={FREEZE_COLOR} />
                  <Text className="text-sm font-semibold text-zinc-900 dark:text-white">
                    პატიება: {freezes}/{maxFreezes}
                  </Text>
                </View>
                <Text className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                  ყოველი {everyDays} აქტიური დღე ერთ პატიებას იძლევა, გამოტოვებულ დღეს ის ავტომატურად იხარჯება
                </Text>
                {pending > 0 ? (
                  <Text className="mt-1 text-xs" style={{ color: FREEZE_COLOR }}>
                    გამოტოვებული დღე პატიებით ჩაითვლება, თუ დღეს აქტივობა იქნება
                  </Text>
                ) : null}
                {freezes < maxFreezes ? (
                  <Text className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                    შემდეგ პატიებამდე: {nextIn} დღე
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}
