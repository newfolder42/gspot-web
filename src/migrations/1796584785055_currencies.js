/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * Currencies: balances a user keeps and trades with, apart from items.
 *
 * `currencies` is the catalog (one row each, ქულა first). `user_currencies` is a user's balance
 * in one of them, never below zero, and `currency_transactions` is the ledger behind it: every
 * change with the balance it left. Both are private to their user.
 *
 * Offers may now price and pay in currencies (`trade_offer_currency_lines`, the twin of
 * `trade_offer_lines`), pay experience (`trade_offers.xp_reward`, granted by gspot-services
 * after the trade) and, on a manual offer, ask for a real thing handed over (`real_cost`, the
 * mirror of `real_reward`: the approver confirms they received it). Experience is farmable, so
 * an offer that gives it needs a per-user limit.
 *
 * Backward compatible: new tables and columns with defaults; trades already on record keep
 * their terms, which simply have no currencies.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  pgm.createTable('currencies', {
    id: { type: 'serial', primaryKey: true },
    alias: { type: 'varchar(40)', notNull: true, unique: true },
    name: { type: 'varchar(60)', notNull: true },
    icon_url: { type: 'varchar(500)' },
    status: { type: 'varchar(20)', notNull: true, default: 'active' },
    sort_order: { type: 'integer', notNull: true, default: 10 },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('currencies', 'currencies_status_check', {
    check: `status IN ('active', 'disabled')`,
  });
  pgm.sql(`INSERT INTO currencies (alias, name) VALUES ('kula', 'ქულა')`);

  pgm.createTable('user_currencies', {
    user_id: { type: 'bigint', notNull: true, references: 'users', onDelete: 'cascade' },
    currency_id: { type: 'integer', notNull: true, references: 'currencies', onDelete: 'restrict' },
    // a row emptied to 0 stays: the bag keeps showing a currency the user once held
    amount: { type: 'bigint', notNull: true, default: 0 },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('user_currencies', 'user_currencies_pkey', {
    primaryKey: ['user_id', 'currency_id'],
  });
  pgm.addConstraint('user_currencies', 'user_currencies_amount_check', { check: 'amount >= 0' });

  pgm.createTable('currency_transactions', {
    id: { type: 'bigserial', primaryKey: true },
    user_id: { type: 'bigint', notNull: true, references: 'users', onDelete: 'cascade' },
    currency_id: { type: 'integer', notNull: true, references: 'currencies', onDelete: 'restrict' },
    delta: { type: 'bigint', notNull: true },
    balance_after: { type: 'bigint', notNull: true },
    reason: { type: 'varchar(20)', notNull: true },
    trade_id: { type: 'bigint', references: 'trades', onDelete: 'set null' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('currency_transactions', 'currency_transactions_delta_check', {
    check: 'delta <> 0 AND balance_after >= 0',
  });
  pgm.addConstraint('currency_transactions', 'currency_transactions_reason_check', {
    check: `reason IN ('trade', 'admin')`,
  });
  pgm.addIndex('currency_transactions', ['user_id', 'created_at']);
  // one trade moves a currency once: a repeated grant cannot write a second line
  pgm.addIndex('currency_transactions', ['trade_id', 'currency_id'], {
    name: 'currency_transactions_trade_unique',
    unique: true,
    where: 'trade_id IS NOT NULL',
  });

  pgm.createTable('trade_offer_currency_lines', {
    id: { type: 'serial', primaryKey: true },
    offer_id: { type: 'integer', notNull: true, references: 'trade_offers', onDelete: 'cascade' },
    side: { type: 'varchar(10)', notNull: true },
    // restrict: a currency vanishing from an offer would change its terms
    currency_id: { type: 'integer', notNull: true, references: 'currencies', onDelete: 'restrict' },
    amount: { type: 'integer', notNull: true },
    sort_order: { type: 'integer', notNull: true, default: 0 },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('trade_offer_currency_lines', 'trade_offer_currency_lines_side_check', {
    check: `side IN ('cost', 'reward')`,
  });
  pgm.addConstraint('trade_offer_currency_lines', 'trade_offer_currency_lines_amount_check', {
    check: 'amount >= 1',
  });
  // a currency appears once in an offer, so it is never both paid and received
  pgm.addConstraint('trade_offer_currency_lines', 'trade_offer_currency_lines_unique', {
    unique: ['offer_id', 'currency_id'],
  });

  pgm.addColumns('trade_offers', {
    xp_reward: { type: 'integer', notNull: true, default: 0 },
    real_cost: { type: 'varchar(200)' },
  });
  pgm.addConstraint('trade_offers', 'trade_offers_xp_reward_check', {
    check: 'xp_reward >= 0 AND (xp_reward = 0 OR per_user_limit IS NOT NULL)',
  });
  pgm.addConstraint('trade_offers', 'trade_offers_real_cost_check', {
    check: `real_cost IS NULL OR mode = 'manual'`,
  });
};

/**
 * Drops every balance and the ledger, and the currency terms of offers. Trades on record keep
 * their stored terms, which still mention currencies that no longer move anything.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  pgm.dropConstraint('trade_offers', 'trade_offers_real_cost_check');
  pgm.dropConstraint('trade_offers', 'trade_offers_xp_reward_check');
  pgm.dropColumns('trade_offers', ['xp_reward', 'real_cost']);

  pgm.dropTable('trade_offer_currency_lines');
  pgm.dropTable('currency_transactions');
  pgm.dropTable('user_currencies');
  pgm.dropTable('currencies');
};
