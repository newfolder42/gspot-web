import { Pressable, Text, View } from 'react-native';
import { LevelBadge } from '@/components/ui/LevelBadge';
import { ProfileAvatar } from '@/components/ui/ProfileAvatar';
import type { FeedEvent, ZoneLeaderboardDetails } from '@/types/feed-event';

const RANK_BG = ['#fbbf24', '#cbd5e1', '#b87333'];

const GEO_MONTHS = ['იანვ', 'თებ', 'მარ', 'აპრ', 'მაი', 'ივნ', 'ივლ', 'აგვ', 'სექ', 'ოქტ', 'ნოე', 'დეკ'];

/** Mirrors web periodLabel: `2026-W52` / `2026-M11`. */
function periodLabel(key: string): string {
  const [year, part] = key.split('-');
  const n = Number(part?.slice(1));
  return part?.startsWith('W') ? `კვ. ${n}, ${year}` : `${GEO_MONTHS[n - 1]} ${year}`;
}

type Props = {
  event: FeedEvent;
  header: React.ReactNode;
  /** The media area's height; the rows may push it taller, the card then scrolls. */
  minHeight: number;
  onNavigate: (path: any, params?: any) => void;
};

/** A zone's top 3 for a finished week or month — mirrors web LeaderboardSlide. */
export function LeaderboardSlide({ event, header, minHeight, onNavigate }: Props) {
  const d = event.details as ZoneLeaderboardDetails;

  return (
    <View>
      {header}
      <View className="justify-center gap-3 px-6 py-4 bg-zinc-100 dark:bg-zinc-800" style={{ minHeight }}>
        <View className="items-center">
          <Text className="text-sm uppercase tracking-wide text-amber-600 dark:text-amber-300 mb-1">
            {d.period === 'weekly' ? 'კვირის ლიდერები' : 'თვის ლიდერები'}
          </Text>
          <Text className="text-xl font-bold text-zinc-900 dark:text-white text-center">{d.zoneName}</Text>
          <Text className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{periodLabel(d.periodKey)}</Text>
        </View>

        <View className="gap-2">
          {d.top.map((row) => (
            <Pressable
              key={row.userId}
              onPress={() => onNavigate('/(app)/user/[alias]', { alias: row.alias })}
              className="flex-row items-center gap-3 rounded-lg px-3 py-2 bg-white dark:bg-zinc-900"
            >
              <View
                className="h-7 w-7 rounded-full items-center justify-center"
                style={{ backgroundColor: RANK_BG[row.rank - 1] }}
              >
                <Text className="text-sm font-bold text-zinc-900">{row.rank}</Text>
              </View>
              <ProfileAvatar name={row.alias} photoUrl={row.photoUrl} size={32} shape="full" />
              <View className="flex-1 flex-row items-center gap-1">
                <Text className="text-sm font-semibold text-zinc-800 dark:text-zinc-100 flex-shrink" numberOfLines={1}>
                  &apos;{row.alias}
                </Text>
                {row.level != null ? <LevelBadge level={row.level} /> : null}
              </View>
              <Text className="text-sm text-zinc-500 dark:text-zinc-400">{row.rating} ქ.</Text>
            </Pressable>
          ))}
        </View>

        <Text className="text-center text-xs text-zinc-500 dark:text-zinc-400">
          {d.players} მოთამაშე • {d.totalRating} ქ. ჯამში
        </Text>
        <Pressable
          onPress={() =>
            onNavigate('/(app)/zone/[slug]', { slug: d.zoneSlug, tab: 'leaderboard', period: d.periodKey })
          }
          hitSlop={8}
        >
          <Text className="text-center text-sm font-medium text-teal-600 dark:text-teal-400">სრული ლიდერბორდი</Text>
        </Pressable>
      </View>
    </View>
  );
}
