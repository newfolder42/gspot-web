/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * Per-zone switch for item finding. Set by hand in SQL — there is no UI for it in "მართვა":
 *
 *   update zone_settings set items_enabled = false where zone_id = <id>;
 *
 * false means posts and on-site guesses in the zone roll no loot at all (see
 * grantItemsForPost / grantItemsForGuess in src/lib/itemLocations.ts). New and existing
 * rows start as true, and a zone with no zone_settings row counts as true too.
 *
 * A plain column rather than a key in a jsonb bag: a typo can't turn it into something
 * that is silently read as the default, and the "მართვა" save never touches it.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  pgm.addColumn('zone_settings', {
    items_enabled: { type: 'boolean', notNull: true, default: true },
  });
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  pgm.dropColumn('zone_settings', 'items_enabled');
};
