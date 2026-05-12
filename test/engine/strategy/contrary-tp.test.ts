import { describe, expect, test } from "bun:test";
import sinon from "sinon";
import { contraryTp } from "../../../engine/strategy/contrary-tp.ts";
import { strategies } from "../../../engine/strategy/index.ts";
import type { StrategyContext } from "../../../engine/strategy/types.ts";

describe("contrary-tp entry logic", () => {
  test("registers contrary-tp", () => {
    expect(strategies["contrary-tp"]).toBeFunction();
  });

  test("logs when a 2c entry appears after the execution window is closed", async () => {
    const now = 1_800_000_000_000;
    const clock = sinon.useFakeTimers({
      now,
      toFake: [
        "Date",
        "setInterval",
        "clearInterval",
        "setTimeout",
        "clearTimeout",
      ],
      shouldClearNativeTimers: true,
    });

    const logs: string[] = [];
    const ctx = {
      slug: "btc-updown-5m-1800000300",
      slotStartMs: now - 275_000,
      slotEndMs: now + 25_000,
      clobTokenIds: ["up-token", "down-token"],
      orderBook: {
        bestAskInfo(side: "UP" | "DOWN") {
          if (side === "DOWN") return { price: 0.02, liquidity: 10 };
          return { price: 0.98, liquidity: 10 };
        },
      },
      ticker: { price: 10_000 },
      getMarketResult: () => ({ openPrice: 100 }),
      log: (msg: string) => logs.push(msg),
      hold: () => () => {},
      postOrders: () => {
        throw new Error("should not post an order outside the execution window");
      },
      pendingOrders: [],
      orderHistory: [],
      getOrderById: async () => null,
      cancelOrders: async () => ({ canceled: [], notCanceled: [] }),
      emergencySells: async () => {},
      blockBuys: () => {},
      blockSells: () => {},
    } as unknown as StrategyContext;

    try {
      const cleanup = await contraryTp(ctx);
      await clock.tickAsync(100);
      cleanup?.();
    } finally {
      clock.restore();
    }

    expect(logs.some((msg) => msg.includes("2c outside execution window"))).toBe(
      true,
    );
  });
});
