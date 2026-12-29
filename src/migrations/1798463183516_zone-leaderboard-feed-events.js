/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * feed_events: new 'zone_leaderboard' type — a zone's weekly / monthly standings,
 * written by gspot-services when the period closes. The actor is that period's
 * #1; visibility is the zone's active members (details->>'zoneId').
 *
 * Must be applied before the services job first runs.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  pgm.dropConstraint('feed_events', 'feed_events_type_check');
  pgm.addConstraint('feed_events', 'feed_events_type_check', {
    check: `type IN ('quest_completed', 'achievement_unlocked', 'quest_created', 'zone_leaderboard')`,
  });
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  pgm.sql(`DELETE FROM feed_events WHERE type = 'zone_leaderboard';`);
  pgm.dropConstraint('feed_events', 'feed_events_type_check');
  pgm.addConstraint('feed_events', 'feed_events_type_check', {
    check: `type IN ('quest_completed', 'achievement_unlocked', 'quest_created')`,
  });
};
