# ინვენტარი — curating items and item locations

Curated by hand. The standalone admin (`admin/`, port 3100) creates items, locations, groups,
group membership and a group's loot; anything beyond that (editing, disabling, seasons, deleting)
is SQL. Worked INSERTs for every case live in [`inventory-examples.sql`](./inventory-examples.sql).

## Locations and groups

A **location** is only a shape (a circle or one polygon). The **loot** — which items, in which
mode, at which chance, in which seasons — belongs to a **group**, and a location is attached to
any number of groups through `item_location_group_members`:

```
item_locations ──< item_location_group_members >── item_location_groups ──< item_location_items
 (the shape)                                          (a loot table)              └──< …_item_periods
```

- A post inside a location rolls the loot of **every active group** that location is in.
- A group spanning many locations is a loot table they share. A location in several groups gets
  the union: e.g. each church has its own group (its own items) and also belongs to an "all
  churches" group (the items they share).
- If two matched locations are in the same group, that group is rolled **once**.
- An item offered by several rolled groups is granted **once per find** — a stackable item goes
  up by one, not by the number of groups that list it. The same user never gets a unique item
  twice, whichever group it came from.
- A location in **no group matches posts and gives nothing**. The admin marks these in red.
- `item_location_groups.status = 'disabled'` switches that loot table off everywhere;
  `item_locations.status = 'disabled'` switches the spot off for all its groups. A location whose
  one group is disabled still gives the other group's loot.
- `item_locations.found_count` counts finds per location; for a group's loot it is credited to
  the lowest-id matched member location. The granted item's `user_items.source_details` carries
  `locationId` and `groupId`.

Hand-written SQL needs three rows for a new spot: the group, the location, and the membership
(see the first example in `inventory-examples.sql`).

## Drawing a polygon

There is no PostGIS in this database, so a polygon is stored as plain jsonb: **one closed
outer ring, `[[lng, lat], …]`**, longitude first (GeoJSON order). Holes and multi-part
polygons are not supported — use two locations and put them in the same group.

### geojson.io — the one to use

<https://geojson.io> — free, no account, works in the browser.

1. Open it and pan/zoom to the place.
2. Pick the **polygon** tool from the toolbar on the right and click each corner; click the
   first point again to close the shape.
3. The **JSON** panel on the right now shows a `FeatureCollection`. The part you need is
   `features[0].geometry.coordinates[0]` — the inner array of `[lng, lat]` pairs.
4. Paste that array straight into the `polygon` column:

   ```sql
   INSERT INTO item_locations (name, shape_type, polygon)
   VALUES ('ვაკის პარკი', 'polygon', '[[44.7264,41.7112], …]'::jsonb);
   ```

Do **not** paste the whole `FeatureCollection`, and do not include the extra `[ ]` wrapper
around the ring — the column holds the ring itself.

geojson.io also accepts a pasted GeoJSON on the right-hand side, so an existing shape can
be loaded back in to check or edit it.

### Other free options

| Tool | Good for | Catch |
| --- | --- | --- |
| [bboxfinder.com](http://bboxfinder.com) | quick rectangles | gives a bbox string, reorder to `[lng,lat]` pairs yourself |
| [Google My Maps](https://mymaps.google.com) | drawing with satellite imagery, saving drafts | exports KML/KMZ, needs converting to GeoJSON |
| [QGIS](https://qgis.org) | large or precise shapes, tracing OSM data | desktop install |
| [Overpass turbo](https://overpass-turbo.eu) | pulling an existing park/building outline out of OpenStreetMap | output needs simplifying; mind the ODbL attribution |

Keep rings modest — 5 to 30 points is plenty. Every point is tested in JS on the post
path, and a 500-point ring traced off OSM buys no accuracy the GPS can use.

### Circles are usually enough

For a monument, a square, a viewpoint, a circle is simpler and reads better:

```sql
INSERT INTO item_locations (name, shape_type, latitude, longitude, radius_m)
VALUES ('ნარიყალა', 'circle', 41.68830, 44.80900, 120);
```

Phone GPS is good to roughly 5–20 m in the open and much worse between buildings, so a
radius under ~50 m will feel broken to users standing in the right place.

## The bounding box is not yours to write

`min_lat` / `max_lat` / `min_lng` / `max_lng` are filled by the `item_locations_bbox`
trigger from whatever shape you supply, on every INSERT and on any UPDATE that touches the
shape. Writing them by hand is the one mistake that fails silently — the location just
never matches a post.

SQL filters on that indexed bbox; the app then re-tests the hit exactly (haversine for a
circle, ray-casting for a polygon) in `src/lib/itemLocations.ts`.

## Categories and types

`item_categories` → `item_types` → `items.type_id`. A type belongs to exactly one category
and an item points at a type, so **an item's category is reached through its type** and is
never set on the item itself. `type_id` is nullable — an item works before it is filed.

Both tables carry an `alias` (latin, permanent, the stable key) and a `name` (Georgian,
display only, safe to change). Only the category has `sort_order`, which will fix the order
of the planned inventory tabs; leave gaps (10, 20, 30) so a new category can be slotted in
without renumbering. Types are ordered by name where they need ordering.

The first rows are seeded by the migration: category `samosi` / სამოსი, type
`tavsaburavi` / თავსაბურავი. Everything after that goes in by hand.

Deleting a category that still has types is blocked (`ON DELETE RESTRICT`) — move the types
first. Deleting a type leaves its items unfiled rather than deleting them
(`ON DELETE SET NULL`).

## How a find resolves

When a post is published, `grantItemsForPost` runs inline — before the response goes back,
so the poster sees the find immediately. A zone can switch finding off altogether with
`zone_settings.items_enabled = false` (set by hand in SQL, default true; a guess follows the
zone of the post it guesses) — nothing is rolled there. It takes every location containing the photo's
coordinates, then every active group those locations belong to, and for each group:

- **every** `mandatory` row is won;
- each `probability` row is rolled **independently**, so one find can win several of them and
  one row's chance never affects another's.

The wins of all groups are merged by item (see *Locations and groups* above) and each item is
granted once.

Whether a repeat find gives anything is the **item's** property, not the location's — see
*Unique vs stackable* below. A location keeps giving to new finders forever (`max_finds`
exists but is not enforced).

Out-of-season entries are filtered out before any of that — see *Seasons* below — and so are
switched-off ones: `item_location_items.status = 'disabled'` stops one loot row while keeping
its chance and seasons. That is how to stop a drop; a 0% chance is rejected by the database.
The admin has the switch on `/groups`. It affects finds only, not a quest that rewards the item.

Each newly granted item then publishes `gspot:item:found`, which gspot-services turns into
the "შენს ინვენტარში მატებაა - …" notification and a resync of the `items_collected`
achievement (3 / 10 / 20 / 50 / 100 ნივთი).

## Items on a post

What a post found (or a quest run granted) is kept in `post_items` (`post_id`, `item_id`, `sort`) — a **reference**,
not a copy. `grantItemsForPost` writes it in the same request that grants the items, in one
statement, so the overlay is there the moment the author lands on their post. It is separate
from `user_items` on purpose: a stackable item has one `user_items` row per user, so that row
can only remember the *first* post that found it.

The name, description, quality and **icon URL are read from `items` every time a post is
served**. Swap an item's artwork or fix its name and every post that shows it changes with
it; there is nothing to update on the posts. A `disabled` item stays on the posts that found
it, like it stays in a bag. Deleting a post or a catalog row cascades.

Where it shows: stacked over the photo's bottom-left corner (the date stamp is bottom-right)
in the **home feed** and on the **post page**, on web and Android. Tapping the stack opens the
loot window — every item's details card at once. The other lists (zone, to-guess, profile,
shuffle) do not load it, and the API simply omits `items` there; it is also omitted, not
empty, on a post that found nothing. Everyone who can see the post sees its items.

Quest-completion posts show their items too, on the **first photo** (lifted above the
objective caption). There the rows are written by gspot-services, not the app:
`handleRewardsForZoneQuestCompleted` attaches whatever `applyRewardSpecs` actually granted to
the event's `postId` — so a unique item the user already held on a repeat run is not shown,
and the overlay appears a moment after the completion post, once the event is handled.

Posts that already existed were backfilled from `user_items.source_details.postId`
(found items) and `source_details.questId` (quest items, onto the user's earliest completion
post of that quest). A stackable item's later finds were never recorded against a post, so
those posts start without that item.

A location correction (`postLocationDisputes`) does not touch `post_items`, same as it leaves
the granted items in the bag.

## Items on an on-site guess

An on-site guess ("ადგილზე გამოცნობა") finds items too. The guess photo's own EXIF GPS — where
the guesser stood — is rolled against the item locations by the same code as a post photo
(`rollAndGrantItems` in `src/lib/itemLocations.ts`, reached through `grantItemsForGuess`), so
groups, seasons, unique vs stackable and `found_count` behave exactly as above. **How good the
guess was does not matter**; being there is what finds things. Only the on-site guess rolls —
the map-pin guess has no real-world position. A repeat call for a post the user already
guessed returns the earlier guess and rolls nothing.

The wins are kept in `comment_items` (`comment_id`, `item_id`, `sort`) — `post_items` for the
guess's comment, with the same rules: a reference read live from `items`, retired items stay
shown, deleting the post cascades. They show over the comment's photo thumbnail
(bottom-left, tap opens the loot window), web and Android. `getPostComments` attaches them as
`items`, omitted rather than empty. The guesser also sees them in the guess dialog right
after submitting (`foundItems` on the `photo-guess` response). `source_details` of the
granted item carries `postId` (the guessed post), `guessId`, `commentId`, `locationId`,
`groupId`; the `item:found` event names the guessed post, and its notification links to the
bag like any other.

**Farming guard.** Without a limit, stacking guesses at one item spot would pay out every
time. Each on-site guess records where it was made (`user_guess_locations`, one row per
guess). A guess inside the same small square as one of the user's own recent guesses **or
posts** rolls no loot — the guess itself is never refused, only its loot skipped. The window
and range are the post rule's (`project_settings.same_location_post_limit_minutes` /
`same_location_post_range_m`; 0 switches the guard off). It is a separate table from
`user_post_locations` so a guess never blocks the user's posts from that spot. The check runs
before the guess's own location is recorded, and fails open if the lookup breaks.

The guess coordinates come from the client (EXIF read on the device, or in the browser), the
same trust a post's photo gets — a crafted API call can claim any spot. The guard limits how
often that pays, not whether it is believed.

## Seasons

A loot entry can be limited to one or more windows, in `item_location_item_periods`.

The period hangs off the **loot entry** (a row of a group's loot), not the location: one spot
hands out a flower in spring and a snowman in winter, and those are two entries with two
different seasons. To take a whole loot table out of service instead, set
`item_location_groups.status = 'disabled'`; for a single spot, `item_locations.status`.

An entry with no period rows is available always. With them, it is available when **any**
of them covers today, so several rows give you several windows (spring *and* autumn).

| `kind` | columns | meaning |
| --- | --- | --- |
| `annual` | `start_month`/`start_day` → `end_month`/`end_day` | repeats every year, both ends inclusive; may wrap the year end (12-01 → 02-28 is December through February) |
| `range` | `starts_on` → `ends_on` | a one-off window between two dates, both inclusive |

`label` is a note for you (`'ზამთარი'`), never shown to users.

"Today" is the **Tbilisi** date, not the server's — a flowering season should follow the
local calendar wherever the app happens to run. A check constraint rejects a period that
mixes the two kinds' columns or leaves one half-filled.

## Unique vs stackable

`items.stackable` decides what a second grant of the same item does to the same user:

| `stackable` | second grant | slot |
| --- | --- | --- |
| `false` (default) | no-op while held — nothing granted, no notification | no number |
| `true` | `user_items.count` goes up by one | count printed bottom-right, WoW-style |

Either way there is only ever **one row per user+item**: a stack raises `count` rather than
adding a second slot, so the bag never shows the same item twice.

Use `false` for one-of-a-kind relics — a royal charter, a named artefact. Use `true` for
things it makes sense to accumulate: tokens, fragments, tickets, souvenirs. The count is
shown whenever the item is stackable, so a stackable item sitting at 1 still reads as
"this one stacks".

Flipping an existing item to `stackable = true` is safe: counts already held stay at 1 and
start rising on the next grant.

Note that the bag counter and the `items_collected` achievement both count **distinct
items**, not the sum of stacks — holding forty ჟეტონი is still one ნივთი collected.

## Lifetime limit and rows at 0

`items.lifetime_limit` caps how many of an item one user can **ever** receive, from any source:
null (default) is no cap, `1` is once in a lifetime, which is what a sponsor voucher wants. It
works for both kinds — a stackable item with a limit of 5 stops stacking at the fifth. Lowering
it takes nothing away, it only refuses further grants. A second campaign that should reach the
same people again needs a new item, or a higher limit.

To count that, a bag row outlives its last item. `user_items.count` may be **0**: the item is
gone from the bag (and from its counter) but the row stays, with `lifetime_count` holding
everything ever received. **Never delete such a row**, since the user could then receive the
item again. Take items away by lowering `count`; a database trigger raises `lifetime_count`
whenever `count` rises, so code and hand-written SQL both keep it right.

A grant onto an emptied row brings it back as newly acquired (fresh date and source), unless
the limit is reached. A unique item with no limit can therefore be earned again once it has
left the bag. The `items_collected` achievement counts emptied rows too, so it never goes down.

## Tradable items

`items.tradable = true` puts a badge on the item's bag slot and the line "შეიძლება გაცვლა" in
its details card. Optionally, `item_trade_hints` lists **where**, shown under that line as
"zone » character" in `sort_order`. The list is picked by hand (admin `/items`, or SQL) and is
never derived from what a character accepts; it is hidden while the item is not tradable, and
a hint into a zone that is not active is skipped. Only the bag shows any of this — loot
windows and reward tiles do not. Only a tradable item can be asked for in a character's offer;
see [`TRADING.md`](./TRADING.md). An item received that way has `source = 'trade'` when the row
was new or empty.

Items a waiting trade request has set aside stay in `count`; the bag marks them with a lock and
says how many (`reserved`, worked out from the pending requests, never stored).

## Items as quest and achievement rewards

The `rewards` jsonb on `zone_quests`, `achievements` and `achievement_milestones` takes a
new entry alongside the existing ones:

```json
{ "type": "item", "alias": "kolkhuri-cxeni" }
```

gspot-services grants it when the quest or achievement fires. No item notification is sent
on that path — the quest/achievement notification already went out. Quest **creation** in
the app still only accepts a `user-xp` reward, so item rewards are attached in SQL.

## Item icons

`icon_url` points at the uploads bucket, same as reward icons. SVG or PNG both work — web
renders it through `next/image`, the app through `RemoteImage`, which paints SVG with
`react-native-svg`. A row with no icon falls back to the backpack glyph
(`public/backpack.svg`), so an item is usable before its artwork exists.

Quality drives the slot border colour, WoW-style: common grey, uncommon green, rare blue,
epic purple, legendary orange (`ITEM_QUALITY_COLORS` in `src/types/item.ts`, mirrored in
`mobile/types/item.ts` — change both). Uncommon is a muted `#2ea043` rather than WoW's neon
`#1eff00`, which glares as a border and is unreadable as text on white.

## What the bag does not do

The inventory is **always newest-first** and has no sort control and no type filter — only
a name search. Category tabs are the planned way to slice it, and a second ordering would
only compete with them. If you add tabs later, `getInventoryForUser` is the one place that
needs a `category` parameter.
