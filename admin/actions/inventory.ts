'use server';

import type { PoolClient } from 'pg';
import { z } from 'zod';
import {
  dbFailure,
  DONE,
  emptyToUndefined,
  fail,
  firstError,
  formIds,
  GENERIC_ERROR,
  nameField,
  refresh,
  requiredInt,
  withSequenceRepair,
} from '@/lib/action-utils';
import { query, withTransaction } from '@/lib/db';
import { publicUrl, putNewObject } from '@/lib/s3';
import {
  ACTIVE_STATUSES,
  GRANT_MODES,
  ITEM_QUALITIES,
  SHAPE_TYPES,
  type ActiveStatus,
} from '@/lib/labels';
import { inGeorgia, OUTSIDE_GEORGIA_ERROR, parsePolygonJson } from '@/lib/location-json';
import type { ActionState } from '@/types/action';

// No auth: the admin runs on the owner's machine. Mostly create-only; the exceptions are
// group membership, an item's trade settings and the loot on/off switch. Form actions take
// the (previous state, form data) pair useActionState hands them and return a Georgian
// message on failure, which the form prints.

const ALIAS_EXISTS_ERROR = 'ასეთი alias უკვე არსებობს';

const ICON_FOLDER = 'items';
const ICON_MAX_BYTES = 2 * 1024 * 1024;
const ICON_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

const aliasField = z
  .string()
  .trim()
  .min(1, 'Alias სავალდებულოა')
  .max(50, 'Alias მაქსიმუმ 50 სიმბოლოა')
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Alias: მხოლოდ პატარა ლათინური ასოები, ციფრები და ტირე');

const optionalInt = z.preprocess(emptyToUndefined, z.coerce.number().int().optional());

const sortOrderField = z.preprocess(
  (v) => emptyToUndefined(v) ?? 10,
  z.coerce.number({ error: 'რიგი უნდა იყოს მთელი რიცხვი' }).int('რიგი უნდა იყოს მთელი რიცხვი')
);

const idList = (message: string) =>
  z.array(z.coerce.number({ error: message }).int(message).positive(message));

// ---------------------------------------------------------------------------------------
// Categories and types

const categorySchema = z.object({
  alias: aliasField,
  name: nameField(100),
  sortOrder: sortOrderField,
});

export async function createCategory(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = categorySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(firstError(parsed.error));

  const { alias, name, sortOrder } = parsed.data;
  try {
    await withSequenceRepair('item_categories', () =>
      query(`insert into item_categories (alias, name, sort_order) values ($1, $2, $3)`, [alias, name, sortOrder])
    );
  } catch (err) {
    return dbFailure(err, { item_categories_alias_key: ALIAS_EXISTS_ERROR });
  }

  refresh();
  return DONE;
}

const typeSchema = z.object({
  alias: aliasField,
  name: nameField(100),
  categoryId: requiredInt('აირჩიე კატეგორია'),
});

export async function createType(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = typeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(firstError(parsed.error));

  const { alias, name, categoryId } = parsed.data;
  try {
    await withSequenceRepair('item_types', () =>
      query(`insert into item_types (alias, name, category_id) values ($1, $2, $3)`, [alias, name, categoryId])
    );
  } catch (err) {
    return dbFailure(err, { item_types_alias_key: ALIAS_EXISTS_ERROR });
  }

  refresh();
  return DONE;
}

// ---------------------------------------------------------------------------------------
// Items

const LIMIT_ERROR = 'ლიმიტი უნდა იყოს მთელი რიცხვი, 1 ან მეტი';

// An item's trade settings, shared by the create form and the edit one. A blank limit means
// no limit. Places are kept even while the item is not tradable, so switching it off and on
// again loses nothing.
const tradeSettingsShape = {
  tradable: z.preprocess((v) => v === 'on', z.boolean()),
  lifetimeLimit: z.preprocess(
    emptyToUndefined,
    z.coerce.number({ error: LIMIT_ERROR }).int(LIMIT_ERROR).min(1, LIMIT_ERROR).optional()
  ),
  characterIds: idList('აირჩიე პერსონაჟი'),
};

/** The form as the schemas want it: single values plus the multi-select's list. */
function tradeFormFields(formData: FormData) {
  return { ...Object.fromEntries(formData), characterIds: formIds(formData, 'characterIds') };
}

/** Replaces an item's "where to trade" list, keeping the order the ids arrive in. */
async function saveTradeHints(client: PoolClient, itemId: number, characterIds: number[]) {
  await client.query(`delete from item_trade_hints where item_id = $1`, [itemId]);
  await client.query(
    `insert into item_trade_hints (item_id, character_id, sort_order)
     select $1, c.id, c.ord from unnest($2::bigint[]) with ordinality as c(id, ord)`,
    [itemId, characterIds]
  );
}

const itemSchema = z.object({
  ...tradeSettingsShape,
  alias: aliasField,
  name: nameField(100),
  description: z
    .string()
    .trim()
    .max(1000, 'აღწერა მაქსიმუმ 1000 სიმბოლოა')
    .transform((v) => v || null),
  quality: z.enum(ITEM_QUALITIES, { error: 'აირჩიე ხარისხი' }),
  typeId: optionalInt,
  stackable: z.preprocess((v) => v === 'on', z.boolean()),
  status: z.enum(ACTIVE_STATUSES, { error: 'აირჩიე სტატუსი' }),
  sortOrder: sortOrderField,
});

// The icon keeps the name it was uploaded with (church-candle.png), tidied to lower-case
// latin, so the object in the bucket is recognisable. The extension comes from the checked
// MIME type, not from whatever the file was called.
function iconKey(file: File, alias: string): string {
  const stem = file.name
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${ICON_FOLDER}/${stem || alias}.${ICON_EXTENSIONS[file.type]}`;
}

class IconExistsError extends Error {}

export async function createItem(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = itemSchema.safeParse(tradeFormFields(formData));
  if (!parsed.success) return fail(firstError(parsed.error));
  const item = parsed.data;

  const upload = formData.get('icon');
  const icon = upload instanceof File && upload.size > 0 ? upload : null;
  if (icon) {
    if (!(icon.type in ICON_EXTENSIONS)) return fail('სურათი უნდა იყოს PNG, JPG, WEBP ან SVG');
    if (icon.size > ICON_MAX_BYTES) return fail('სურათი მაქსიმუმ 2 MB უნდა იყოს');
  }

  const key = icon ? iconKey(icon, item.alias) : null;

  // The row is inserted first and committed only after the upload succeeds: a rejected
  // alias never leaves a file behind, and a failed upload never leaves an item without
  // the icon it was created with.
  const insertItem = () =>
    withTransaction(async (client) => {
      const inserted = await client.query<{ id: number }>(
        `insert into items (alias, name, description, icon_url, quality, type_id, stackable, status, sort_order,
                            tradable, lifetime_limit)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
        [
          item.alias,
          item.name,
          item.description,
          key ? publicUrl(key) : null,
          item.quality,
          item.typeId ?? null,
          item.stackable,
          item.status,
          item.sortOrder,
          item.tradable,
          item.lifetimeLimit ?? null,
        ]
      );
      await saveTradeHints(client, inserted.rows[0].id, item.characterIds);

      if (icon && key) {
        const stored = await putNewObject(key, Buffer.from(await icon.arrayBuffer()), icon.type);
        if (!stored) throw new IconExistsError();
      }
    });

  try {
    await withSequenceRepair('items', insertItem);
  } catch (err) {
    if (err instanceof IconExistsError) {
      return fail('ამ სახელით სურათი უკვე არსებობს, გადაარქვი ფაილს სახელი');
    }
    return dbFailure(err, { items_alias_key: ALIAS_EXISTS_ERROR });
  }

  refresh();
  return DONE;
}

const tradeSettingsSchema = z.object({
  ...tradeSettingsShape,
  itemId: requiredInt('აირჩიე ნივთი'),
});

/**
 * Changes whether an item is tradable, its per-user lifetime limit and where the bag says to
 * take it. A lower limit takes nothing from anyone; it only stops further grants.
 */
export async function updateItemTradeSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = tradeSettingsSchema.safeParse(tradeFormFields(formData));
  if (!parsed.success) return fail(firstError(parsed.error));
  const { itemId, tradable, lifetimeLimit, characterIds } = parsed.data;

  try {
    const found = await withTransaction(async (client) => {
      const updated = await client.query(`update items set tradable = $2, lifetime_limit = $3 where id = $1`, [
        itemId,
        tradable,
        lifetimeLimit ?? null,
      ]);
      if (updated.rowCount === 0) return false;
      await saveTradeHints(client, itemId, characterIds);
      return true;
    });
    if (!found) return fail('ნივთი ვერ მოიძებნა');
  } catch (err) {
    // includes 23503: a picked character was removed from the database in the meantime
    return dbFailure(err);
  }

  refresh();
  return DONE;
}

// ---------------------------------------------------------------------------------------
// Item locations, their groups and the groups' items
//
// A location is only a shape. The loot belongs to a group, and a location hands out the loot of
// every active group it is a member of — so one location can sit in several groups (its own
// items plus the items it shares with its neighbours) and one group can span many locations.

const locationBaseSchema = z.object({
  name: nameField(120),
  status: z.enum(ACTIVE_STATUSES, { error: 'აირჩიე სტატუსი' }),
  shapeType: z.enum(SHAPE_TYPES, { error: 'აირჩიე ფორმა' }),
});

const circleSchema = z.object({
  latitude: z.coerce.number({ error: 'განედი არასწორია' }),
  longitude: z.coerce.number({ error: 'გრძედი არასწორია' }),
  radiusM: z.coerce
    .number({ error: 'რადიუსი არასწორია' })
    .int('რადიუსი უნდა იყოს მთელი რიცხვი')
    .min(1, 'რადიუსი უნდა იყოს 1 მეტრზე მეტი'),
});

const INSERT_POLYGON_LOCATION = `insert into item_locations (name, shape_type, polygon, status)
  values ($1, 'polygon', $2::jsonb, $3) returning id`;
const INSERT_CIRCLE_LOCATION = `insert into item_locations (name, shape_type, latitude, longitude, radius_m, status)
  values ($1, 'circle', $2, $3, $4, $5) returning id`;

export async function createLocation(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const fields = Object.fromEntries(formData);
  const base = locationBaseSchema.safeParse(fields);
  if (!base.success) return fail(firstError(base.error));
  const { name, status, shapeType } = base.data;

  let statement: { text: string; params: unknown[] };

  if (shapeType === 'polygon') {
    const raw = String(fields.polygon ?? '').trim();
    if (!raw) return fail('ჩასვი მრავალკუთხედის JSON');

    const parsed = parsePolygonJson(raw);
    if (parsed.error !== undefined) return fail(parsed.error);

    // JSON.stringify gives the single-line form; the trigger derives the bounding box.
    statement = { text: INSERT_POLYGON_LOCATION, params: [name, JSON.stringify(parsed.ring), status] };
  } else {
    const circle = circleSchema.safeParse(fields);
    if (!circle.success) return fail(firstError(circle.error));
    if (!inGeorgia(circle.data.longitude, circle.data.latitude)) return fail(OUTSIDE_GEORGIA_ERROR);

    statement = {
      text: INSERT_CIRCLE_LOCATION,
      params: [name, circle.data.latitude, circle.data.longitude, circle.data.radiusM, status],
    };
  }

  // A location in no group would be saved and then never give anything, with nothing on
  // screen to say why — so it has to start in at least one.
  const ownGroup = formData.get('ownGroup') === 'on';
  const picked = idList('აირჩიე სწორი ჯგუფი').safeParse(formIds(formData, 'groupIds'));
  if (!picked.success) return fail(firstError(picked.error));
  if (!ownGroup && picked.data.length === 0) {
    return fail('აირჩიე ჯგუფი ან დატოვე ჩართული საკუთარი ჯგუფის შექმნა');
  }

  try {
    // One transaction: the location, its own group (if asked) and the memberships appear
    // together or not at all.
    await withSequenceRepair(['item_locations', 'item_location_groups'], () =>
      withTransaction(async (client) => {
        const location = await client.query<{ id: number }>(statement.text, statement.params);
        const locationId = location.rows[0].id;

        const memberOf = [...picked.data];
        if (ownGroup) {
          const group = await client.query<{ id: number }>(
            `insert into item_location_groups (name, status) values ($1, $2) returning id`,
            [name, status]
          );
          memberOf.push(group.rows[0].id);
        }

        await client.query(
          `insert into item_location_group_members (group_id, location_id)
           select g, $1 from unnest($2::int[]) as g
           on conflict do nothing`,
          [locationId, memberOf]
        );
      })
    );
  } catch (err) {
    // includes 23503: a picked group was removed from the database in the meantime
    return dbFailure(err);
  }

  refresh();
  return DONE;
}

const groupSchema = z.object({
  name: nameField(120),
  status: z.enum(ACTIVE_STATUSES, { error: 'აირჩიე სტატუსი' }),
});

export async function createLocationGroup(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = groupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(firstError(parsed.error));

  const { name, status } = parsed.data;
  try {
    await withSequenceRepair('item_location_groups', () =>
      query(`insert into item_location_groups (name, status) values ($1, $2)`, [name, status])
    );
  } catch (err) {
    return dbFailure(err);
  }

  refresh();
  return DONE;
}

const membershipSchema = z.object({
  groupId: requiredInt('აირჩიე ჯგუფი'),
  locationIds: idList('აირჩიე ლოკაცია').min(1, 'აირჩიე ლოკაცია'),
});

/** Puts one or more locations into a group. Already-members are skipped, not an error. */
export async function addLocationsToGroup(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = membershipSchema.safeParse({
    groupId: formData.get('groupId'),
    locationIds: formIds(formData, 'locationIds'),
  });
  if (!parsed.success) return fail(firstError(parsed.error));

  const { groupId, locationIds } = parsed.data;
  try {
    await query(
      `insert into item_location_group_members (group_id, location_id)
       select $1, l from unnest($2::int[]) as l
       on conflict do nothing`,
      [groupId, locationIds]
    );
  } catch (err) {
    return dbFailure(err);
  }

  refresh();
  return DONE;
}

/** Takes a location out of a group. The group, its loot and the location itself stay. */
export async function removeLocationFromGroup(locationId: number, groupId: number): Promise<ActionState> {
  if (!Number.isInteger(locationId) || !Number.isInteger(groupId)) return fail(GENERIC_ERROR);

  try {
    await query(`delete from item_location_group_members where group_id = $1 and location_id = $2`, [
      groupId,
      locationId,
    ]);
  } catch (err) {
    return dbFailure(err);
  }

  refresh();
  return DONE;
}

const locationItemSchema = z
  .object({
    groupId: requiredInt('აირჩიე ჯგუფი'),
    itemId: requiredInt('აირჩიე ნივთი'),
    grantMode: z.enum(GRANT_MODES, { error: 'აირჩიე რეჟიმი' }),
    probabilityPercent: optionalInt,
    sortOrder: sortOrderField,
  })
  .superRefine((value, ctx) => {
    // mandatory rows carry no chance, probability rows need one from 1 to 100 — the same
    // rule as the table's check constraint, said in words before the database says it in code.
    if (value.grantMode === 'probability') {
      const p = value.probabilityPercent;
      if (p === undefined || p < 1 || p > 100) {
        ctx.addIssue({ code: 'custom', message: 'ალბათობა უნდა იყოს 1-დან 100-მდე' });
      }
    }
  });

export async function createLocationItem(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = locationItemSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(firstError(parsed.error));

  const { groupId, itemId, grantMode, probabilityPercent, sortOrder } = parsed.data;
  try {
    await withSequenceRepair('item_location_items', () =>
      query(
        `insert into item_location_items (group_id, item_id, grant_mode, probability_percent, sort_order)
         values ($1, $2, $3, $4, $5)`,
        [groupId, itemId, grantMode, grantMode === 'probability' ? probabilityPercent : null, sortOrder]
      )
    );
  } catch (err) {
    return dbFailure(err, { item_location_items_group_item_unique: 'ეს ნივთი ამ ჯგუფში უკვე დამატებულია' });
  }

  refresh();
  return DONE;
}

/** Switches one loot row on or off. Off, it is never rolled; its chance and seasons stay. */
export async function setLocationItemStatus(locationItemId: number, status: ActiveStatus): Promise<ActionState> {
  if (!Number.isInteger(locationItemId) || !ACTIVE_STATUSES.includes(status)) return fail(GENERIC_ERROR);

  try {
    await query(`update item_location_items set status = $2 where id = $1`, [locationItemId, status]);
  } catch (err) {
    return dbFailure(err);
  }

  refresh();
  return DONE;
}
