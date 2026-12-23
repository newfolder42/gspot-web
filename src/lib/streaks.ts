import { query } from '@/lib/db';
import { logerror } from '@/lib/logger';

/** Active days of a streak that earn one freeze. */
const FREEZE_EVERY_DAYS = 20;
/** Most freezes a user can hold at once. */
const MAX_FREEZES = 4;

export type UserStreakInfo = {
  /** Active days of the streak still alive (days a freeze covered are not counted). */
  current: number;
  longest: number;
  activeToday: boolean;
  /** Freezes in hand. */
  freezes: number;
  /** Missed days a freeze will cover when the user is next active; 0 when none were missed. */
  pendingFreezes: number;
  /** Active days left until the streak earns its next freeze. */
  nextFreezeIn: number;
  maxFreezes: number;
  freezeEveryDays: number;
};

const EMPTY_STREAK: UserStreakInfo = {
  current: 0,
  longest: 0,
  activeToday: false,
  freezes: 0,
  pendingFreezes: 0,
  nextFreezeIn: FREEZE_EVERY_DAYS,
  maxFreezes: MAX_FREEZES,
  freezeEveryDays: FREEZE_EVERY_DAYS,
};

export async function getUserStreakInfo(userId: number): Promise<UserStreakInfo> {
  try {
    // A run is active days plus the missed days a freeze covered ('used' in the freeze log);
    // frozen days keep it unbroken but are not counted in it.
    const res = await query(
      `WITH today AS (
         SELECT now()::date AS day
       ),
       run AS (
         SELECT d, MAX(active)::int AS active
         FROM (
           SELECT activity_date AS d, 1 AS active FROM user_streaks WHERE user_id = $1
           UNION ALL
           SELECT day AS d, 0 AS active FROM user_streak_freeze_log WHERE user_id = $1 AND kind = 'used'
         ) src
         GROUP BY d
       ),
       grouped AS (
         SELECT d, active, d - (ROW_NUMBER() OVER (ORDER BY d))::int AS grp
         FROM run
       ),
       streaks AS (
         SELECT SUM(active)::int AS active_days, MAX(d) AS last_day
         FROM grouped
         GROUP BY grp
       ),
       latest AS (
         SELECT active_days, last_day FROM streaks ORDER BY last_day DESC LIMIT 1
       )
       SELECT
         COALESCE((SELECT MAX(active_days) FROM streaks), 0)::int AS longest,
         COALESCE((SELECT active_days FROM latest), 0)::int AS latest_days,
         (SELECT GREATEST(today.day - 1 - latest.last_day, 0) FROM today, latest)::int AS missed,
         COALESCE((SELECT available FROM user_streak_freezes WHERE user_id = $1), 0)::int AS freezes,
         EXISTS (
           SELECT 1 FROM user_streaks, today
           WHERE user_id = $1 AND activity_date = today.day
         ) AS active_today`,
      [userId]
    );

    const row = res.rows[0];
    if (!row) return EMPTY_STREAK;

    const freezes = Number(row.freezes ?? 0);
    // Days missed since the latest run ended are covered by freezes when they all can be,
    // otherwise the streak is gone.
    const missed = Number(row.missed ?? 0);
    const alive = row.missed != null && missed <= freezes;
    const current = alive ? Number(row.latest_days ?? 0) : 0;

    return {
      current,
      longest: Number(row.longest ?? 0),
      activeToday: Boolean(row.active_today),
      freezes,
      pendingFreezes: alive ? missed : 0,
      nextFreezeIn: FREEZE_EVERY_DAYS - (current % FREEZE_EVERY_DAYS),
      maxFreezes: MAX_FREEZES,
      freezeEveryDays: FREEZE_EVERY_DAYS,
    };
  } catch (err) {
    await logerror('getUserStreakInfo error', [err]);
    return EMPTY_STREAK;
  }
}
