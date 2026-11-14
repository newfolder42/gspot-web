/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * ნივთები on an on-site guess ("ადგილზე გამოცნობა") — the items a guess photo found, shown
 * over the photo in the guess's comment.
 *
 * `comment_items` is `post_items` for comments: one row per comment+item, a reference and
 * never a copy (name, icon and quality are read from `items` when comments are served), in
 * the order the loot was granted. Only the guess comment of an on-site guess ever gets rows.
 * Past guesses never rolled loot, so there is nothing to backfill. Comments are
 * soft-deleted, so the cascade only fires when the post itself goes.
 *
 * `user_guess_locations` is the farming guard's own copy of where each on-site guess was
 * made, the counterpart of `user_post_locations`. It is a separate table on purpose: a post
 * is blocked from a spot by the user's recent posts, and a guess must not start blocking
 * posts there. A guess whose photo was taken inside the same small square as one of the
 * user's recent guesses (or posts) still counts, but rolls no loot — see
 * src/lib/itemLocations.ts. One row per guess; same window and range as the post rule
 * (`project_settings`).
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  pgm.createTable('comment_items', {
    comment_id: { type: 'integer', notNull: true, references: '"post_comments"', onDelete: 'cascade' },
    item_id: { type: 'integer', notNull: true, references: '"items"', onDelete: 'cascade' },
    sort: { type: 'smallint', notNull: true, default: 0 },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  // The primary key doubles as the lookup index: a post's comments ask for
  // `comment_id = any(...)`.
  pgm.addConstraint('comment_items', 'comment_items_pkey', {
    primaryKey: ['comment_id', 'item_id'],
  });

  pgm.createTable('user_guess_locations', {
    id: { type: 'bigserial', primaryKey: true },
    user_id: { type: 'bigint', notNull: true, references: '"users"', onDelete: 'cascade' },
    guess_id: { type: 'bigint', notNull: true, references: '"post_guesses"', onDelete: 'cascade' },
    latitude: { type: 'double precision', notNull: true },
    longitude: { type: 'double precision', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  pgm.addConstraint('user_guess_locations', 'user_guess_locations_guess_unique', {
    unique: ['guess_id'],
  });

  // Same lookup as user_post_locations: one user's rows from the last N minutes, then a
  // bounding-box test on the few that come back.
  pgm.addIndex('user_guess_locations', [
    'user_id',
    { name: 'created_at', sort: 'DESC' },
  ]);
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  pgm.dropTable('user_guess_locations');
  pgm.dropTable('comment_items');
};
