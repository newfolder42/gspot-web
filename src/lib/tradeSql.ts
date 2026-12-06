// SQL shared by the bag and by trading about requests that still wait. Strings only, so that
// neither of the two has to import the other.

/**
 * A request that still waits. Past its deadline it holds nothing back, whether or not the
 * expiry job has got to it yet.
 */
export const isLivePendingSql = (t: string) => `(${t}.status = 'pending' and ${t}.expires_at > now())`;

/**
 * A CTE named `waiting`: per side and item, how many units one user's live requests involve.
 * The `cost` side is set aside from the bag; the `reward` side is on its way into it.
 * `userParam` is the placeholder holding the user id.
 */
export const waitingUnitsCte = (userParam: string) => `waiting as (
  select x.side, (x.line->>'itemId')::int as item_id,
         sum((x.line->>'quantity')::int * t.quantity)::int as units
  from trades t
  cross join lateral (
    select 'cost' as side, c.value as line from jsonb_array_elements(t.terms->'costs') c
    union all
    select 'reward', r.value from jsonb_array_elements(t.terms->'rewards') r
  ) x
  where t.user_id = ${userParam} and ${isLivePendingSql('t')}
  group by x.side, 2
)`;

/**
 * A CTE named `waiting_currency`: per currency, how much one user's live requests set aside.
 * Only the cost side matters, since a currency reward has no room to run out of.
 * `userParam` is the placeholder holding the user id.
 */
export const waitingCurrencyCte = (userParam: string) => `waiting_currency as (
  select (x.line->>'currencyId')::int as currency_id,
         sum((x.line->>'amount')::bigint * t.quantity)::bigint as units
  from trades t
  cross join lateral jsonb_array_elements(t.terms->'currencies'->'costs') as x(line)
  where t.user_id = ${userParam} and ${isLivePendingSql('t')}
  group by 1
)`;
