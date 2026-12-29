import Link from 'next/link';
import { ZoneLeaderboardDetails } from '@/types/feed-event';
import { periodLabel } from '@/lib/period';
import ProfileAvatar from './common/profileAvatar';
import LevelBadge from './common/level-badge';
import { TrophyIcon } from './icons';
import { Slide, SlideHeader } from './feed-event-slide-header';

const RANK_BADGE = ['bg-amber-400 dark:bg-amber-300', 'bg-slate-300 dark:bg-slate-500', 'bg-[#b87333]'];

export function LeaderboardSlide({ event }: { event: Slide }) {
  const d = event.details as ZoneLeaderboardDetails;

  return (
    <div>
      <SlideHeader event={event} icon={<TrophyIcon className="w-7 h-7 text-amber-400" />} />

      <div className="aspect-square flex flex-col justify-center gap-4 bg-gradient-to-br from-zinc-100 via-white to-zinc-100 dark:from-zinc-800 dark:via-zinc-900 dark:to-black px-11">
        <div className="text-center">
          <p className="text-sm uppercase tracking-wide text-amber-600 dark:text-amber-300/80 mb-1">
            {d.period === 'weekly' ? 'კვირის ლიდერები' : 'თვის ლიდერები'}
          </p>
          <p className="text-xl font-bold text-zinc-900 dark:text-white">{d.zoneName}</p>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{periodLabel(d.periodKey)}</p>
        </div>

        <ol className="space-y-2">
          {d.top.map((row) => (
            <li key={row.userId}>
              <Link
                href={`/account/${row.alias}`}
                className="flex items-center gap-3 rounded-lg px-3 py-2 bg-white dark:bg-zinc-800/60 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                <span
                  className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-sm font-bold text-zinc-900 ${RANK_BADGE[row.rank - 1]}`}
                >
                  {row.rank}
                </span>
                <ProfileAvatar
                  name={row.alias}
                  photoUrl={row.photoUrl}
                  className="w-8 h-8 rounded-full"
                  width={32}
                  height={32}
                />
                <span className="flex-1 min-w-0 inline-flex items-center gap-1 text-sm font-semibold text-zinc-800 dark:text-zinc-100">
                  <span className="truncate">&apos;{row.alias}</span>
                  {row.level != null && <LevelBadge level={row.level} />}
                </span>
                <span className="text-sm text-zinc-500 dark:text-zinc-400">{row.rating} ქ.</span>
              </Link>
            </li>
          ))}
        </ol>

        <p className="text-center text-xs text-zinc-500 dark:text-zinc-400">
          {d.players} მოთამაშე • {d.totalRating} ქ. ჯამში
        </p>
        <Link
          href={`/zone/${d.zoneSlug}/leaderboard?period=${d.periodKey}`}
          className="text-center text-sm font-medium text-teal-600 dark:text-teal-400 hover:underline"
        >
          სრული ლიდერბორდი
        </Link>
      </div>
    </div>
  );
}
