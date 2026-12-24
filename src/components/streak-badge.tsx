import { FlameIcon } from '@/components/icons';
import type { UserStreakInfo } from '@/lib/streaks';

/** Fat cross, the healing mark from games. */
function HealIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z" />
    </svg>
  );
}

type Props = {
  streak: UserStreakInfo;
  showFreezes: boolean;
};

export default function StreakBadge({ streak, showFreezes }: Props) {
  const lit = streak.activeToday;
  const { freezes, maxFreezes, freezeEveryDays, pendingFreezes, nextFreezeIn } = streak;

  return (
    <div className="relative group/streak cursor-help shrink-0">
      <div
        className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-sm font-semibold transition-colors ${
          lit
            ? 'border-orange-300 bg-orange-50 text-orange-600 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-400'
            : 'border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400'
        }`}
      >
        <FlameIcon className="w-4 h-4" />
        <span>{streak.current}</span>
        {showFreezes && freezes > 0 && (
          <span
            className={`ml-1 flex items-center gap-0.5 ${
              pendingFreezes > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-emerald-500/80 dark:text-emerald-400/80'
            }`}
          >
            <HealIcon className="w-3.5 h-3.5" />
            <span>{freezes}</span>
          </span>
        )}
      </div>

      {/* Streak tooltip */}
      <div className="absolute bottom-full right-0 mb-2 p-2 bg-zinc-900 dark:bg-zinc-800 text-white text-xs rounded-lg shadow-lg opacity-0 invisible group-hover/streak:opacity-100 group-hover/streak:visible transition-all duration-200 z-10 pointer-events-none whitespace-nowrap">
        <div className="font-semibold">უწყვეტობა: {streak.current} დღე</div>
        <div className="mt-1 text-zinc-400">რეკორდი: {streak.longest} დღე</div>
        <div className="mt-1 text-zinc-400">
          {lit ? 'დღევანდელი დღე ჩათვლილია 🔥' : 'დღეს ჯერ აქტივობა არ ყოფილა'}
        </div>
        {showFreezes && (
          <>
            <div className="mt-2 pt-2 border-t border-white/10 font-semibold">
              <HealIcon className="inline w-3.5 h-3.5 -mt-0.5 mr-1 text-emerald-400" />პატიება: {freezes}/{maxFreezes}
            </div>
            <div className="mt-1 text-zinc-400">
              ყოველი {freezeEveryDays} აქტიური დღე ერთ პატიებას იძლევა,
              <br />
              გამოტოვებულ დღეს ის ავტომატურად იხარჯება
            </div>
            {pendingFreezes > 0 && (
              <div className="mt-1 text-emerald-300">
                გამოტოვებული დღე პატიებით ჩაითვლება, თუ დღეს აქტივობა იქნება
              </div>
            )}
            {freezes < maxFreezes && (
              <div className="mt-1 text-zinc-400">შემდეგ პატიებამდე: {nextFreezeIn} დღე</div>
            )}
          </>
        )}
        <div className="absolute -bottom-1 right-4 w-2 h-2 bg-zinc-900 dark:bg-zinc-800 transform rotate-45"></div>
      </div>
    </div>
  );
}
