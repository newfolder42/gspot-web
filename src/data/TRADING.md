# გაცვლა — trading with characters

A zone character standing on the map exchanges items with users. An **automatic** offer moves
the items the moment the user taps the trade button (one exchange per tap, no second confirmation); a **manual** one files a request that an approver has to
accept, and may give something real the app only describes. Trading between users and
reputation are not built.

## Characters and places

A character is a zone's quest character (`zone_quest_characters`, created in the app with a
quest). It appears on the map through rows of `character_locations`: a point and `range_m`,
how close a user has to stand to trade with it there (default 30 m). A character may have any
number of places, several of them live at once.

Curate them in the admin (`admin/`, `/characters`) or in SQL:

```sql
INSERT INTO character_locations (character_id, name, latitude, longitude, range_m)
SELECT c.id, 'Dressup, რუსთაველი', 41.7010, 44.7950, 30
FROM zone_quest_characters c
JOIN zones z ON z.id = c.zone_id
WHERE z.slug = 'dressup' AND c.slug = 'dressup-character';
```

Switch a place off with `status = 'disabled'`.

## Schedules

`character_location_periods` says when the character is at a place. **No rows: always.** With
rows, it is there while **any** of them covers the current Tbilisi date and time. Within a row,
every filled column narrows it and a null one does not.

| columns | meaning |
| --- | --- |
| `starts_on`, `ends_on` | date window, both inclusive, either may be open |
| `weekdays` | ISO days, `1` Monday to `7` Sunday, e.g. `'{1,2,3,4,5}'` |
| `from_time`, `to_time` | daily hours, start inclusive, end exclusive; both or neither |

Hours that end before they start run past midnight: `22:00` to `02:00` on Friday includes
Saturday 01:00, and the row's dates and weekdays are judged by the day the window **opened**.
Until the end of the day is `to_time = '00:00'`.

```sql
-- Monday to Saturday, 10:00 to 20:00, for December
INSERT INTO character_location_periods (location_id, starts_on, ends_on, weekdays, from_time, to_time)
VALUES (1, '2026-12-01', '2026-12-31', '{1,2,3,4,5,6}', '10:00', '20:00');
```

Deleting a place's last row makes the character permanent there again. To hide it, disable the
place instead.

The rule lives in `src/lib/characterSchedule.ts`, copied to
`admin/lib/character-schedule.ts` — change both.

## Offers

A `trade_offers` row is one exchange a character will make; its `trade_offer_lines` say what the
user hands over (`side = 'cost'`) and receives (`side = 'reward'`), with a quantity per
exchange. Currencies go in `trade_offer_currency_lines`, the same way (see *Currencies* below).
Curate offers in the admin (`/offers`) or in SQL.

| column | meaning |
| --- | --- |
| `mode` | `auto` (default) or `manual` |
| `real_reward` | words describing something handed over outside the app; `manual` offers only, and then reward lines are optional |
| `real_cost` | the mirror of it: a real thing the user hands the approver in person (a bottle, say); `manual` offers only. The approver accepting the request is what confirms they received it |
| `xp_reward` | experience paid per exchange, 0 for none. An offer that pays it must have a per-user limit (a table check), since experience is farmable |
| `stock_total` | exchanges the character will make in all; null: no end |
| `stock_used` | exchanges made, kept by the trade itself |
| `per_user_limit`, `limit_period` | one user's cap per Tbilisi `day`, `week` (from Monday) or `lifetime` |
| `starts_on`, `ends_on` | Tbilisi dates the offer is open, both inclusive |
| `status` | `disabled` hides it |

An offer is **left out of the trade window without a word** when it has no cost, or neither a
reward line nor a real reward,
asks for an item that is not `tradable`, gives a disabled item, or gives more than one of a
non-stackable item. The admin refuses to create such an offer, but a later change to an item can
cause it.

Do not change the lines, mode or real reward of an offer that has been traded on: switch it off
and make a new one. The admin only lets you change its name, stock, limit, dates and order.

```sql
-- 3 rocks for 1 wood, at most 5 times a day
WITH o AS (
  INSERT INTO trade_offers (character_id, per_user_limit, limit_period)
  SELECT id, 5, 'day' FROM zone_quest_characters WHERE slug = 'stone-trader'
  RETURNING id
)
INSERT INTO trade_offer_lines (offer_id, side, item_id, quantity)
SELECT o.id, v.side, i.id, v.quantity
FROM o, (VALUES ('cost', 'rock', 3), ('reward', 'wood', 1)) AS v(side, alias, quantity)
JOIN items i ON i.alias = v.alias;
```

A voucher campaign is an item with `lifetime_limit = 1` and `tradable = true`, and a manual
offer with `stock_total = 100`, `real_reward` set and a limit of 1 per `lifetime`: any number of
users may hold the voucher, the first 100 to ask get it. The admin warns when holders outnumber
what is left.

## A trade

`executeTrade` (`src/lib/trades.ts`) checks everything again and moves the items in **one
transaction**:

1. one trade at a time per user (advisory lock), and a repeated `request_key` trades once;
2. the offer row is locked, so the last unit of stock goes to whoever asked first;
3. the user is an **active member** of the zone;
4. the place belongs to the character, is switched on and within schedule;
5. the location is not flagged as mocked (Android) and is within `range_m`;
6. stock, the user's limit, room for the rewards and the price are checked over locked bag rows
   (the rules are in `src/lib/tradeRules.ts`);
7. for an automatic offer: the `trades` row, the items out, the items in, and `stock_used`. For a
   manual one only the row, as `pending` (see *Requests* below).

An emptied bag row stays at `count = 0` (see [`INVENTORY.md`](./INVENTORY.md)). A reward obeys
the item's `lifetime_limit`; if it cannot all be received, nothing is traded. Experience is the
one thing that is not paid in the transaction: see *Currencies*.

`trades` keeps a copy of the terms, so an offer edited or deleted later does not rewrite it. It
also stores where the device said it was and the distance. After commit the web app publishes
`gspot:trade:completed`, and gspot-services recounts the `items_collected` achievement and pays
the experience.

Who may trade: the Android app, and the website in a **phone** browser (judged by the user
agent). A computer can only look. The position is believed as the device reports it; only
Android's own mocked-location flag is refused.

## Currencies

A **currency** is a row of `currencies` (`alias`, `name`, optional `icon_url`, `status`,
`sort_order`); ქულა (`kula`) is the first. Adding another is one row, in the admin
(`/currencies`) or SQL, and it can then be used in any offer. It is not an item: it is not
found, has no limits and never sits in the bag grid.

- **Balance:** `user_currencies (user_id, currency_id, amount)`, never below zero. A row spent
  down to 0 stays, so the bag keeps showing a currency the user once held.
- **Ledger:** `currency_transactions` records every change with the balance it left, tied to
  its trade. A trade moves a given currency once (a unique index).
- **In offers:** `trade_offer_currency_lines` has the same shape as the item lines (`side`,
  `amount` per exchange). A currency appears once in an offer. A disabled currency hides every
  offer that uses it, like a retired item.
- **Moving it:** inside the trade's own transaction, the same one that moves the items. A
  request waiting for approval sets its price aside the same way as items: the free balance is
  the balance less what live pending rows hold (`waitingCurrencyCte`), so there is no counter.
  An accepted request is carried out on its **stored terms**, which now hold the currencies.
- **Experience:** gspot-services pays `terms.xp × quantity` when it hears
  `gspot:trade:completed` (`handleXpForTradeCompleted`), so the level-up rules and the level 60
  cap apply as everywhere else. Looking in the XP log first makes a repeated event pay once. It
  arrives a moment after the trade, not with it.
- **Private:** a balance is returned only to its owner: in the bag (`wallet` of
  `GET /api/v1/inventory` and of the web bag) and as "you have" next to a price in the trade
  window. It is in no profile, feed, post or leaderboard.

Currency is earned **only by trading** — selling an item to a character (item cost, currency
reward) or handing over a real thing such as a plastic bottle (`manual`, `real_cost`, currency
reward). Quests do not pay it. Shapes the same model covers: items for currency and experience
(give Tetri to a character), currency for a real thing (`manual`, with `real_reward`), and a real
thing for currency (`manual`, with `real_cost`).

```sql
-- a manual offer: 40 ქულა for a voucher, at most one per person, 100 in all
WITH o AS (
  INSERT INTO trade_offers (character_id, mode, real_reward, stock_total, per_user_limit, limit_period)
  SELECT id, 'manual', '10 ლარიანი ვაუჩერი', 100, 1, 'lifetime'
  FROM zone_quest_characters WHERE slug = 'dressup-character'
  RETURNING id
)
INSERT INTO trade_offer_currency_lines (offer_id, side, currency_id, amount)
SELECT o.id, 'cost', c.id, 40 FROM o, currencies c WHERE c.alias = 'kula';
```

## Requests

A tap on a manual offer files a `trades` row with status `pending`, a four-digit `code` and
`expires_at` 48 hours on. **Nothing moves.** The price, the stock, the user's limit and room for
the rewards that it takes up are all counted from the live pending rows
(`src/lib/tradeSql.ts`), so there is no counter to keep: rejecting, cancelling or passing the
deadline frees everything by itself. The stock is held from the moment of asking, so approval
order cannot jump the queue.

| status | how it got there |
| --- | --- |
| `pending` | asked; shown with its code to the user and the approvers |
| `completed` | accepted: items out, rewards in, `stock_used` up |
| `rejected` | an approver said no, optionally with a reason |
| `cancelled` | the user withdrew it |
| `expired` | nobody decided in 48 hours; set by the gspot-services job every 5 minutes |

**Who may decide:** an active member of the zone who is its owner or admin, or is listed in
`character_approvers` (admin `/approvers`), and is never the one asking. Moderators are not
approvers unless listed. The user must still be an active member and still hold the price. An
accepted request is carried out on its **stored terms**: later edits to the offer, switching it
off or the character leaving the map change nothing. **There is no undo.** A real reward is
handed over by the approver; the app only records that the request was accepted.

Range, schedule and mocked location are checked when asking, not when deciding, and deciding
works on any device, a computer included.

Users see their trades at `/trades` (web) and the "გაცვლები" screen (app), approvers a second
tab there with search by code. Notifications: `trade-requested` to everyone who may decide,
`trade-approved`, `trade-rejected` and `trade-expired` to the user. Older app versions show them
as a generic new notification. No email is sent for them.

## Who sees what

The map is `/map` on web and the "რუკა" screen in the app, both signed-in only, backed by
`getMapCharacters` (`src/lib/characterMap.ts`; `GET /api/v1/map/characters` for the app). It
lists each place that is switched on, for characters of **active** zones that are **public**,
plus private zones the user is an active member of. Places outside their schedule are shown
too, dimmed, with when they next open and the week's hours (`?include=all`; a place whose
dates have run out is left out). Without that parameter the API lists only the places within
schedule, as app versions up to 0.15.1 expect. Both clients filter by "active now" and by
character, and ask again every minute. Trading still needs the character to be there.

The trade window (`getTradeWindow`; `GET /api/v1/map/characters/:id/trade`, `POST
/api/v1/trades`) can be opened from anywhere by anyone who sees the character; it says what
stands in the way of trading. The lists and decisions are `GET /api/v1/trades`, `POST
/api/v1/trades/:id/cancel` and `POST /api/v1/trades/:id/review`.

The post heatmap is unchanged at `/heatmap`; its menu entry is now "პოსტების რუკა".
