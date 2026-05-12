import type { Strategy, StrategyContext } from "./types.ts";
import { assetFromSlug } from "./utils/correlation.ts";

type Asset = string;

export type ContrarySide = "UP" | "DOWN";

export type ContraryBookSide = {
  price: number;
  liquidity: number;
};

export type ContraryEntrySignal = {
  side: ContrarySide;
  ask: number;
  gap: number;
  threshold: number;
  liquidity: number;
};

type ContraryState = {
  hasEntered: boolean;
  release: (() => void) | null;
};

const envNumber = (key: string, fallback: number): number => {
  const raw = process.env[key];
  if (raw === undefined) return fallback;
  const parsed = parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const BTC_THRESHOLD = envNumber("CONTRARY_BTC_THRESHOLD", 50);
const ETH_THRESHOLD = envNumber("CONTRARY_ETH_THRESHOLD", 2);
const FALLBACK_THRESHOLD = envNumber("CONTRARY_THRESHOLD", -1);
const WINDOW_SEC = envNumber("CONTRARY_WINDOW_SEC", 60);
const MIN_PRICE = envNumber("CONTRARY_MIN_PRICE", 0.02);
const MAX_PRICE = envNumber("CONTRARY_MAX_PRICE", 0.05);
const SHARES = envNumber("CONTRARY_SHARES", 6);

function thresholdForAsset(asset: Asset): number | null {
  if (asset === "btc") return BTC_THRESHOLD;
  if (asset === "eth") return ETH_THRESHOLD;
  if (FALLBACK_THRESHOLD >= 0) return FALLBACK_THRESHOLD;
  return null;
  return null;
}

function roundPrice(price: number): number {
  return parseFloat(price.toFixed(4));
}

export function getContraryEntrySignal(params: {
  asset: Asset;
  remaining: number;
  gap: number;
  up: ContraryBookSide | null;
  down: ContraryBookSide | null;
}): ContraryEntrySignal | null {
  if (params.remaining > WINDOW_SEC || params.remaining <= 0) return null;

  const threshold = thresholdForAsset(params.asset);
  if (threshold === null) return null;

  let side: ContrarySide | null = null;
  let info: ContraryBookSide | null = null;

  if (params.gap >= threshold) {
    side = "DOWN";
    info = params.down;
  } else if (params.gap <= -threshold) {
    side = "UP";
    info = params.up;
  }

  if (!side || !info) return null;
  if (info.price > MAX_PRICE) return null;

  const ask = roundPrice(Math.max(info.price, MIN_PRICE));
  if (info.liquidity < ask * SHARES) return null;

  return {
    side,
    ask,
    gap: params.gap,
    threshold,
    liquidity: info.liquidity,
  };
}

function releaseState(state: ContraryState): void {
  state.release?.();
  state.release = null;
}

function placeEntry(
  ctx: StrategyContext,
  state: ContraryState,
  signal: ContraryEntrySignal,
): void {
  const tokenId =
    signal.side === "UP" ? ctx.clobTokenIds[0] : ctx.clobTokenIds[1];

  ctx.postOrders([
    {
      req: {
        tokenId,
        action: "buy",
        price: signal.ask,
        shares: SHARES,
      },
      expireAtMs: ctx.slotEndMs,
      onFilled(filledShares) {
        ctx.log(
          `[${ctx.slug}] contrary-move: BUY ${signal.side} filled @ ${signal.ask.toFixed(4)} ` +
            `(${filledShares} shares, gap ${signal.gap >= 0 ? "+" : ""}${signal.gap.toFixed(2)})`,
          "green",
        );
        releaseState(state);
      },
      onExpired() {
        ctx.log(
          `[${ctx.slug}] contrary-move: BUY ${signal.side} @ ${signal.ask.toFixed(4)} expired`,
          "yellow",
        );
        releaseState(state);
      },
      onFailed(reason) {
        ctx.log(
          `[${ctx.slug}] contrary-move: BUY ${signal.side} @ ${signal.ask.toFixed(4)} failed (${reason})`,
          "red",
        );
        releaseState(state);
      },
    },
  ]);
}

export const contraryMove: Strategy = async (ctx) => {
  const state: ContraryState = {
    hasEntered: false,
    release: ctx.hold(),
  };

  const asset = assetFromSlug(ctx.slug);
  const threshold = thresholdForAsset(asset);
  if (threshold === null) {
    ctx.log(
      `[${ctx.slug}] contrary-move: unsupported asset "${asset}" (set CONTRARY_THRESHOLD env var)`,
      "yellow",
    );
    releaseState(state);
    return;
  }

  ctx.log(
    `[${ctx.slug}] contrary-move: waiting for last ${WINDOW_SEC}s, threshold $${threshold}, price ${MIN_PRICE.toFixed(2)}-${MAX_PRICE.toFixed(2)}`,
    "dim",
  );

  const tickInterval = setInterval(() => {
    const remaining = Math.floor((ctx.slotEndMs - Date.now()) / 1000);

    if (remaining <= 0) {
      clearInterval(tickInterval);
      releaseState(state);
      return;
    }

    if (remaining <= 5 && !state.hasEntered) {
      clearInterval(tickInterval);
      releaseState(state);
      return;
    }

    if (state.hasEntered) return;

    const priceToBeat = ctx.getMarketResult()?.openPrice ?? null;
    const currentPrice = ctx.ticker.price;
    if (!priceToBeat || currentPrice === undefined) return;

    const gap = currentPrice - priceToBeat;
    const signal = getContraryEntrySignal({
      asset,
      remaining,
      gap,
      up: ctx.orderBook.bestAskInfo("UP"),
      down: ctx.orderBook.bestAskInfo("DOWN"),
    });

    if (!signal) return;

    state.hasEntered = true;
    clearInterval(tickInterval);

    ctx.log(
      `[${ctx.slug}] contrary-move: signal ${signal.side} @ ${signal.ask.toFixed(4)} ` +
        `(gap ${signal.gap >= 0 ? "+" : ""}${signal.gap.toFixed(2)}, ` +
        `threshold $${signal.threshold}, liq $${signal.liquidity.toFixed(2)})`,
      "cyan",
    );
    placeEntry(ctx, state, signal);
  }, 100);

  return () => {
    clearInterval(tickInterval);
    releaseState(state);
  };
};
