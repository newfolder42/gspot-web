/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * ნივთების გაცვლა, first step: the item flags and bag rules trading will stand on. Nothing
 * trades anything yet.
 *
 * `items.tradable` marks an item the bag shows as exchangeable. `item_trade_hints` is the
 * optional "where": characters picked by hand, shown as "zone » character". It is never
 * derived from what a character actually accepts.
 *
 * `items.lifetime_limit` caps how many of an item one user can ever receive (null: no cap,
 * 1: once in a lifetime). Counting that needs a bag row that outlives its last item, so
 * `user_items.count` may now be 0 (hidden from the bag) and `lifetime_count` remembers
 * everything ever received. The row is also what stops a unique item from being found again,
 * so an emptied row is kept, never deleted.
 *
 * `lifetime_count` is kept by a trigger rather than by the writers: the web app,
 * gspot-services and hand-written SQL all raise `count`, and code deployed before this
 * migration knows nothing about the column.
 *
 * `item_location_items.status` switches one loot row off. The probability check does not
 * allow a 0% chance, and deleting the row would lose its seasons.
 *
 * Backward compatible: every new column has a default and nothing is renamed, so the running
 * web app, services and admin keep working until they are redeployed.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  pgm.addColumns('items', {
    tradable: { type: 'boolean', notNull: true, default: false },
    lifetime_limit: { type: 'integer' },
  });
  pgm.addConstraint('items', 'items_lifetime_limit_check', {
    check: 'lifetime_limit IS NULL OR lifetime_limit >= 1',
  });

  pgm.createTable('item_trade_hints', {
    item_id: { type: 'integer', notNull: true, references: 'items', onDelete: 'cascade' },
    character_id: {
      type: 'bigint',
      notNull: true,
      references: 'zone_quest_characters',
      onDelete: 'cascade',
    },
    sort_order: { type: 'integer', notNull: true, default: 0 },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  // the primary key also serves the bag's lookup: an item's hints
  pgm.addConstraint('item_trade_hints', 'item_trade_hints_pkey', {
    primaryKey: ['item_id', 'character_id'],
  });
  pgm.addIndex('item_trade_hints', 'character_id');

  pgm.addColumn('user_items', {
    lifetime_count: { type: 'integer', notNull: true, default: 0 },
  });
  // nothing could leave a bag until now, so what is held is everything ever received
  pgm.sql('UPDATE user_items SET lifetime_count = count');

  pgm.dropConstraint('user_items', 'user_items_count_check');
  pgm.addConstraint('user_items', 'user_items_count_check', {
    check: 'count >= 0',
  });

  // Every rise in `count` is an acquisition; a fall (a trade) leaves the lifetime total alone.
  pgm.sql(`
    CREATE FUNCTION user_items_track_lifetime() RETURNS trigger AS $$
    BEGIN
      IF TG_OP = 'INSERT' THEN
        NEW.lifetime_count := GREATEST(NEW.lifetime_count, NEW.count);
      ELSIF NEW.count > OLD.count THEN
        NEW.lifetime_count := NEW.lifetime_count + (NEW.count - OLD.count);
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;

    CREATE TRIGGER user_items_lifetime
      BEFORE INSERT OR UPDATE OF count ON user_items
      FOR EACH ROW EXECUTE FUNCTION user_items_track_lifetime();
  `);

  pgm.addColumn('item_location_items', {
    status: { type: 'varchar(20)', notNull: true, default: 'active' },
  });
  pgm.addConstraint('item_location_items', 'item_location_items_status_check', {
    check: `status IN ('active', 'disabled')`,
  });
};

/**
 * Fails, and rolls back, if some bag row is already at 0: the old check cannot hold it, and
 * deleting it would let its owner receive the item again. That is a decision to make by hand.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  pgm.dropColumn('item_location_items', 'status');

  pgm.sql(`
    DROP TRIGGER user_items_lifetime ON user_items;
    DROP FUNCTION user_items_track_lifetime();
  `);
  pgm.dropConstraint('user_items', 'user_items_count_check');
  pgm.addConstraint('user_items', 'user_items_count_check', {
    check: 'count >= 1',
  });
  pgm.dropColumn('user_items', 'lifetime_count');

  pgm.dropTable('item_trade_hints');
  pgm.dropColumns('items', ['tradable', 'lifetime_limit']);
};
