/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * Where and when a zone character can be met on the map. Characters are the zone's quest
 * characters (`zone_quest_characters`); this only places them.
 *
 * `character_locations` is a point with a range: how close a user has to stand to deal with
 * the character there. A character may have any number of them, several live at once.
 *
 * `character_location_periods` is the location's schedule, the same shape of rule as
 * `item_location_item_periods`: no rows means always there, otherwise there while ANY row
 * covers the current moment on the Tbilisi calendar and clock. Each column of a row narrows
 * it and a null one does not: a date window (either end open), ISO weekdays (1 Monday to
 * 7 Sunday) and daily hours. Hours whose end is before their start run past midnight, and
 * the dates and weekdays are then those of the day the window opened.
 * The rule is evaluated in code: src/lib/characterSchedule.ts.
 *
 * New tables only, so nothing already running is affected.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  pgm.createTable('character_locations', {
    id: { type: 'serial', primaryKey: true },
    character_id: {
      type: 'bigint',
      notNull: true,
      references: 'zone_quest_characters',
      onDelete: 'cascade',
    },
    // admin-facing label, never shown to users
    name: { type: 'varchar(120)', notNull: true },
    latitude: { type: 'double precision', notNull: true },
    longitude: { type: 'double precision', notNull: true },
    range_m: { type: 'integer', notNull: true, default: 30 },
    status: { type: 'varchar(20)', notNull: true, default: 'active' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('character_locations', 'character_locations_point_check', {
    check: 'latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180',
  });
  pgm.addConstraint('character_locations', 'character_locations_range_check', {
    check: 'range_m > 0',
  });
  pgm.addConstraint('character_locations', 'character_locations_status_check', {
    check: `status IN ('active', 'disabled')`,
  });
  pgm.addIndex('character_locations', 'character_id');

  pgm.createTable('character_location_periods', {
    id: { type: 'serial', primaryKey: true },
    location_id: {
      type: 'integer',
      notNull: true,
      references: 'character_locations',
      onDelete: 'cascade',
    },
    // both inclusive
    starts_on: { type: 'date' },
    ends_on: { type: 'date' },
    weekdays: { type: 'smallint[]' },
    // from inclusive, to exclusive
    from_time: { type: 'time' },
    to_time: { type: 'time' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('character_location_periods', 'character_location_periods_dates_check', {
    check: 'starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on',
  });
  pgm.addConstraint('character_location_periods', 'character_location_periods_weekdays_check', {
    check: `weekdays IS NULL OR (
      cardinality(weekdays) > 0 AND weekdays <@ ARRAY[1,2,3,4,5,6,7]::smallint[]
    )`,
  });
  // Hours come as a pair. Midnight at the end of a day is 00:00 ("18:00 to 00:00"), so
  // 24:00 is not a value either end may take.
  pgm.addConstraint('character_location_periods', 'character_location_periods_hours_check', {
    check: `(from_time IS NULL AND to_time IS NULL) OR (
      from_time IS NOT NULL AND to_time IS NOT NULL
      AND from_time <> to_time AND from_time < '24:00' AND to_time < '24:00'
    )`,
  });
  pgm.addIndex('character_location_periods', 'location_id');
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  pgm.dropTable('character_location_periods');
  pgm.dropTable('character_locations');
};
