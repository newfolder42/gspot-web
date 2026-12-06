// Server-only helpers behind the `/inventory` action and API route. Deliberately not a
// "use server" module: grantItemToUser takes an explicit userId, and a server action would
// let any client mint any item into any account.
import { getWalletForUser } from '@/lib/currencies';
import { query } from '@/lib/db';
import { getCurrentUser } from '@/lib/session';
import { logerror } from '@/lib/logger';
import { waitingUnitsCte } from '@/lib/tradeSql';
import { INVENTORY_DEFAULT_PAGE_SIZE, normalizeInventoryPageSize } from '@/types/item';
import type {
  FoundItemType,
  InventoryItemType,
  InventoryPageType,
  InventoryQuery,
  ItemDefinition,
  ItemQuality,
  ItemSource,
  ItemTradeHint,
} from '@/types/item';

function mapItemDefinitionRow(r: any): ItemDefinition {
  return {
    alias: r.alias,
    name: r.name,
    description: r.description ?? null,
    iconUrl: r.icon_url ?? null,
    quality: (r.quality ?? 'common') as ItemQuality,
    type: r.type_alias ? { alias: r.type_alias, name: r.type_name } : null,
    category: r.category_alias ? { alias: r.category_alias, name: r.category_name } : null,
    stackable: Boolean(r.stackable),
  };
}

function mapInventoryRow(r: any): InventoryItemType {
  return {
    ...mapItemDefinitionRow(r),
    acquiredAt: r.created_at,
    source: (r.source ?? 'found') as ItemSource,
    count: Number(r.count ?? 1),
    tradable: Boolean(r.tradable),
    tradeHints: Array.isArray(r.trade_hints) ? (r.trade_hints as ItemTradeHint[]) : [],
    reserved: Math.min(Number(r.count ?? 1), Number(r.reserved ?? 0)),
  };
}

const ITEM_COLUMNS = `i.alias, i.name, i.description, i.icon_url, i.quality, i.stackable,
       t.alias as type_alias, t.name as type_name,
       c.alias as category_alias, c.name as category_name`;

// An item's category is reached through its type, so both joins travel together and both
// are left joins — an unfiled item still renders.
const ITEM_JOINS = `left join item_types t on t.id = i.type_id
     left join item_categories c on c.id = t.category_id`;

// The bag's extra columns: whether the item is exchangeable, and where. Hints are picked by
// hand per item and only travel while the item is tradable; one pointing into a zone that is
// no longer active is left out.
const TRADE_COLUMNS = `i.tradable,
       case when i.tradable then (
         select json_agg(
                  json_build_object('zoneName', z.name, 'characterName', zc.name)
                  order by h.sort_order, zc.id
                )
         from item_trade_hints h
         join zone_quest_characters zc on zc.id = h.character_id
         join zones z on z.id = zc.zone_id
         where h.item_id = i.id and z.state = 'active'
       ) end as trade_hints`;

/**
 * Catalog rows for the given aliases, including disabled ones — a reward tile or an
 * inventory slot must still render an item that has since been retired.
 */
export async function getItemDefinitionsByAliases(aliases: string[]): Promise<ItemDefinition[]> {
  if (aliases.length === 0) return [];
  try {
    const res = await query(
      `select ${ITEM_COLUMNS}
       from items i
       ${ITEM_JOINS}
       where i.alias = any($1::varchar[])
       order by i.sort_order, i.alias`,
      [aliases]
    );
    return res.rows.map(mapItemDefinitionRow);
  } catch (err) {
    await logerror('getItemDefinitionsByAliases error', [err]);
    return [];
  }
}

const EMPTY_PAGE = (page: number, pageSize: number): InventoryPageType => ({
  items: [],
  page,
  pageSize,
  total: 0,
  totalPages: 1,
  totalOwned: 0,
  wallet: [],
});

// Web entry point — the mobile API calls getInventoryForUser directly.
export async function getInventory(options: InventoryQuery = {}): Promise<InventoryPageType> {
  const user = await getCurrentUser();
  if (!user) return EMPTY_PAGE(1, normalizeInventoryPageSize(options.pageSize));
  return getInventoryForUser(user.userId, options);
}

/**
 * One page of the user's bag, newest first, plus the counts the pager needs. `page` is
 * clamped to the last non-empty page so a stale link never lands on nothing. A row emptied
 * to 0 stays in the table (see `grantItemToUser`) but is not in the bag.
 */
export async function getInventoryForUser(
  userId: number,
  options: InventoryQuery = {}
): Promise<InventoryPageType> {
  const pageSize = normalizeInventoryPageSize(options.pageSize, INVENTORY_DEFAULT_PAGE_SIZE);
  const requestedPage = Math.max(1, Math.trunc(Number(options.page) || 1));
  const nameFilter = options.name?.trim() || null;

  try {
    const filters: string[] = [];
    const params: unknown[] = [userId];

    if (nameFilter) {
      params.push(`%${nameFilter}%`);
      filters.push(`i.name ilike $${params.length}`);
    }
    // Every query stays anchored on the owner so it can use the (user_id, created_at) index.
    const held = 'ui.user_id = $1 and ui.count > 0';
    const where = [held, ...filters].join(' and ');
    const filterOnly = filters.length > 0 ? filters.join(' and ') : 'true';

    // Both counts in one pass: the filtered total drives the pager, the owned total the
    // "N ნივთი" badge that must not move when a filter is applied.
    const countRes = await query(
      `select
         count(*) filter (where ${filterOnly})::int as filtered,
         count(*)::int as owned
       from user_items ui
       join items i on i.id = ui.item_id
       where ${held}`,
      params
    );

    const total = Number(countRes.rows[0]?.filtered ?? 0);
    const totalOwned = Number(countRes.rows[0]?.owned ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);

    const pageParams = [...params, pageSize, (page - 1) * pageSize];
    // `reserved`: units a waiting trade request has set aside. Still the user's, still shown.
    const [itemsRes, wallet] = await Promise.all([
      query(
        `with ${waitingUnitsCte('$1')}
         select ${ITEM_COLUMNS}, ${TRADE_COLUMNS}, ui.created_at, ui.source, ui.count,
                w.units as reserved
         from user_items ui
         join items i on i.id = ui.item_id
         ${ITEM_JOINS}
         left join waiting w on w.side = 'cost' and w.item_id = ui.item_id
         where ${where}
         order by ui.created_at desc, ui.id desc
         limit $${pageParams.length - 1} offset $${pageParams.length}`,
        pageParams
      ),
      getWalletForUser(userId),
    ]);

    return {
      items: itemsRes.rows.map(mapInventoryRow),
      page,
      pageSize,
      total,
      totalPages,
      totalOwned,
      wallet,
    };
  } catch (err) {
    await logerror('getInventoryForUser error', [err]);
    return EMPTY_PAGE(requestedPage, pageSize);
  }
}

/** Runs one statement: the pool's `query`, or a transaction client's. */
export type RunQuery = (
  text: string,
  params: unknown[]
) => Promise<{ rowCount: number | null; rows: any[] }>;

/**
 * The one write that adds to a bag. Returns the count now held, or null when nothing was
 * added: a unique item already held, or a quantity that would pass the item's lifetime limit
 * (all of it is added, or none).
 *
 * The conflict target is (user_id, item_id) either way: the row the user already has goes up
 * rather than a second one appearing, so the bag never shows the same item twice.
 */
export async function addToBag(
  run: RunQuery,
  {
    userId,
    itemId,
    quantity,
    source,
    sourceDetails,
    stackable,
    lifetimeLimit,
  }: {
    userId: number;
    itemId: number;
    quantity: number;
    source: ItemSource;
    sourceDetails: Record<string, unknown>;
    stackable: boolean;
    lifetimeLimit: number | null;
  }
): Promise<number | null> {
  const res = await run(
    `insert into user_items (user_id, item_id, count, source, source_details)
     select $1::bigint, $2::int, $3::int, $4::varchar, $5::jsonb
      where $7::int is null or $3::int <= $7::int
     on conflict (user_id, item_id) do update
       set count = user_items.count + excluded.count,
           source = case when user_items.count = 0 then excluded.source else user_items.source end,
           source_details = case when user_items.count = 0
                                 then excluded.source_details else user_items.source_details end,
           created_at = case when user_items.count = 0 then now() else user_items.created_at end
       where ($6::boolean or user_items.count = 0)
         and ($7::int is null or user_items.lifetime_count + excluded.count <= $7::int)
     returning count`,
    [userId, itemId, quantity, source, JSON.stringify(sourceDetails), stackable, lifetimeLimit]
  );

  return (res.rowCount ?? 0) === 0 ? null : Number(res.rows[0].count);
}

/**
 * Puts an item in a user's bag, and returns it with the resulting count when something
 * actually changed — which is what the caller announces ("შენს ინვენტარში მატებაა …").
 *
 * A stackable item bumps its count on every grant. A non-stackable one the user already
 * holds returns null: the grant is a no-op and there is nothing to announce. Either kind
 * returns null once the user has received `items.lifetime_limit` of it in total, counting
 * those no longer held. Disabled catalog rows are never granted.
 *
 * A row emptied to 0 is brought back by the next allowed grant and reads as newly acquired
 * (fresh date and source). The lifetime total is kept by a database trigger.
 * Mirrors gspot-services src/lib/inventory.ts#grantItemToUser.
 */
export async function grantItemToUser(
  userId: number,
  alias: string,
  source: ItemSource = 'found',
  sourceDetails: Record<string, unknown> = {}
): Promise<FoundItemType | null> {
  try {
    const defRes = await query(
      `select i.id, i.lifetime_limit, ${ITEM_COLUMNS}
       from items i
       ${ITEM_JOINS}
       where i.alias = $1 and i.status = 'active' limit 1`,
      [alias]
    );
    if ((defRes.rowCount ?? 0) === 0) return null;

    const definition = mapItemDefinitionRow(defRes.rows[0]);
    const itemId = Number(defRes.rows[0].id);

    const count = await addToBag(query, {
      userId,
      itemId,
      quantity: 1,
      source,
      sourceDetails,
      stackable: definition.stackable,
      lifetimeLimit: defRes.rows[0].lifetime_limit,
    });

    // nothing to announce
    if (count === null) return null;
    return { ...definition, count };
  } catch (err) {
    await logerror('grantItemToUser error', [err]);
    return null;
  }
}

/**
 * Distinct items ever collected, not the sum of stack counts — five of one stackable item is
 * still one item collected, and one since emptied to 0 still counts, so the number never
 * goes down. The bag counter is `totalOwned` of `getInventoryForUser`, which skips those.
 */
export async function getUserItemsCount(userId: number): Promise<number> {
  try {
    const res = await query(
      `select count(*)::int as cnt from user_items where user_id = $1`,
      [userId]
    );
    return Number(res.rows[0]?.cnt ?? 0);
  } catch (err) {
    await logerror('getUserItemsCount error', [err]);
    return 0;
  }
}
