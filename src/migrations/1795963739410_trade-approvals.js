/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * Trades that wait for a person: manual offers, real rewards and approvers.
 *
 * An offer's `mode` is `auto` (items move when the user confirms) or `manual` (the confirm
 * files a request, and items move when an approver accepts it). `real_reward` is something the
 * app does not know about — a voucher, a thing handed over — described in words; it needs a
 * person, so only a manual offer may carry it. A manual offer may give nothing else.
 *
 * A request is a `trades` row with status `pending`. Nothing moves while it waits: the user's
 * price, the stock and the user's limit it takes up are counted from the live pending rows,
 * so a row that is rejected, cancelled or past `expires_at` gives everything back by itself.
 * `code` is what the user shows the approver, unique among pending rows.
 *
 * `character_approvers` are the users who may accept a character's requests, besides the
 * zone's owner and admins. Either way they must be active members, and never their own.
 *
 * Backward compatible: new columns have defaults and the status check only gets wider.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  pgm.addColumns('trade_offers', {
    mode: { type: 'varchar(10)', notNull: true, default: 'auto' },
    real_reward: { type: 'varchar(200)' },
  });
  pgm.addConstraint('trade_offers', 'trade_offers_mode_check', {
    check: `mode IN ('auto', 'manual')`,
  });
  pgm.addConstraint('trade_offers', 'trade_offers_real_reward_check', {
    check: `real_reward IS NULL OR mode = 'manual'`,
  });

  pgm.createTable('character_approvers', {
    character_id: {
      type: 'bigint',
      notNull: true,
      references: 'zone_quest_characters',
      onDelete: 'cascade',
    },
    user_id: { type: 'bigint', notNull: true, references: 'users', onDelete: 'cascade' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('character_approvers', 'character_approvers_pkey', {
    primaryKey: ['character_id', 'user_id'],
  });
  pgm.addIndex('character_approvers', 'user_id');

  pgm.addColumns('trades', {
    code: { type: 'varchar(8)' },
    expires_at: { type: 'timestamptz' },
    // who accepted or rejected it, and when it stopped waiting for whatever reason
    reviewed_by: { type: 'bigint', references: 'users', onDelete: 'set null' },
    reviewed_at: { type: 'timestamptz' },
    reject_reason: { type: 'varchar(300)' },
  });
  pgm.dropConstraint('trades', 'trades_status_check');
  pgm.addConstraint('trades', 'trades_status_check', {
    check: `status IN ('pending', 'completed', 'rejected', 'cancelled', 'expired')`,
  });
  pgm.addConstraint('trades', 'trades_pending_check', {
    check: `status <> 'pending' OR (code IS NOT NULL AND expires_at IS NOT NULL)`,
  });
  pgm.addIndex('trades', 'code', {
    name: 'trades_pending_code_unique',
    unique: true,
    where: `status = 'pending'`,
  });
  // what one user holds back, and what waits in one zone for its approvers
  pgm.addIndex('trades', ['user_id', 'status']);
  pgm.addIndex('trades', ['zone_id', 'status']);
};

/**
 * Fails, and rolls back, if the record holds anything but completed trades: the older check
 * cannot, and dropping requests is a decision to make by hand.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  pgm.dropIndex('trades', ['zone_id', 'status']);
  pgm.dropIndex('trades', ['user_id', 'status']);
  pgm.dropIndex('trades', 'code', { name: 'trades_pending_code_unique' });
  pgm.dropConstraint('trades', 'trades_pending_check');
  pgm.dropConstraint('trades', 'trades_status_check');
  pgm.addConstraint('trades', 'trades_status_check', { check: `status IN ('completed')` });
  pgm.dropColumns('trades', ['code', 'expires_at', 'reviewed_by', 'reviewed_at', 'reject_reason']);

  pgm.dropTable('character_approvers');
  pgm.dropColumns('trade_offers', ['mode', 'real_reward']);
};
