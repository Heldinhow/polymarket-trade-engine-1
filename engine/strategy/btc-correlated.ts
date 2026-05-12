import type { Strategy, StrategyContext } from "./types.ts";
import { Env } from "../../utils/config.ts";
import {
  fetchBTCProbabilities,
  computeSyncRate,
  assetFromSlug,
  type BTCProbs,
  type SyncData,
} from "./utils/correlation.ts";

const _env = (k: string, d: string) =>
  (process.env as Record<string, string>)[k] ?? d;

const SYNC_THRESHOLD = parseFloat(_env("SYNC_THRESHOLD", "0.80"));
const DIVERGENCE_EARLY = parseFloat(_env("DIVERGENCE_EARLY", "0.15"));
const DIVERGENCE_LATE = parseFloat(_env("DIVERGENCE_LATE", "0.07"));
const DIVERGENCE_CUTOFF = parseFloat(_env("DIVERGENCE_CUTOFF", "250"));
const SYNC_REFRESH_MS = parseFloat(_env("SYNC_REFRESH_MS", "60000"));
const BTC_FETCH_MS = parseFloat(_env("BTC_FETCH_MS", "1000"));
const SHARES = 6;

type Position = {
  side: "UP" | "DOWN";
  tokenId: string;
  entryPrice: number;
  shares: number;
  stopLossPrice: number;
};

type CorrelatedState = {
  hasEntered: boolean;
  position: Position | null;
  stopLossFired: boolean;
};

class RSI {
  private _period: number;
  private _prev: number | null = null;
  private _avgGain: number | null = null;
  private _avgLoss: number | null = null;
  private _seedGains: number[] = [];
  private _seedLosses: number[] = [];
  private _value: number | null = null;

  constructor(period = 14) {
    this._period = period;
  }

  update(value: number): number | null {
    if (this._prev === null) {
      this._prev = value;
      return null;
    }
    const delta = value - this._prev;
    this._prev = value;
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    if (this._avgGain === null) {
      this._seedGains.push(gain);
      this._seedLosses.push(loss);
      if (this._seedGains.length >= this._period) {
        this._avgGain =
          this._seedGains.reduce((s, v) => s + v, 0) / this._period;
        this._avgLoss =
          this._seedLosses.reduce((s, v) => s + v, 0) / this._period;
        this._value = this._computeRsi(this._avgGain, this._avgLoss);
      }
      return this._value;
    }
    this._avgGain = (this._avgGain * (this._period - 1) + gain) / this._period;
    this._avgLoss =
      (this._avgLoss! * (this._period - 1) + loss) / this._period;
    this._value = this._computeRsi(this._avgGain, this._avgLoss!);
    return this._value;
  }

  get value(): number | null {
    return this._value;
  }

  private _computeRsi(avgGain: number, avgLoss: number): number {
    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    return 100 - 100 / (1 + rs);
  }
}

class ATR {
  private _period: number;
  private _prev: number | null = null;
  private _avgTr: number | null = null;
  private _seedTrs: number[] = [];
  private _value: number | null = null;

  constructor(period = 14) {
    this._period = period;
  }

  update(price: number): number | null {
    if (this._prev === null) {
      this._prev = price;
      return null;
    }
    const tr = Math.abs(price - this._prev);
    this._prev = price;
    if (this._avgTr === null) {
      this._seedTrs.push(tr);
      if (this._seedTrs.length >= this._period) {
        this._avgTr = this._seedTrs.reduce((s, v) => s + v, 0) / this._period;
        this._value = this._avgTr;
      }
      return this._value;
    }
    this._avgTr = (this._avgTr * (this._period - 1) + tr) / this._period;
    this._value = this._avgTr;
    return this._value;
  }

  get value(): number | null {
    return this._value;
  }

  gapSafety(gap: number): number | null {
    if (!this._value) return null;
    return Math.abs(gap) / this._value;
  }
}

class RTV {
  private _window: number;
  private _prices: number[] = [];
  private _value: number | null = null;

  constructor(window = 30) {
    this._window = window;
  }

  update(price: number): void {
    this._prices.push(price);
    if (this._prices.length > this._window + 1) {
      this._prices.shift();
    }
    if (this._prices.length < 3) {
      this._value = null;
      return;
    }
    let sum = 0;
    for (let i = 1; i < this._prices.length; i++) {
      sum += Math.abs(this._prices[i]! - this._prices[i - 1]!);
    }
    this._value = sum / (this._prices.length - 1);
  }

  get value(): number | null {
    return this._value;
  }
}

class Indicators {
  private _rsi = new RSI(14);
  private _atr = new ATR(14);
  private _rtv = new RTV(30);
  private _peakAbsGap = 0;
  private _lastUpdate = 0;

  tick(gap: number | null, price: number | undefined): void {
    const now = Date.now();
    if (now - this._lastUpdate < 1000) return;
    this._lastUpdate = now;
    if (gap !== null) {
      this._rsi.update(gap);
      if (this._atr.value !== null) {
        const absGap = Math.abs(gap);
        if (absGap > this._peakAbsGap) this._peakAbsGap = absGap;
      }
    }
    if (price !== undefined) {
      this._atr.update(price);
      this._rtv.update(price);
    }
  }

  get rsi(): number | null {
    return this._rsi.value;
  }

  get atr(): number | null {
    return this._atr.value;
  }

  get rtv(): number | null {
    return this._rtv.value;
  }

  peakGapRatio(gap: number): number | null {
    if (this._peakAbsGap === 0) return null;
    return Math.abs(gap) / this._peakAbsGap;
  }

  gapSafety(gap: number): number | null {
    if (!gap) return null;
    return this._atr.gapSafety(gap);
  }
}

type EntrySignal = {
  side: "UP" | "DOWN";
  ask: number;
  liquidity: number;
  btcDivergence: number;
  stopLossPrice: number;
};

function checkEntry(params: {
  remaining: number;
  signal: "UP" | "DOWN";
  btcDivergence: number;
  assetPrice: number;
  priceToBeat: number;
  up: { price: number; liquidity: number } | null;
  down: { price: number; liquidity: number } | null;
  rsi: number | null;
  atr: number | null;
  rtv: number | null;
  gapSafety: number | null;
  tickerDivergence: number | null;
  peakGapRatio: number | null;
}): EntrySignal | null {
  const { remaining, signal, up, down, atr, gapSafety, peakGapRatio } = params;

  if (remaining < 5) return null;

  if (
    remaining <= 90 &&
    atr &&
    atr <= 2 &&
    gapSafety &&
    gapSafety >= 40 &&
    (params.tickerDivergence ?? Infinity) <= 10 &&
    peakGapRatio &&
    peakGapRatio >= 0.75
  ) {
    const upCertain = up != null && up.price > 0.85;
    const downCertain = down != null && down.price > 0.85;

    if (
      (signal === "UP" && upCertain) ||
      (signal === "DOWN" && downCertain)
    ) {
      const side = signal;
      const info = (side === "UP" ? up : down)!;
      if (info.liquidity < 20) return null;

      return {
        side,
        ask: info.price,
        liquidity: info.liquidity,
        btcDivergence: params.btcDivergence,
        stopLossPrice: 0.48,
      };
    }
  }

  return null;
}

function placeEntry(
  ctx: StrategyContext,
  state: CorrelatedState,
  signal: EntrySignal,
): void {
  const tokenId =
    signal.side === "UP" ? ctx.clobTokenIds[0] : ctx.clobTokenIds[1];

  ctx.postOrders([
    {
      req: { tokenId, action: "buy", price: signal.ask, shares: SHARES },
      expireAtMs: ctx.slotEndMs,
      onFilled(filledShares) {
        state.position = {
          side: signal.side,
          tokenId,
          entryPrice: signal.ask,
          shares: filledShares,
          stopLossPrice: signal.stopLossPrice,
        };
        ctx.log(
          `[btc-correlated] BUY ${signal.side} filled @ ${signal.ask.toFixed(4)} (${filledShares} shares, div ${signal.btcDivergence.toFixed(3)})`,
          "green",
        );
      },
      onExpired() {
        ctx.log(
          `[btc-correlated] BUY ${signal.side} @ ${signal.ask.toFixed(4)} expired — resetting`,
          "yellow",
        );
        state.hasEntered = false;
      },
      onFailed(reason) {
        ctx.log(
          `[btc-correlated] BUY ${signal.side} @ ${signal.ask.toFixed(4)} failed (${reason}) — resetting`,
          "red",
        );
        state.hasEntered = false;
      },
    },
  ]);
}

function checkStopLoss(
  ctx: StrategyContext,
  state: CorrelatedState,
  remaining: number,
  gap: number | null,
  rsi: number | null,
): void {
  const pos = state.position;
  if (!pos) return;

  const bestAsk = ctx.orderBook.bestAskInfo(pos.side)?.price ?? null;
  const bestBid = ctx.orderBook.bestBidPrice(pos.side);

  const GAP_CONFIRM_THRESHOLD = 5;
  const gapConfirmsPosition =
    gap !== null &&
    ((pos.side === "UP" && gap > GAP_CONFIRM_THRESHOLD) ||
      (pos.side === "DOWN" && gap < -GAP_CONFIRM_THRESHOLD));
  const rsiConfirmsMomentum =
    rsi !== null && (pos.side === "UP" ? rsi >= 50 : rsi <= 50);

  const shouldSell =
    (remaining <= 80 &&
      remaining >= 20 &&
      bestAsk !== null &&
      bestAsk <= pos.stopLossPrice &&
      !gapConfirmsPosition &&
      !rsiConfirmsMomentum) ||
    (remaining < 20 &&
      bestAsk !== null &&
      bestAsk <= pos.stopLossPrice &&
      !gapConfirmsPosition);

  if (!shouldSell) return;

  state.stopLossFired = true;
  state.position = null;

  const sellPrice =
    bestBid !== null ? bestBid + 0.01 : pos.stopLossPrice - 0.01;

  ctx.log(
    `[btc-correlated] stop-loss triggered — SELL ${pos.side} @ ${sellPrice.toFixed(4)}`,
    "red",
  );

  ctx.postOrders([
    {
      req: {
        tokenId: pos.tokenId,
        action: "sell",
        price: sellPrice,
        shares: pos.shares,
      },
      expireAtMs: ctx.slotEndMs,
      onFilled() {
        ctx.log(
          `[btc-correlated] stop-loss SELL filled @ ${sellPrice.toFixed(4)}`,
          "green",
        );
      },
      onExpired() {
        ctx.log(
          `[btc-correlated] stop-loss SELL expired — emergency selling`,
          "red",
        );
        const sellIds = ctx.pendingOrders
          .filter((o) => o.action === "sell")
          .map((o) => o.orderId);
        if (sellIds.length > 0) ctx.emergencySells(sellIds);
      },
    },
  ]);
}

export const btcCorrelated: Strategy = async (ctx) => {
  if (Env.get("PROD")) {
    ctx.log(
      "[btc-correlated] This strategy is designed for simulation only. " +
        "Remove this guard and review the logic before using in production.",
      "red",
    );
    process.exit(1);
  }

  const releaseLock = ctx.hold();
  const state: CorrelatedState = {
    hasEntered: false,
    position: null,
    stopLossFired: false,
  };
  const indicators = new Indicators();

  let cachedBtc: BTCProbs | null = null;
  let cachedSync: SyncData | null = null;
  let lastBtcFetch = 0;
  let lastSyncRefresh = 0;

  const targetAsset = assetFromSlug(ctx.slug);

  const tickInterval = setInterval(() => {
    const remaining = Math.floor((ctx.slotEndMs - Date.now()) / 1000);

    if (remaining <= 0) {
      clearInterval(tickInterval);
      return;
    }

    if (remaining <= 5 && !state.position) {
      clearInterval(tickInterval);
      releaseLock();
      return;
    }

    const priceToBeat = ctx.getMarketResult()?.openPrice ?? null;
    if (!priceToBeat) return;

    const assetPrice = ctx.ticker.price;
    const gap = assetPrice !== undefined ? assetPrice - priceToBeat : null;

    indicators.tick(gap, assetPrice);

    const now = Date.now();

    if (now - lastBtcFetch >= BTC_FETCH_MS) {
      lastBtcFetch = now;
      fetchBTCProbabilities(ctx.slotEndMs / 1000).then((p) => {
        cachedBtc = p;
      });
    }

    if (now - lastSyncRefresh >= SYNC_REFRESH_MS) {
      lastSyncRefresh = now;
      computeSyncRate(targetAsset).then((s) => {
        cachedSync = s;
        if (s) {
          ctx.log(
            `[btc-correlated] sync rate ${(s.syncRate * 100).toFixed(0)}% (${s.concordant}c/${s.divergent}d)`,
            "dim",
          );
        }
      });
    }

    if (!cachedBtc) return;

    const targetUp = ctx.orderBook.bestAskInfo("UP");
    const targetDown = ctx.orderBook.bestAskInfo("DOWN");
    const targetUpProb = targetUp?.price ?? 0.5;
    const targetDownProb = targetDown?.price ?? 0.5;

    const btcDivergence = cachedBtc.btcUpProb - targetUpProb;
    const threshold =
      remaining > DIVERGENCE_CUTOFF ? DIVERGENCE_EARLY : DIVERGENCE_LATE;

    let signal: "UP" | "DOWN" | null = null;
    if (
      btcDivergence >= threshold &&
      cachedBtc.btcUpProb >= 0.5 &&
      targetUpProb >= 0.5
    ) {
      signal = "UP";
    } else if (
      btcDivergence <= -threshold &&
      cachedBtc.btcDownProb >= 0.5 &&
      targetDownProb >= 0.5
    ) {
      signal = "DOWN";
    }

    if (signal !== null) {
      ctx.log(
        `[btc-correlated] BTC ${(cachedBtc.btcUpProb * 100).toFixed(0)}/${(cachedBtc.btcDownProb * 100).toFixed(0)} ` +
          `${targetAsset.toUpperCase()} ${(targetUpProb * 100).toFixed(0)}/${(targetDownProb * 100).toFixed(0)} ` +
          `div ${btcDivergence >= 0 ? "+" : ""}${btcDivergence.toFixed(3)} ` +
          `rem ${remaining}s → ${signal}`,
        "cyan",
      );
    }

    if (signal && !state.hasEntered && assetPrice !== undefined) {
      if (cachedSync && cachedSync.syncRate < SYNC_THRESHOLD) return;

      const up = ctx.orderBook.bestAskInfo("UP");
      const down = ctx.orderBook.bestAskInfo("DOWN");

      const entrySignal = checkEntry({
        remaining,
        signal,
        btcDivergence,
        assetPrice,
        priceToBeat,
        up,
        down,
        rsi: indicators.rsi,
        atr: indicators.atr,
        rtv: indicators.rtv,
        gapSafety: gap !== null ? indicators.gapSafety(gap) : null,
        tickerDivergence: ctx.ticker.divergence,
        peakGapRatio: gap !== null ? indicators.peakGapRatio(gap) : null,
      });

      if (entrySignal) {
        state.hasEntered = true;
        ctx.log(
          `[btc-correlated] entry signal ${entrySignal.side} @ ${entrySignal.ask.toFixed(4)} ` +
            `(liq $${entrySignal.liquidity.toFixed(0)}, div ${btcDivergence.toFixed(3)})`,
          "cyan",
        );
        placeEntry(ctx, state, entrySignal);
      }
    }

    if (state.position && !state.stopLossFired) {
      checkStopLoss(ctx, state, remaining, gap, indicators.rsi);
    }
  }, 0);

  return () => {
    clearInterval(tickInterval);
  };
};
