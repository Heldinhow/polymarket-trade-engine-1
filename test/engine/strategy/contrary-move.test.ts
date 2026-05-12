import { describe, expect, test } from "bun:test";
import { getContraryEntrySignal } from "../../../engine/strategy/contrary-move.ts";
import { strategies } from "../../../engine/strategy/index.ts";

describe("getContraryEntrySignal", () => {
  test("returns DOWN for BTC when the gap is at least +$50 in the last 60s", () => {
    const signal = getContraryEntrySignal({
      asset: "btc",
      remaining: 60,
      gap: 50,
      up: { price: 0.94, liquidity: 100 },
      down: { price: 0.03, liquidity: 100 },
    });

    expect(signal).toEqual({
      side: "DOWN",
      ask: 0.03,
      gap: 50,
      threshold: 50,
      liquidity: 100,
    });
  });

  test("returns UP for ETH when the gap is at most -$2 in the last 60s", () => {
    const signal = getContraryEntrySignal({
      asset: "eth",
      remaining: 45,
      gap: -2,
      up: { price: 0.04, liquidity: 100 },
      down: { price: 0.93, liquidity: 100 },
    });

    expect(signal?.side).toBe("UP");
    expect(signal?.ask).toBe(0.04);
    expect(signal?.threshold).toBe(2);
  });

  test("does not return a signal before the final window", () => {
    const signal = getContraryEntrySignal({
      asset: "btc",
      remaining: 61,
      gap: 80,
      up: { price: 0.94, liquidity: 100 },
      down: { price: 0.03, liquidity: 100 },
    });

    expect(signal).toBeNull();
  });

  test("does not return a signal when the contrary ask is above 5c", () => {
    const signal = getContraryEntrySignal({
      asset: "btc",
      remaining: 30,
      gap: 80,
      up: { price: 0.92, liquidity: 100 },
      down: { price: 0.06, liquidity: 100 },
    });

    expect(signal).toBeNull();
  });

  test("raises the buy limit to 2c when the best ask is below the configured range", () => {
    const signal = getContraryEntrySignal({
      asset: "btc",
      remaining: 30,
      gap: 80,
      up: { price: 0.99, liquidity: 100 },
      down: { price: 0.01, liquidity: 100 },
    });

    expect(signal?.side).toBe("DOWN");
    expect(signal?.ask).toBe(0.02);
  });
});

describe("strategy registry", () => {
  test("registers contrary-move", () => {
    expect(strategies["contrary-move"]).toBeFunction();
  });
});
