/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * Streak freezes: every 20 active days of a streak earn one freeze (a user holds at most 4). A
 * freeze is spent on its own on a missed day, so the streak carries on over it.
 *
 * `user_streak_freezes` holds the balance. `user_streak_freeze_log` holds what happened:
 *   - 'earned': `day` is the active day that finished a 20-day block (`streak_days` is 20, 40, ...).
 *     `granted` is false when the user already held the maximum and the freeze was lost.
 *   - 'used': `day` is a missed day a freeze covered. Together with user_streaks.activity_date these
 *     days make one unbroken run; they are not counted in the streak's length.
 * The unique (user_id, kind, day) makes both idempotent, so gspot-services can recompute milestones
 * on every activity without granting twice.
 *
 * Backfill, so nobody loses what they already deserve:
 *   1. every 20-day block in every streak a user ever had is logged as earned; the first 4 per user
 *      are granted, which is the balance since nothing has been spent yet.
 *   2. a user who missed whole days since their last activity (up to yesterday) and holds enough
 *      freezes to cover all of them has them spent now, so a streak that only broke because
 *      freezes did not exist yet is kept. Not enough freezes to cover the gap: nothing is spent.
 *
 * "Day" follows user_streaks.activity_date, i.e. the database session calendar, same as the
 * existing streak code.
 *
 * Backward compatible: new tables only; old code ignores them.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  pgm.createTable('user_streak_freezes', {
    user_id: {
      type: 'integer',
      primaryKey: true,
      references: '"users"',
      onDelete: 'cascade',
    },
    available: { type: 'smallint', notNull: true, default: 0 },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('user_streak_freezes', 'user_streak_freezes_available_check', {
    check: 'available BETWEEN 0 AND 4',
  });

  pgm.createTable('user_streak_freeze_log', {
    id: { type: 'bigserial', primaryKey: true },
    user_id: {
      type: 'integer',
      notNull: true,
      references: '"users"',
      onDelete: 'cascade',
    },
    kind: { type: 'varchar(10)', notNull: true },
    day: { type: 'date', notNull: true },
    streak_days: { type: 'integer' },
    granted: { type: 'boolean', notNull: true, default: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('user_streak_freeze_log', 'user_streak_freeze_log_kind_check', {
    check: `kind IN ('earned', 'used')`,
  });
  pgm.addIndex('user_streak_freeze_log', ['user_id', 'kind', 'day'], { unique: true });

  // 1. freezes earned by every 20-day block of every streak so far
  pgm.sql(`
    WITH numbered AS (
      SELECT user_id, activity_date,
             activity_date - (ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY activity_date))::int AS grp
      FROM user_streaks
    ),
    runs AS (
      SELECT user_id, activity_date,
             ROW_NUMBER() OVER (PARTITION BY user_id, grp ORDER BY activity_date)::int AS n
      FROM numbered
    ),
    blocks AS (
      SELECT user_id, activity_date AS day, n,
             ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY activity_date)::int AS seq
      FROM runs
      WHERE n % 20 = 0
    )
    INSERT INTO user_streak_freeze_log (user_id, kind, day, streak_days, granted)
    SELECT user_id, 'earned', day, n, seq <= 4
    FROM blocks
    ON CONFLICT (user_id, kind, day) DO NOTHING;

    INSERT INTO user_streak_freezes (user_id, available)
    SELECT user_id, COUNT(*)::smallint
    FROM user_streak_freeze_log
    WHERE kind = 'earned' AND granted
    GROUP BY user_id
    ON CONFLICT (user_id) DO NOTHING;
  `);

  // 2. spend freezes on the whole days missed since the last activity, when they all can be covered
  pgm.sql(`
    WITH last_day AS (
      SELECT user_id, MAX(activity_date) AS last_date
      FROM user_streaks
      GROUP BY user_id
    ),
    gaps AS (
      SELECT f.user_id, l.last_date, (CURRENT_DATE - 1 - l.last_date) AS missed
      FROM user_streak_freezes f
      JOIN last_day l ON l.user_id = f.user_id
      WHERE (CURRENT_DATE - 1 - l.last_date) BETWEEN 1 AND f.available
    ),
    spent AS (
      INSERT INTO user_streak_freeze_log (user_id, kind, day)
      SELECT g.user_id, 'used', g.last_date + s
      FROM gaps g
      CROSS JOIN LATERAL generate_series(1, g.missed) AS s
      ON CONFLICT (user_id, kind, day) DO NOTHING
      RETURNING user_id
    ),
    spent_per_user AS (
      SELECT user_id, COUNT(*)::int AS n FROM spent GROUP BY user_id
    )
    UPDATE user_streak_freezes f
    SET available = f.available - p.n, updated_at = now()
    FROM spent_per_user p
    WHERE p.user_id = f.user_id;
  `);
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  pgm.dropTable('user_streak_freeze_log');
  pgm.dropTable('user_streak_freezes');
};
