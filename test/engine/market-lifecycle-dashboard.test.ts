import { describe, expect, test, afterEach } from "bun:test";
import { FIXTURE_SLUG, FixtureRunner } from "./helpers/fixture-runner.ts";

describe("MarketLifecycle dashboard snapshot", () => {
  let runner: FixtureRunner;

  afterEach(() => runner.teardown());

  test("exposes strategy telemetry and pending order counts", async () => {
    runner = new FixtureRunner();

    await runner.setup(async (ctx) => {
      ctx.setTelemetry({
        signal: {
          baseAsset: "BTC",
          targetAsset: "ETH",
          side: "UP",
          basePrice: 0.6,
          targetPrice: 0.4,
          difference: 0.2,
        },
        sync: { syncRate: 0.8, concordant: 4, divergent: 1 },
      });

      ctx.postOrders([
        {
          req: { tokenId: ctx.clobTokenIds[0], action: "buy", price: 0.5, shares: 3 },
          expireAtMs: ctx.slotEndMs,
        },
      ]);
    });

    const snapshot = runner.lifecycle.dashboardSnapshot;

    expect(snapshot.slug).toBe(FIXTURE_SLUG);
    expect(snapshot.state).toBe("RUNNING");
    expect(snapshot.pendingBuyCount).toBe(1);
    expect(snapshot.pendingSellCount).toBe(0);
    expect(snapshot.telemetry?.signal?.difference).toBe(0.2);
    expect(snapshot.telemetry?.sync?.concordant).toBe(4);
  });
});
