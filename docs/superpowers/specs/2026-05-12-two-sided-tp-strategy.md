# Two-Sided TP Strategy

## Summary

New engine strategy that simultaneously buys both UP and DOWN tokens at a configurable entry price (`TWO_SIDED_TP_ENTRY_PRICE`), and automatically places a take-profit sell at a configurable exit price (`TWO_SIDED_TP_EXIT_PRICE`) on whichever side fills first. Shares per order are configurable via `TWO_SIDED_TP_SHARES`. Designed purely for market making / reversal — no gap thresholds, no indicators, no emergency sells.

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `TWO_SIDED_TP_ENTRY_PRICE` | `0.05` | Buy price for both UP and DOWN |
| `TWO_SIDED_TP_EXIT_PRICE` | `0.08` | Sell take-profit price |
| `TWO_SIDED_TP_SHARES` | `10` | Shares per order |

All are loaded via `envNum()` from `process.env` with sensible defaults.

## Behavior

1. On strategy invocation, place two GTC buy orders simultaneously:
   - UP side at `TWO_SIDED_TP_ENTRY_PRICE` for `TWO_SIDED_TP_SHARES` shares
   - DOWN side at `TWO_SIDED_TP_ENTRY_PRICE` for `TWO_SIDED_TP_SHARES` shares
2. Both orders expire at `slotEndMs` (end of market).
3. When a buy fills → place a sell for the filled amount in the same token at `TWO_SIDED_TP_EXIT_PRICE`.
4. No emergency sells. If the sell doesn't fill by market end, the position resolves normally.
5. No indicators, no thresholds, no holds — purely fire-and-forget.

## Strategy Lifecycle

- INIT → strategy called → RUNNING (no hold needed since orders are placed immediately).
- Orders sit on the book. Fills arrive via user channel → callback chains sell.
- When no orders remain and no sell pending → lifecycle stops.
- Since `_hasUnfilledPositions()` returns true if a buy filled but sell hasn't, the lifecycle stays RUNNING until the sell clears.

## Files

- `engine/strategy/two-sided-tp.ts` — new strategy
- `engine/strategy/index.ts` — register `two-sided-tp`
- `.env.sample` — document vars
- `docs/GUIDE.md` — add strategy to table
- `test/engine/strategy/two-sided-tp.test.ts` — tests

## Tests

- Strategy registers in `strategies` record
- Places buy on UP and DOWN at configured price
- On buy fill → places sell on same token at exit price
- Uses defaults when env vars not set
- Clears timers on cleanup
