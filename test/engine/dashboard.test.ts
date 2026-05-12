import { describe, expect, test } from "bun:test";
import { buildDashboardLines } from "../../engine/dashboard.ts";

describe("buildDashboardLines", () => {
  test("renders strategy, bankroll, PnL, BTC/ETH signal, sync, orders, and position", () => {
    const lines = buildDashboardLines({
      strategyName: "eth-btc-correlation-tp",
      prod: false,
      assetSymbol: "ETH",
      marketWindow: "5m",
      sessionPnl: 1.2,
      bankroll: { balance: 50, available: 42 },
      lifecycles: [
        {
          slug: "eth-updown-5m-1800000300",
          state: "RUNNING",
          remainingSecs: 134,
          pendingBuyCount: 1,
          pendingSellCount: 1,
          position: { side: "UP", shares: 10, entryPrice: 0.4 },
          telemetry: {
            signal: {
              baseAsset: "BTC",
              targetAsset: "ETH",
              side: "UP",
              basePrice: 0.6,
              targetPrice: 0.4,
              difference: 0.2,
            },
            sync: { syncRate: 0.8, concordant: 4, divergent: 1 },
          },
        },
      ],
    });

    expect(lines).toContain("Strategy      eth-btc-correlation-tp");
    expect(lines).toContain("Mode          SIM");
    expect(lines).toContain("Market        ETH 5m | eth-updown-5m-1800000300");
    expect(lines).toContain("State         RUNNING | remaining 02:14");
    expect(lines).toContain("Signal        BTC UP 0.60 / ETH UP 0.40 => +20c");
    expect(lines).toContain("Sync          80% (4 concordant / 1 divergent)");
    expect(lines).toContain("Bankroll      $50.00 total | $42.00 available");
    expect(lines).toContain("Session P&L   +$1.20");
    expect(lines).toContain("Orders        1 buy pending | 1 sell pending");
    expect(lines).toContain("Position      UP 10 shares @ 0.40");
  });

  test("renders placeholders when no lifecycle telemetry is available", () => {
    const lines = buildDashboardLines({
      strategyName: "simulation",
      prod: true,
      assetSymbol: "BTC",
      marketWindow: "5m",
      sessionPnl: 0,
      bankroll: null,
      lifecycles: [],
    });

    expect(lines).toContain("Mode          PROD");
    expect(lines).toContain("Market        BTC 5m | waiting");
    expect(lines).toContain("Signal        --");
    expect(lines).toContain("Sync          --");
    expect(lines).toContain("Bankroll      --");
  });

  test("renders negative session PnL with sign before the dollar amount", () => {
    const lines = buildDashboardLines({
      strategyName: "simulation",
      prod: false,
      assetSymbol: "BTC",
      marketWindow: "5m",
      sessionPnl: -1.25,
      bankroll: null,
      lifecycles: [],
    });

    expect(lines).toContain("Session P&L   -$1.25");
  });
});
