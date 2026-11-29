/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * Trading with zone characters: offers and the trades made on them.
 *
 * An offer is one exchange a character will make: the user hands over every `cost` line and
 * receives every `reward` line, items only, `quantity` of each per exchange. A user may take
 * several exchanges at once. Offers are curated by hand (admin or SQL).
 *
 * `stock_total` is how many exchanges the character will make in all (null: no end) and
 * `stock_used` how many it has. `per_user_limit` caps one user's exchanges per `limit_period`
 * — the Tbilisi day or week, or for good. The optional dates are inclusive.
 *
 * `trades` is the record: one row per confirmed trade, with a copy of the terms as they were,
 * so editing or removing an offer never rewrites history. `request_key` is chosen by the
 * client, so a repeated request (a double tap, a retry after a lost answer) trades once.
 *
 * Items leave and enter `user_items` in the same transaction that writes the row; `trade`
 * joins the sources a held item can come from.
 *
 * Backward compatible: new tables, and one check that only gets wider.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  pgm.createTable('trade_offers', {
    id: { type: 'serial', primaryKey: true },
    character_id: {
      type: 'bigint',
      notNull: true,
      references: 'zone_quest_characters',
      onDelete: 'cascade',
    },
    // shown above the offer in the trade window, optional
    title: { type: 'varchar(120)' },
    status: { type: 'varchar(20)', notNull: true, default: 'active' },
    stock_total: { type: 'integer' },
    stock_used: { type: 'integer', notNull: true, default: 0 },
    per_user_limit: { type: 'integer' },
    limit_period: { type: 'varchar(10)' },
    starts_on: { type: 'date' },
    ends_on: { type: 'date' },
    sort_order: { type: 'integer', notNull: true, default: 10 },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('trade_offers', 'trade_offers_status_check', {
    check: `status IN ('active', 'disabled')`,
  });
  // no tie between the two: lowering the total to what was used is how stock runs out
  pgm.addConstraint('trade_offers', 'trade_offers_stock_check', {
    check: '(stock_total IS NULL OR stock_total >= 0) AND stock_used >= 0',
  });
  pgm.addConstraint('trade_offers', 'trade_offers_limit_check', {
    check: `(per_user_limit IS NULL AND limit_period IS NULL) OR (
      per_user_limit >= 1 AND limit_period IN ('day', 'week', 'lifetime')
    )`,
  });
  pgm.addConstraint('trade_offers', 'trade_offers_dates_check', {
    check: 'starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on',
  });
  pgm.addIndex('trade_offers', 'character_id');

  pgm.createTable('trade_offer_lines', {
    id: { type: 'serial', primaryKey: true },
    offer_id: { type: 'integer', notNull: true, references: 'trade_offers', onDelete: 'cascade' },
    side: { type: 'varchar(10)', notNull: true },
    // restrict: an item vanishing from an offer would change its terms, a lost cost line
    // making the rewards cheaper
    item_id: { type: 'integer', notNull: true, references: 'items', onDelete: 'restrict' },
    quantity: { type: 'integer', notNull: true, default: 1 },
    sort_order: { type: 'integer', notNull: true, default: 0 },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('trade_offer_lines', 'trade_offer_lines_side_check', {
    check: `side IN ('cost', 'reward')`,
  });
  pgm.addConstraint('trade_offer_lines', 'trade_offer_lines_quantity_check', {
    check: 'quantity >= 1',
  });
  // an item appears once in an offer, so it is never both paid and received
  pgm.addConstraint('trade_offer_lines', 'trade_offer_lines_item_unique', {
    unique: ['offer_id', 'item_id'],
  });

  pgm.createTable('trades', {
    id: { type: 'bigserial', primaryKey: true },
    user_id: { type: 'bigint', notNull: true, references: 'users', onDelete: 'cascade' },
    // the record outlives what it points at; `terms` says what was traded
    offer_id: { type: 'integer', references: 'trade_offers', onDelete: 'set null' },
    character_id: { type: 'bigint', references: 'zone_quest_characters', onDelete: 'set null' },
    zone_id: { type: 'bigint', references: 'zones', onDelete: 'set null' },
    location_id: { type: 'integer', references: 'character_locations', onDelete: 'set null' },
    // how many exchanges were taken at once
    quantity: { type: 'integer', notNull: true },
    // { costs: [{ itemId, alias, name, quantity }], rewards: [...] }, per single exchange
    terms: { type: 'jsonb', notNull: true },
    status: { type: 'varchar(20)', notNull: true, default: 'completed' },
    request_key: { type: 'uuid', notNull: true },
    client: { type: 'varchar(10)', notNull: true },
    // where the device said the user stood, and how far that was from the character
    latitude: { type: 'double precision', notNull: true },
    longitude: { type: 'double precision', notNull: true },
    accuracy_m: { type: 'double precision' },
    distance_m: { type: 'integer', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('trades', 'trades_quantity_check', { check: 'quantity >= 1' });
  pgm.addConstraint('trades', 'trades_status_check', { check: `status IN ('completed')` });
  pgm.addConstraint('trades', 'trades_client_check', { check: `client IN ('android', 'web')` });
  pgm.addConstraint('trades', 'trades_request_unique', { unique: ['user_id', 'request_key'] });
  // a user's use of one offer's limit
  pgm.addIndex('trades', ['offer_id', 'user_id', 'created_at']);
  pgm.addIndex('trades', 'created_at');

  pgm.dropConstraint('user_items', 'user_items_source_check');
  pgm.addConstraint('user_items', 'user_items_source_check', {
    check: `source IN ('found', 'quest', 'achievement', 'manual', 'trade')`,
  });
};

/**
 * Items received by trading stay in the bags; their source is rewritten to `manual`, which
 * the older check allows. The trade record itself is lost.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  pgm.sql(`UPDATE user_items SET source = 'manual' WHERE source = 'trade'`);
  pgm.dropConstraint('user_items', 'user_items_source_check');
  pgm.addConstraint('user_items', 'user_items_source_check', {
    check: `source IN ('found', 'quest', 'achievement', 'manual')`,
  });

  pgm.dropTable('trades');
  pgm.dropTable('trade_offer_lines');
  pgm.dropTable('trade_offers');
};
