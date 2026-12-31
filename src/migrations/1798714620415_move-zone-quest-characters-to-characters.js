/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

// every foreign key that points at a character, all on `character_id`
const REFERENCES = [
  { table: 'zone_quests', onDelete: 'SET NULL' },
  { table: 'item_trade_hints', onDelete: 'CASCADE' },
  { table: 'character_locations', onDelete: 'CASCADE' },
  { table: 'trade_offers', onDelete: 'CASCADE' },
  { table: 'trades', onDelete: 'SET NULL' },
  { table: 'character_approvers', onDelete: 'CASCADE' },
];

const repoint = (pgm, target) => {
  for (const { table, onDelete } of REFERENCES) {
    const name = `${table}_character_id_fkey`;
    pgm.sql(`
      ALTER TABLE ${table}
        DROP CONSTRAINT ${name},
        ADD CONSTRAINT ${name} FOREIGN KEY (character_id)
          REFERENCES ${target} (id) ON DELETE ${onDelete};
    `);
  }
};

// fails, and rolls the migration back, if some foreign key was missed
const assertUnreferenced = (pgm, table) => {
  pgm.sql(`
    DO $$
    DECLARE leftover text;
    BEGIN
      SELECT string_agg(conrelid::regclass || '.' || conname, ', ') INTO leftover
      FROM pg_constraint
      WHERE contype = 'f' AND confrelid = '${table}'::regclass;

      IF leftover IS NOT NULL THEN
        RAISE EXCEPTION 'still referencing ${table}: %', leftover;
      END IF;
    END $$;
  `);
};

/**
 * `zone_quest_characters` becomes `characters`: a new table with the same rows and ids, and
 * every foreign key moved to it. The old table is left in place, unused, to be dropped by hand
 * (`DROP TABLE zone_quest_characters;`).
 *
 * Deploy web, services and admin right after running this: code still on the old table would
 * create characters that the new one never sees.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  // no character may be added between the copy and the foreign keys moving
  pgm.sql('LOCK TABLE zone_quest_characters IN EXCLUSIVE MODE');

  pgm.createTable('characters', {
    id: { type: 'bigserial', primaryKey: true },
    zone_id: { type: 'bigint', notNull: true, references: 'zones', onDelete: 'cascade' },
    name: { type: 'varchar(100)', notNull: true },
    slug: { type: 'varchar(150)', notNull: true },
    avatar_url: { type: 'varchar(500)' },
    description: { type: 'text' },
    created_by: { type: 'bigint', references: 'users', onDelete: 'set null' },
    created_at: { type: 'timestamptz', default: pgm.func('current_timestamp') },
  });
  pgm.addIndex('characters', 'zone_id');
  pgm.addIndex('characters', ['zone_id', 'slug'], { unique: true });

  pgm.sql(`
    INSERT INTO characters (id, zone_id, name, slug, avatar_url, description, created_by, created_at)
    SELECT id, zone_id, name, slug, avatar_url, description, created_by, created_at
    FROM zone_quest_characters;
  `);
  // continue where the old sequence stopped, so a deleted character's id is not handed out again
  pgm.sql(`
    SELECT setval('characters_id_seq', GREATEST(
      (SELECT last_value FROM zone_quest_characters_id_seq),
      (SELECT COALESCE(MAX(id), 0) FROM characters)
    ));
  `);

  repoint(pgm, 'characters');
  assertUnreferenced(pgm, 'zone_quest_characters');
};

/**
 * Only works while `zone_quest_characters` still exists.
 *
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  pgm.sql('LOCK TABLE characters IN EXCLUSIVE MODE');

  // characters deleted or edited since `up` are taken from the new table, the current one
  pgm.sql(`
    DELETE FROM zone_quest_characters o
    WHERE NOT EXISTS (SELECT 1 FROM characters c WHERE c.id = o.id);
  `);
  pgm.sql(`
    INSERT INTO zone_quest_characters (id, zone_id, name, slug, avatar_url, description, created_by, created_at)
    SELECT id, zone_id, name, slug, avatar_url, description, created_by, created_at
    FROM characters
    ON CONFLICT (id) DO UPDATE SET
      zone_id = EXCLUDED.zone_id,
      name = EXCLUDED.name,
      slug = EXCLUDED.slug,
      avatar_url = EXCLUDED.avatar_url,
      description = EXCLUDED.description,
      created_by = EXCLUDED.created_by,
      created_at = EXCLUDED.created_at;
  `);
  pgm.sql(`
    SELECT setval('zone_quest_characters_id_seq', GREATEST(
      (SELECT last_value FROM characters_id_seq),
      (SELECT COALESCE(MAX(id), 0) FROM zone_quest_characters)
    ));
  `);

  repoint(pgm, 'zone_quest_characters');
  assertUnreferenced(pgm, 'characters');
  pgm.dropTable('characters');
};
