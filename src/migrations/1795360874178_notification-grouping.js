/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * Notification grouping: many people doing the same thing to the same object (votes on a
 * post, guesses, reactions, ...) land in ONE row instead of one row each.
 *
 * - `group_key` names the object the row is about ('post-vote:123'); NULL for every
 *   ungrouped notification, including all rows that exist today, so nothing is backfilled
 *   and old code keeps inserting plain rows. At most one row per (user, group_key), which
 *   is what lets concurrent events upsert into the same row instead of racing to create two.
 * - `updated_at` is when the row last changed. A grouped row is updated in place (a new
 *   actor joins, `seen` is reset), so the list orders by this and shows it as the
 *   notification's time. It equals `created_at` for a row that was never regrouped.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  pgm.addColumns('user_notifications', {
    group_key: { type: 'text' },
    updated_at: { type: 'timestamptz' },
  });

  // Existing rows keep their own time; only then does the column become required, so the
  // default never stamps old rows with the migration time.
  pgm.sql('UPDATE user_notifications SET updated_at = COALESCE(created_at, now())');
  pgm.alterColumn('user_notifications', 'updated_at', {
    notNull: true,
    default: pgm.func('current_timestamp'),
  });

  pgm.createIndex('user_notifications', ['user_id', 'group_key'], {
    name: 'user_notifications_user_group_key_uq',
    unique: true,
    where: 'group_key IS NOT NULL',
  });

  pgm.createIndex('user_notifications', ['user_id', { name: 'updated_at', sort: 'DESC' }], {
    name: 'user_notifications_user_updated_at_idx',
  });
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  pgm.dropIndex('user_notifications', ['user_id', 'updated_at'], {
    name: 'user_notifications_user_updated_at_idx',
  });
  pgm.dropIndex('user_notifications', ['user_id', 'group_key'], {
    name: 'user_notifications_user_group_key_uq',
  });
  pgm.dropColumns('user_notifications', ['group_key', 'updated_at']);
};
