import type { Strategy } from "./types.ts";
import { assetFromSlug } from "./utils/correlation.ts";
import {
  fetchBTCProbabilities,
  computeSyncRate,
  type BTCProbs,
  type SyncData,
} from "./utils/correlation.ts";

const envNum = (k: string, d: number): number => {
  const r = process.env[k];
  if (r === undefined) return d;
  const p = parseFloat(r);
  return Number.isFinite(p) ? p : d;
};

const MIN_DIVERGENCE = envNum("ETH_BTC_CORR_MIN_DIVERGENCE", 0.18);
const SYNC_LOOKBACK = envNum("ETH_BTC_CORR_SYNC_LOOKBACK", 5);
const SYNC_THRESHOLD = envNum("ETH_BTC_CORR_SYNC_THRESHOLD", 0.65);
const MAX_ENTRY_PRICE = envNum("ETH_BTC_CORR_MAX_ENTRY_PRICE", 0.40);
const SHARES = envNum("ETH_BTC_CORR_SHARES", 10);
const STOP_SEC = envNum("ETH_BTC_CORR_STOP_SEC", 30);
const REFRESH_MS = envNum("ETH_BTC_CORR_REFRESH_MS", 1000);
const SYNC_REFRESH_MS = envNum("ETH_BTC_CORR_SYNC_REFRESH_MS", 60000);

type TpState = {
  hasEntered: boolean;
  position: {
    side: "UP" | "DOWN";
    tokenId: string;
    shares: number;
    entryPrice: number;
  } | null;
  tpFilled: boolean;
  release: (() => void) | null;
};

function tpPrice(entryPrice: number): number {
  return Math.round(entryPrice * 1.5 * 100) / 100;
}

export function checkEntry(params: {
  btcUpProb: number;
  btcDownProb: number;
  ethUp: { price: number; liquidity: number } | null;
  ethDown: { price: number; liquidity: number } | null;
  syncData: SyncData | null;
  syncThreshold: number;
}): { side: "UP" | "DOWN"; ask: number } | null {
  const { btcUpProb, btcDownProb, ethUp, ethDown, syncData, syncThreshold } =
    params;

  if (syncData && syncData.syncRate < syncThreshold) return null;

  const btcDominant = btcUpProb >= btcDownProb ? "UP" : "DOWN";
  const btcDominantProb = btcDominant === "UP" ? btcUpProb : btcDownProb;

  const ethInfo = btcDominant === "UP" ? ethUp : ethDown;
  if (!ethInfo) return null;

  const divergence = btcDominantProb - ethInfo.price;
  if (divergence < MIN_DIVERGENCE) return null;
  if (ethInfo.price > MAX_ENTRY_PRICE) return null;
  if (ethInfo.liquidity < ethInfo.price * SHARES) return null;

  return { side: btcDominant, ask: ethInfo.price };
}

export const ethBtcCorrelationTp: Strategy = async (ctx) => {
  const asset = assetFromSlug(ctx.slug);
  if (asset !== "eth") {
    ctx.log(
      `[eth-btc-correlation-tp] unsupported asset "${asset}" — requires MARKET_ASSET=eth`,
      "yellow",
    );
    return;
  }

  const state: TpState = {
    hasEntered: false,
    position: null,
    tpFilled: false,
    release: ctx.hold(),
  };

  let cachedBtc: BTCProbs | null = null;
  let cachedSync: SyncData | null = null;
  let lastBtcFetch = 0;
  let lastSyncRefresh = 0;

  const timers: ReturnType<typeof setTimeout>[] = [];

  ctx.log(
    `[eth-btc-correlation-tp] divergence >= $${MIN_DIVERGENCE.toFixed(2)}, max entry $${MAX_ENTRY_PRICE.toFixed(2)}, TP 1.5x, sync ${(SYNC_THRESHOLD * 100).toFixed(0)}%/${SYNC_LOOKBACK}w, stop ${STOP_SEC}s`,
    "dim",
  );

  const tickInterval = setInterval(() => {
    const remaining = Math.floor((ctx.slotEndMs - Date.now()) / 1000);

    if (remaining <= 0) {
      clearInterval(tickInterval);
      return;
    }

    if (remaining <= 5 && !state.hasEntered) {
      clearInterval(tickInterval);
      state.release?.();
      state.release = null;
      return;
    }

    if (state.hasEntered) return;

    const now = Date.now();

    if (now - lastBtcFetch >= REFRESH_MS) {
      lastBtcFetch = now;
      fetchBTCProbabilities(ctx.slotEndMs / 1000).then((p) => {
        cachedBtc = p;
      });
    }

    if (now - lastSyncRefresh >= SYNC_REFRESH_MS) {
      lastSyncRefresh = now;
      computeSyncRate("eth", SYNC_LOOKBACK).then((s) => {
        cachedSync = s;
        if (s) {
          ctx.setTelemetry({
            sync: {
              syncRate: s.syncRate,
              concordant: s.concordant,
              divergent: s.divergent,
            },
          });
          ctx.log(
            `[eth-btc-correlation-tp] sync rate ${(s.syncRate * 100).toFixed(0)}% (${s.concordant}c/${s.divergent}d)`,
            "dim",
          );
        }
      });
    }

    if (!cachedBtc) return;

    const btcDominant =
      cachedBtc.btcUpProb >= cachedBtc.btcDownProb ? "UP" : "DOWN";
    const btcDominantProb =
      btcDominant === "UP" ? cachedBtc.btcUpProb : cachedBtc.btcDownProb;
    const ethDominantInfo =
      btcDominant === "UP"
        ? ctx.orderBook.bestAskInfo("UP")
        : ctx.orderBook.bestAskInfo("DOWN");

    if (ethDominantInfo) {
      ctx.setTelemetry({
        signal: {
          baseAsset: "BTC",
          targetAsset: "ETH",
          side: btcDominant,
          basePrice: btcDominantProb,
          targetPrice: ethDominantInfo.price,
          difference: parseFloat(
            (btcDominantProb - ethDominantInfo.price).toFixed(4),
          ),
        },
      });
    }

    const signal = checkEntry({
      btcUpProb: cachedBtc.btcUpProb,
      btcDownProb: cachedBtc.btcDownProb,
      ethUp: ctx.orderBook.bestAskInfo("UP"),
      ethDown: ctx.orderBook.bestAskInfo("DOWN"),
      syncData: cachedSync,
      syncThreshold: SYNC_THRESHOLD,
    });

    if (!signal) return;

    state.hasEntered = true;
    clearInterval(tickInterval);

    const tokenId =
      signal.side === "UP" ? ctx.clobTokenIds[0] : ctx.clobTokenIds[1];
    const targetTp = tpPrice(signal.ask);

    ctx.log(
      `[eth-btc-correlation-tp] signal ${signal.side} @ ${signal.ask.toFixed(4)}, TP ${targetTp.toFixed(4)} (1.5x), div ${(btcDominantProb - signal.ask).toFixed(3)}`,
      "cyan",
    );

    ctx.postOrders([
      {
        req: { tokenId, action: "buy", price: signal.ask, shares: SHARES },
        expireAtMs: ctx.slotEndMs,
        onFilled(filledShares) {
          const actualEntry = signal.ask;
          const sellPrice = tpPrice(actualEntry);

          state.position = {
            side: signal.side,
            tokenId,
            shares: filledShares,
            entryPrice: actualEntry,
          };
          ctx.setTelemetry({
            position: {
              side: signal.side,
              shares: filledShares,
              entryPrice: actualEntry,
            },
          });

          ctx.log(
            `[eth-btc-correlation-tp] BUY ${signal.side} filled @ ${actualEntry.toFixed(4)} (${filledShares} shares)`,
            "green",
          );

          if (filledShares < 5) {
            ctx.log(
              `[eth-btc-correlation-tp] SELL skipped — filled shares (${filledShares}) below minimum of 5 — holding to end`,
              "yellow",
            );
            // No TP order, no release — hold through resolution
            return;
          }

          const buyCost = actualEntry * filledShares;
          const sellRevenue = sellPrice * filledShares;
          const tradePnl = parseFloat((sellRevenue - buyCost).toFixed(4));

          ctx.postOrders([
            {
              req: {
                tokenId,
                action: "sell",
                price: sellPrice,
                shares: filledShares,
              },
              expireAtMs: ctx.slotEndMs,
              onFilled() {
                state.tpFilled = true;
                state.position = null;
                ctx.setTelemetry({ position: null });
                ctx.log(
                  `[eth-btc-correlation-tp] SELL ${signal.side} @ ${sellPrice.toFixed(4)} filled — TP complete — PnL: ${tradePnl >= 0 ? "+" : ""}$${tradePnl.toFixed(2)}`,
                  "green",
                );
                state.release?.();
                state.release = null;
              },
              onExpired() {
                ctx.log(
                  `[eth-btc-correlation-tp] SELL ${signal.side} @ ${sellPrice.toFixed(4)} expired — emergency selling`,
                  "red",
                );
                const sellIds = ctx.pendingOrders
                  .filter((o) => o.action === "sell")
                  .map((o) => o.orderId);
                if (sellIds.length > 0) ctx.emergencySells(sellIds);
              },
              onFailed(reason) {
                ctx.log(
                  `[eth-btc-correlation-tp] SELL ${signal.side} @ ${sellPrice.toFixed(4)} failed (${reason})`,
                  "red",
                );
              },
            },
          ]);

          const emergencyMs = ctx.slotEndMs - STOP_SEC * 1000 - Date.now();
          if (emergencyMs > 0) {
            timers.push(
              setTimeout(() => {
                if (!state.tpFilled && state.position) {
                  ctx.log(
                    `[eth-btc-correlation-tp] ${STOP_SEC}s before end — emergency selling ${state.position.side}`,
                    "red",
                  );
                  const sellIds = ctx.pendingOrders
                    .filter((o) => o.action === "sell")
                    .map((o) => o.orderId);
                  if (sellIds.length > 0) ctx.emergencySells(sellIds);
                }
              }, emergencyMs),
            );
          }
        },
        onExpired() {
          ctx.log(
            `[eth-btc-correlation-tp] BUY ${signal.side} @ ${signal.ask.toFixed(4)} expired`,
            "yellow",
          );
          state.release?.();
          state.release = null;
        },
        onFailed(reason) {
          ctx.log(
            `[eth-btc-correlation-tp] BUY ${signal.side} @ ${signal.ask.toFixed(4)} failed (${reason})`,
            "red",
          );
          state.release?.();
          state.release = null;
        },
      },
    ]);
  }, 100);

  return () => {
    clearInterval(tickInterval);
    for (const t of timers) clearTimeout(t);
    state.release?.();
    state.release = null;
  };
};
