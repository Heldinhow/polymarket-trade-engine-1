import type { Strategy, StrategyContext } from "./types.ts";
import { assetFromSlug } from "./utils/correlation.ts";

type Asset = string;

const envNum = (k: string, d: number): number => {
  const r = process.env[k];
  if (r === undefined) return d;
  const p = parseFloat(r);
  return Number.isFinite(p) ? p : d;
};

const BTC_THRESHOLD = envNum("CONTRARY_TP_BTC_THRESHOLD", 50);
const ETH_THRESHOLD = envNum("CONTRARY_TP_ETH_THRESHOLD", 2);
const FALLBACK_THRESHOLD = envNum("CONTRARY_TP_THRESHOLD", -1);
const STOP_SEC = envNum("CONTRARY_TP_STOP_SEC", 30);
const BUY_PRICE = envNum("CONTRARY_TP_BUY_PRICE", 0.02);
const BUY_PRICE_CENTS = `${Number((BUY_PRICE * 100).toFixed(4))}c`;
const SELL_PRICE = envNum("CONTRARY_TP_SELL_PRICE", 0.05);
const SHARES = envNum("CONTRARY_TP_SHARES", 10);

function thresholdForAsset(asset: Asset): number | null {
  if (asset === "btc") return BTC_THRESHOLD;
  if (asset === "eth") return ETH_THRESHOLD;
  if (FALLBACK_THRESHOLD >= 0) return FALLBACK_THRESHOLD;
  return null;
}

function checkEntry(params: {
  asset: Asset;
  gap: number;
  up: { price: number; liquidity: number } | null;
  down: { price: number; liquidity: number } | null;
}): { side: "UP" | "DOWN"; gap: number; threshold: number } | null {
  const threshold = thresholdForAsset(params.asset);
  if (threshold === null) return null;

  let side: "UP" | "DOWN" | null = null;
  let info: { price: number; liquidity: number } | null = null;

  if (params.gap >= threshold) {
    side = "DOWN";
    info = params.down;
  } else if (params.gap <= -threshold) {
    side = "UP";
    info = params.up;
  }

  if (!side || !info) return null;
  if (info.price > BUY_PRICE) return null;
  if (info.liquidity < BUY_PRICE * SHARES) return null;

  return { side, gap: params.gap, threshold };
}

type TpState = {
  hasEntered: boolean;
  position: { side: "UP" | "DOWN"; tokenId: string; shares: number } | null;
  tpFilled: boolean;
  release: (() => void) | null;
};

export const contraryTp: Strategy = async (ctx) => {
  const state: TpState = {
    hasEntered: false,
    position: null,
    tpFilled: false,
    release: ctx.hold(),
  };

  const asset = assetFromSlug(ctx.slug);
  const threshold = thresholdForAsset(asset);
  if (threshold === null) {
    ctx.log(
      `[${ctx.slug}] contrary-tp: unsupported asset "${asset}" (set CONTRARY_TP_THRESHOLD env var)`,
      "yellow",
    );
    state.release?.();
    state.release = null;
    return;
  }

  ctx.log(
    `[${ctx.slug}] contrary-tp: stop ${STOP_SEC}s before end, threshold $${threshold}, buy ${BUY_PRICE.toFixed(2)} -> sell ${SELL_PRICE.toFixed(2)}`,
    "dim",
  );

  const timers: ReturnType<typeof setTimeout>[] = [];

  const tickInterval = setInterval(() => {
    const remaining = Math.floor((ctx.slotEndMs - Date.now()) / 1000);

    if (remaining <= 0) {
      clearInterval(tickInterval);
      state.release?.();
      state.release = null;
      return;
    }

    if (remaining <= STOP_SEC && !state.hasEntered) {
      const priceToBeat = ctx.getMarketResult()?.openPrice ?? null;
      const currentPrice = ctx.ticker.price;
      if (priceToBeat && currentPrice !== undefined) {
        const gap = currentPrice - priceToBeat;
        const signal = checkEntry({
          asset,
          gap,
          up: ctx.orderBook.bestAskInfo("UP"),
          down: ctx.orderBook.bestAskInfo("DOWN"),
        });

        if (signal) {
          ctx.log(
            `[${ctx.slug}] contrary-tp: ${BUY_PRICE_CENTS} outside execution window (${remaining}s remaining <= stop ${STOP_SEC}s): ` +
              `would signal ${signal.side} (gap ${signal.gap >= 0 ? "+" : ""}${signal.gap.toFixed(2)}, threshold $${signal.threshold})`,
            "yellow",
          );
        }
      }
      clearInterval(tickInterval);
      state.release?.();
      state.release = null;
      return;
    }

    if (state.hasEntered) return;

    const priceToBeat = ctx.getMarketResult()?.openPrice ?? null;
    const currentPrice = ctx.ticker.price;
    if (!priceToBeat || currentPrice === undefined) return;

    const gap = currentPrice - priceToBeat;
    const signal = checkEntry({
      asset,
      gap,
      up: ctx.orderBook.bestAskInfo("UP"),
      down: ctx.orderBook.bestAskInfo("DOWN"),
    });

    if (!signal) return;

    state.hasEntered = true;
    clearInterval(tickInterval);

    const tokenId =
      signal.side === "UP" ? ctx.clobTokenIds[0] : ctx.clobTokenIds[1];

    ctx.log(
      `[${ctx.slug}] contrary-tp: signal ${signal.side} @ ${BUY_PRICE.toFixed(2)} (gap ${signal.gap >= 0 ? "+" : ""}${signal.gap.toFixed(2)}, threshold $${signal.threshold})`,
      "cyan",
    );

    ctx.postOrders([
      {
        req: { tokenId, action: "buy", price: BUY_PRICE, shares: SHARES },
        expireAtMs: ctx.slotEndMs,
        onFilled(filledShares) {
          state.position = {
            side: signal.side,
            tokenId,
            shares: filledShares,
          };
          ctx.log(
            `[${ctx.slug}] contrary-tp: BUY ${signal.side} filled @ ${BUY_PRICE.toFixed(2)} (${filledShares} shares)`,
            "green",
          );

          ctx.postOrders([
            {
              req: {
                tokenId,
                action: "sell",
                price: SELL_PRICE,
                shares: filledShares,
              },
              expireAtMs: ctx.slotEndMs,
              onFilled() {
                state.tpFilled = true;
                state.position = null;
                ctx.log(
                  `[${ctx.slug}] contrary-tp: SELL ${signal.side} @ ${SELL_PRICE.toFixed(2)} filled — TP complete`,
                  "green",
                );
                state.release?.();
                state.release = null;
              },
              onExpired() {
                ctx.log(
                  `[${ctx.slug}] contrary-tp: SELL ${signal.side} @ ${SELL_PRICE.toFixed(2)} expired — emergency selling`,
                  "red",
                );
                const sellIds = ctx.pendingOrders
                  .filter((o) => o.action === "sell")
                  .map((o) => o.orderId);
                if (sellIds.length > 0) ctx.emergencySells(sellIds);
              },
              onFailed(reason) {
                ctx.log(
                  `[${ctx.slug}] contrary-tp: SELL ${signal.side} @ ${SELL_PRICE.toFixed(2)} failed (${reason})`,
                  "red",
                );
              },
            },
          ]);

          const emergencyMs = ctx.slotEndMs - 30_000 - Date.now();
          if (emergencyMs > 0) {
            timers.push(
              setTimeout(() => {
                if (!state.tpFilled && state.position) {
                  ctx.log(
                    `[${ctx.slug}] contrary-tp: 30s before end — emergency selling ${state.position.side}`,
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
            `[${ctx.slug}] contrary-tp: BUY ${signal.side} @ ${BUY_PRICE.toFixed(2)} expired`,
            "yellow",
          );
          state.release?.();
          state.release = null;
        },
        onFailed(reason) {
          ctx.log(
            `[${ctx.slug}] contrary-tp: BUY ${signal.side} @ ${BUY_PRICE.toFixed(2)} failed (${reason})`,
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
