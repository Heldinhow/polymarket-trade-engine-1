# ETH-BTC Correlation TP Strategy

## Summary

New engine strategy that trades ETH 5-min up/down markets by detecting price divergence with the corresponding BTC market. When the dominant BTC direction significantly outpaces ETH in the same direction, the strategy buys ETH at a capped entry price and sells at 1.5x the actual entry price. A historical sync filter prevents entry when BTC and ETH have diverged directionally in recent resolved windows.

Only runs when `MARKET_ASSET=eth` and `MARKET_WINDOW=5m`.

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `ETH_BTC_CORR_MIN_DIVERGENCE` | `0.20` | Minimum BTC dominant - ETH same-direction ask to trigger entry |
| `ETH_BTC_CORR_SYNC_LOOKBACK` | `5` | Number of past resolved windows to check BTC/ETH sync |
| `ETH_BTC_CORR_SYNC_THRESHOLD` | `0.80` | Minimum fraction of concordant windows to allow entry (4/5) |
| `ETH_BTC_CORR_MAX_ENTRY_PRICE` | `0.40` | Maximum ask price allowed for entry |
| `ETH_BTC_CORR_SHARES` | `10` | Number of shares per entry order |
| `ETH_BTC_CORR_STOP_SEC` | `30` | Seconds before slot end to emergency sell if TP not filled |
| `ETH_BTC_CORR_REFRESH_MS` | `1000` | Polling interval for BTC probability cache |
| `ETH_BTC_CORR_SYNC_REFRESH_MS` | `60000` | Polling interval for sync rate refresh |

## Entry Logic

1. Determine BTC dominant direction: compare `btcUpProb` vs `btcDownProb`.
2. Fetch ETH same-direction ask from order book (`bestAskInfo(side)`).
3. Compute `divergence = btcDominantProb - ethAsk`.
4. Only enter if `divergence >= ETH_BTC_CORR_MIN_DIVERGENCE` (0.20).
5. Only enter if `ethAsk <= ETH_BTC_CORR_MAX_ENTRY_PRICE` (0.40).
6. Only enter if historical sync rate >= threshold (80%, i.e. 4/5 last resolved windows concordant).

## Take-Profit

- On buy fill: place sell at `Math.round(entryPrice * 1.5 * 100) / 100` (50% above entry, 2 decimal places).
- If sell not filled `ETH_BTC_CORR_STOP_SEC` (30s) before slot end: emergency sell via `ctx.emergencySells`.

## Sync Filter

Reuses `computeSyncRate()` from `engine/strategy/utils/correlation.ts` with `lookbackWindows = ETH_BTC_CORR_SYNC_LOOKBACK`.
Caches result and refreshes every `ETH_BTC_CORR_SYNC_REFRESH_MS`.

## Behavior

1. On strategy invocation, hold lifecycle and start tick interval (100ms).
2. Poll BTC probabilities every `ETH_BTC_CORR_REFRESH_MS`.
3. Refresh sync rate every `ETH_BTC_CORR_SYNC_REFRESH_MS`.
4. On each tick: check entry conditions. If met and not yet entered: place buy order.
5. On buy fill: place TP sell at 1.5x entry price.
6. If TP sell not filled 30s before end: emergency sell.
7. If remaining <= 5s without position: release hold, lifecycle completes.

## Files

- `engine/strategy/eth-btc-correlation-tp.ts` — new strategy
- `engine/strategy/index.ts` — register `eth-btc-correlation-tp`
- `.env.sample` — document vars
- `docs/GUIDE.md` — add strategy to table
- `test/engine/strategy/eth-btc-correlation-tp.test.ts` — tests

## Tests

- Strategy registers in `strategies` record
- Entry signal fires when divergence >= threshold and price <= max entry
- Entry blocked when divergence < threshold
- Entry blocked when sync rate < threshold
- Buy fill places TP sell at 1.5x entry
- Emergency sell fires 30s before end
- Cleanup clears interval
