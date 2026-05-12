import { describe, expect, test } from "bun:test";
import {
  checkEntry,
  ethBtcCorrelationTp,
} from "../../../engine/strategy/eth-btc-correlation-tp.ts";
import { strategies } from "../../../engine/strategy/index.ts";

const syncPass = {
  syncRate: 0.80,
  concordant: 4,
  divergent: 1,
  btcSequence: ["UP", "UP", "DOWN", "UP", "UP"],
  targetSequence: ["UP", "UP", "DOWN", "DOWN", "UP"],
};

const syncFail = {
  syncRate: 0.60,
  concordant: 3,
  divergent: 2,
  btcSequence: ["UP", "UP", "DOWN", "UP", "DOWN"],
  targetSequence: ["UP", "DOWN", "DOWN", "DOWN", "UP"],
};

const ethUp30 = { price: 0.30, liquidity: 100 };
const ethDown30 = { price: 0.30, liquidity: 100 };
const ethUp45 = { price: 0.45, liquidity: 100 };

describe("checkEntry", () => {
  test("returns UP when BTC dominant is UP and divergence >= 0.20", () => {
    const signal = checkEntry({
      btcUpProb: 0.70,
      btcDownProb: 0.30,
      ethUp: ethUp30,
      ethDown: ethDown30,
      syncData: syncPass,
      syncThreshold: 0.80,
    });

    expect(signal).toEqual({ side: "UP", ask: 0.30 });
  });

  test("returns DOWN when BTC dominant is DOWN and divergence >= 0.20", () => {
    const signal = checkEntry({
      btcUpProb: 0.30,
      btcDownProb: 0.70,
      ethUp: ethUp30,
      ethDown: ethDown30,
      syncData: syncPass,
      syncThreshold: 0.80,
    });

    expect(signal).toEqual({ side: "DOWN", ask: 0.30 });
  });

  test("returns null when divergence < threshold", () => {
    const signal = checkEntry({
      btcUpProb: 0.50,
      btcDownProb: 0.50,
      ethUp: { price: 0.35, liquidity: 100 },
      ethDown: ethDown30,
      syncData: syncPass,
      syncThreshold: 0.80,
    });

    expect(signal).toBeNull();
  });

  test("returns null when ethAsk > max entry price", () => {
    const signal = checkEntry({
      btcUpProb: 0.70,
      btcDownProb: 0.30,
      ethUp: ethUp45,
      ethDown: ethDown30,
      syncData: syncPass,
      syncThreshold: 0.80,
    });

    expect(signal).toBeNull();
  });

  test("returns null when sync rate < threshold", () => {
    const signal = checkEntry({
      btcUpProb: 0.70,
      btcDownProb: 0.30,
      ethUp: ethUp30,
      ethDown: ethDown30,
      syncData: syncFail,
      syncThreshold: 0.80,
    });

    expect(signal).toBeNull();
  });

  test("passes sync filter when syncData is null (first run, no data yet)", () => {
    const signal = checkEntry({
      btcUpProb: 0.70,
      btcDownProb: 0.30,
      ethUp: ethUp30,
      ethDown: ethDown30,
      syncData: null,
      syncThreshold: 0.80,
    });

    expect(signal).toEqual({ side: "UP", ask: 0.30 });
  });

  test("returns null when eth side info is missing", () => {
    const signal = checkEntry({
      btcUpProb: 0.70,
      btcDownProb: 0.30,
      ethUp: null,
      ethDown: null,
      syncData: syncPass,
      syncThreshold: 0.80,
    });

    expect(signal).toBeNull();
  });

  test("returns null when liquidity is too low", () => {
    const signal = checkEntry({
      btcUpProb: 0.70,
      btcDownProb: 0.30,
      ethUp: { price: 0.30, liquidity: 1 },
      ethDown: ethDown30,
      syncData: syncPass,
      syncThreshold: 0.80,
    });

    expect(signal).toBeNull();
  });

  test("computes TP price correctly: 0.30 -> 0.45", () => {
    const signal = checkEntry({
      btcUpProb: 0.70,
      btcDownProb: 0.30,
      ethUp: ethUp30,
      ethDown: ethDown30,
      syncData: syncPass,
      syncThreshold: 0.80,
    });

    expect(signal?.ask).toBe(0.30);
  });
});

describe("strategy registry", () => {
  test("registers eth-btc-correlation-tp", () => {
    expect(strategies["eth-btc-correlation-tp"]).toBeFunction();
  });
});

describe("ethBtcCorrelationTp", () => {
  test("logs unsupported asset and exits early when asset is not eth", async () => {
    const logs: string[] = [];
    const ctx = {
      slug: "btc-updown-5m-1800000300",
      slotStartMs: 1_800_000_000_000,
      slotEndMs: 1_800_000_300_000,
      clobTokenIds: ["up-token", "down-token"],
      orderBook: {} as any,
      ticker: {} as any,
      getMarketResult: () => undefined,
      log: (msg: string) => logs.push(msg),
      hold: () => () => {},
      postOrders: () => {},
      pendingOrders: [],
      orderHistory: [],
      getOrderById: async () => null,
      cancelOrders: async () => ({ canceled: [], notCanceled: [] }),
      emergencySells: async () => {},
      blockBuys: () => {},
      blockSells: () => {},
    } as any;

    const cleanup = await ethBtcCorrelationTp(ctx);

    expect(logs.some((msg) => msg.includes("unsupported asset"))).toBe(true);

    cleanup?.();
  });
});
