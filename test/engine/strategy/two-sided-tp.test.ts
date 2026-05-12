import { describe, expect, test } from "bun:test";
import { strategies } from "../../../engine/strategy/index.ts";

type PostedOrder = { action: string; price: number; shares: number; tokenId: string };

describe("two-sided-tp strategy", () => {
  test("registers two-sided-tp", () => {
    expect(strategies["two-sided-tp"]).toBeFunction();
  });

  test("places buy on UP and DOWN at configured entry price on start", async () => {
    const posted: PostedOrder[] = [];
    const ctx = {
      slug: "btc-updown-5m-1800000300",
      slotStartMs: 1_800_000_000_000,
      slotEndMs: 1_800_000_300_000,
      clobTokenIds: ["up-token", "down-token"],
      orderBook: {} as any,
      ticker: {} as any,
      getMarketResult: () => undefined,
      log: () => {},
      hold: () => () => {},
      postOrders: (orders: any[]) => {
        for (const o of orders) {
          posted.push({ action: o.req.action, price: o.req.price, shares: o.req.shares, tokenId: o.req.tokenId });
        }
      },
      pendingOrders: [],
      orderHistory: [],
      getOrderById: async () => null,
      cancelOrders: async () => ({ canceled: [], notCanceled: [] }),
      emergencySells: async () => {},
      blockBuys: () => {},
      blockSells: () => {},
    } as any;

    process.env.TWO_SIDED_TP_ENTRY_PRICE = "0.05";
    process.env.TWO_SIDED_TP_EXIT_PRICE = "0.08";
    process.env.TWO_SIDED_TP_SHARES = "10";

    const strategy = strategies["two-sided-tp"]!;
    const cleanup = await strategy(ctx);

    expect(posted).toHaveLength(2);
    expect(posted[0]!).toMatchObject({ tokenId: "up-token", action: "buy", price: 0.05, shares: 10 });
    expect(posted[1]!).toMatchObject({ tokenId: "down-token", action: "buy", price: 0.05, shares: 10 });

    cleanup?.();
    delete process.env.TWO_SIDED_TP_ENTRY_PRICE;
    delete process.env.TWO_SIDED_TP_EXIT_PRICE;
    delete process.env.TWO_SIDED_TP_SHARES;
  });

  test("places sell at exit price when UP buy fills", async () => {
    const posted: PostedOrder[] = [];
    const onFilledUp: ((shares: number) => void)[] = [];
    const ctx = {
      slug: "btc-updown-5m-1800000300",
      slotStartMs: 1_800_000_000_000,
      slotEndMs: 1_800_000_300_000,
      clobTokenIds: ["up-token", "down-token"],
      orderBook: {} as any,
      ticker: {} as any,
      getMarketResult: () => undefined,
      log: () => {},
      hold: () => () => {},
      postOrders: (orders: any[]) => {
        for (const o of orders) {
          posted.push({ action: o.req.action, price: o.req.price, shares: o.req.shares, tokenId: o.req.tokenId });
          if (o.req.action === "buy" && o.req.tokenId === "up-token" && o.onFilled) {
            onFilledUp.push(o.onFilled);
          }
        }
      },
      pendingOrders: [],
      orderHistory: [],
      getOrderById: async () => null,
      cancelOrders: async () => ({ canceled: [], notCanceled: [] }),
      emergencySells: async () => {},
      blockBuys: () => {},
      blockSells: () => {},
    } as any;

    process.env.TWO_SIDED_TP_ENTRY_PRICE = "0.05";
    process.env.TWO_SIDED_TP_EXIT_PRICE = "0.08";
    process.env.TWO_SIDED_TP_SHARES = "10";

    const strategy = strategies["two-sided-tp"]!;
    const cleanup = await strategy(ctx);
    expect(posted).toHaveLength(2);

    posted.length = 0;
    onFilledUp[0]!(5);

    expect(posted).toHaveLength(1);
    expect(posted[0]!).toMatchObject({ tokenId: "up-token", action: "sell", price: 0.08, shares: 5 });

    cleanup?.();
    delete process.env.TWO_SIDED_TP_ENTRY_PRICE;
    delete process.env.TWO_SIDED_TP_EXIT_PRICE;
    delete process.env.TWO_SIDED_TP_SHARES;
  });

  test("places sell at exit price when DOWN buy fills", async () => {
    const posted: PostedOrder[] = [];
    const onFilledDown: ((shares: number) => void)[] = [];
    const ctx = {
      slug: "btc-updown-5m-1800000300",
      slotStartMs: 1_800_000_000_000,
      slotEndMs: 1_800_000_300_000,
      clobTokenIds: ["up-token", "down-token"],
      orderBook: {} as any,
      ticker: {} as any,
      getMarketResult: () => undefined,
      log: () => {},
      hold: () => () => {},
      postOrders: (orders: any[]) => {
        for (const o of orders) {
          posted.push({ action: o.req.action, price: o.req.price, shares: o.req.shares, tokenId: o.req.tokenId });
          if (o.req.action === "buy" && o.req.tokenId === "down-token" && o.onFilled) {
            onFilledDown.push(o.onFilled);
          }
        }
      },
      pendingOrders: [],
      orderHistory: [],
      getOrderById: async () => null,
      cancelOrders: async () => ({ canceled: [], notCanceled: [] }),
      emergencySells: async () => {},
      blockBuys: () => {},
      blockSells: () => {},
    } as any;

    process.env.TWO_SIDED_TP_ENTRY_PRICE = "0.05";
    process.env.TWO_SIDED_TP_EXIT_PRICE = "0.08";
    process.env.TWO_SIDED_TP_SHARES = "10";

    const strategy = strategies["two-sided-tp"]!;
    const cleanup = await strategy(ctx);
    expect(posted).toHaveLength(2);

    posted.length = 0;
    onFilledDown[0]!(7);

    expect(posted).toHaveLength(1);
    expect(posted[0]!).toMatchObject({ tokenId: "down-token", action: "sell", price: 0.08, shares: 7 });

    cleanup?.();
    delete process.env.TWO_SIDED_TP_ENTRY_PRICE;
    delete process.env.TWO_SIDED_TP_EXIT_PRICE;
    delete process.env.TWO_SIDED_TP_SHARES;
  });

  test("uses default values when env vars are not set", async () => {
    delete process.env.TWO_SIDED_TP_ENTRY_PRICE;
    delete process.env.TWO_SIDED_TP_EXIT_PRICE;
    delete process.env.TWO_SIDED_TP_SHARES;

    const posted: Array<{ action: string; price: number; shares: number }> = [];
    const ctx = {
      slug: "btc-updown-5m-1800000300",
      slotStartMs: 1_800_000_000_000,
      slotEndMs: 1_800_000_300_000,
      clobTokenIds: ["up-token", "down-token"],
      orderBook: {} as any,
      ticker: {} as any,
      getMarketResult: () => undefined,
      log: () => {},
      hold: () => () => {},
      postOrders: (orders: any[]) => {
        for (const o of orders) posted.push({ action: o.req.action, price: o.req.price, shares: o.req.shares });
      },
      pendingOrders: [],
      orderHistory: [],
      getOrderById: async () => null,
      cancelOrders: async () => ({ canceled: [], notCanceled: [] }),
      emergencySells: async () => {},
      blockBuys: () => {},
      blockSells: () => {},
    } as any;

    const strategy = strategies["two-sided-tp"]!;
    const cleanup = await strategy(ctx);

    expect(posted).toHaveLength(2);
    expect(posted[0]!).toMatchObject({ action: "buy", price: 0.05, shares: 10 });
    expect(posted[1]!).toMatchObject({ action: "buy", price: 0.05, shares: 10 });

    cleanup?.();
  });
});
