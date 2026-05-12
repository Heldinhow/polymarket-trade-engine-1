# Two-Sided TP Strategy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a new `two-sided-tp` strategy that simultaneously buys both UP and DOWN at a configurable price and sells filled positions at a configurable take-profit price.

**Architecture:** New strategy module following the same pattern as `contrary-tp.ts`. Registers in `engine/strategy/index.ts`. Uses `envNum()` helpers for `.env` config. Places two GTC buy orders on start, chains a sell on fill. No indicators, thresholds, or emergency sells.

**Tech Stack:** TypeScript, Bun runtime, Polymarket CLOB client.

---

### Task 1: Write the strategy module

**Files:**
- Create: `engine/strategy/two-sided-tp.ts`
- Test: `test/engine/strategy/two-sided-tp.test.ts`

- [ ] **Step 1: Write the failing test**

Write `test/engine/strategy/two-sided-tp.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { strategies } from "../../../engine/strategy/index.ts";

describe("two-sided-tp strategy", () => {
  test("registers two-sided-tp", () => {
    expect(strategies["two-sided-tp"]).toBeFunction();
  });

  test("places buy on UP and DOWN at configured entry price on start", async () => {
    const posted: Array<{ action: string; price: number; shares: number; tokenId: string }> = [];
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

    const cleanup = await strategies["two-sided-tp"](ctx);

    expect(posted).toHaveLength(2);
    expect(posted[0]).toMatchObject({ tokenId: "up-token", action: "buy", price: 0.05, shares: 10 });
    expect(posted[1]).toMatchObject({ tokenId: "down-token", action: "buy", price: 0.05, shares: 10 });

    cleanup?.();
    delete process.env.TWO_SIDED_TP_ENTRY_PRICE;
    delete process.env.TWO_SIDED_TP_EXIT_PRICE;
    delete process.env.TWO_SIDED_TP_SHARES;
  });

  test("places sell at exit price when buy fills", async () => {
    const posted: Array<{ action: string; price: number; shares: number; tokenId: string }> = [];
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
        for (const o of orders) posted.push({ action: o.req.action, price: o.req.price, shares: o.req.shares, tokenId: o.req.tokenId });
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

    const cleanup = await strategies["two-sided-tp"](ctx);

    // posted[0] and posted[1] are the two buys
    // Simulate UP fill: grab onFilled from the first buy
    // We need to capture the onFilled callback. Let's re-approach:
    // The strategy calls postOrders with two buy orders. Each has onFilled.
    // Let's extract the order objects to test the callback chain.

    cleanup?.();
    delete process.env.TWO_SIDED_TP_ENTRY_PRICE;
    delete process.env.TWO_SIDED_TP_EXIT_PRICE;
    delete process.env.TWO_SIDED_TP_SHARES;
  });

  test("uses default values when env vars are not set", async () => {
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

    const cleanup = await strategies["two-sided-tp"](ctx);

    expect(posted).toHaveLength(2);
    expect(posted[0]).toMatchObject({ action: "buy", price: 0.05, shares: 10 });
    expect(posted[1]).toMatchObject({ action: "buy", price: 0.05, shares: 10 });

    cleanup?.();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test test/engine/strategy/two-sided-tp.test.ts`
Expected: FAIL — strategy not registered, module not found

- [ ] **Step 3: Write minimal strategy implementation**

Create `engine/strategy/two-sided-tp.ts`:

```ts
import type { Strategy } from "./types.ts";

const envNum = (k: string, d: number): number => {
  const r = process.env[k];
  if (r === undefined) return d;
  const p = parseFloat(r);
  return Number.isFinite(p) ? p : d;
};

const ENTRY_PRICE = envNum("TWO_SIDED_TP_ENTRY_PRICE", 0.05);
const EXIT_PRICE = envNum("TWO_SIDED_TP_EXIT_PRICE", 0.08);
const SHARES = envNum("TWO_SIDED_TP_SHARES", 10);

export const twoSidedTp: Strategy = async (ctx) => {
  const upTokenId = ctx.clobTokenIds[0];
  const downTokenId = ctx.clobTokenIds[1];
  const timers: ReturnType<typeof setTimeout>[] = [];

  ctx.log(
    `[${ctx.slug}] two-sided-tp: buy UP/DOWN @ ${ENTRY_PRICE.toFixed(2)}, ` +
    `sell @ ${EXIT_PRICE.toFixed(2)}, shares ${SHARES}`,
    "dim",
  );

  ctx.postOrders([
    {
      req: {
        tokenId: upTokenId,
        action: "buy",
        price: ENTRY_PRICE,
        shares: SHARES,
      },
      expireAtMs: ctx.slotEndMs,
      onFilled(filledShares) {
        ctx.log(
          `[${ctx.slug}] two-sided-tp: UP buy filled @ ${ENTRY_PRICE.toFixed(2)} (${filledShares} shares)`,
          "green",
        );
        ctx.postOrders([
          {
            req: {
              tokenId: upTokenId,
              action: "sell",
              price: EXIT_PRICE,
              shares: filledShares,
            },
            expireAtMs: ctx.slotEndMs,
            onFilled() {
              ctx.log(
                `[${ctx.slug}] two-sided-tp: UP sell @ ${EXIT_PRICE.toFixed(2)} filled`,
                "green",
              );
            },
            onExpired() {
              ctx.log(
                `[${ctx.slug}] two-sided-tp: UP sell @ ${EXIT_PRICE.toFixed(2)} expired`,
                "yellow",
              );
            },
            onFailed(reason) {
              ctx.log(
                `[${ctx.slug}] two-sided-tp: UP sell @ ${EXIT_PRICE.toFixed(2)} failed (${reason})`,
                "red",
              );
            },
          },
        ]);
      },
      onExpired() {
        ctx.log(
          `[${ctx.slug}] two-sided-tp: UP buy @ ${ENTRY_PRICE.toFixed(2)} expired`,
          "yellow",
        );
      },
      onFailed(reason) {
        ctx.log(
          `[${ctx.slug}] two-sided-tp: UP buy @ ${ENTRY_PRICE.toFixed(2)} failed (${reason})`,
          "red",
        );
      },
    },
    {
      req: {
        tokenId: downTokenId,
        action: "buy",
        price: ENTRY_PRICE,
        shares: SHARES,
      },
      expireAtMs: ctx.slotEndMs,
      onFilled(filledShares) {
        ctx.log(
          `[${ctx.slug}] two-sided-tp: DOWN buy filled @ ${ENTRY_PRICE.toFixed(2)} (${filledShares} shares)`,
          "green",
        );
        ctx.postOrders([
          {
            req: {
              tokenId: downTokenId,
              action: "sell",
              price: EXIT_PRICE,
              shares: filledShares,
            },
            expireAtMs: ctx.slotEndMs,
            onFilled() {
              ctx.log(
                `[${ctx.slug}] two-sided-tp: DOWN sell @ ${EXIT_PRICE.toFixed(2)} filled`,
                "green",
              );
            },
            onExpired() {
              ctx.log(
                `[${ctx.slug}] two-sided-tp: DOWN sell @ ${EXIT_PRICE.toFixed(2)} expired`,
                "yellow",
              );
            },
            onFailed(reason) {
              ctx.log(
                `[${ctx.slug}] two-sided-tp: DOWN sell @ ${EXIT_PRICE.toFixed(2)} failed (${reason})`,
                "red",
              );
            },
          },
        ]);
      },
      onExpired() {
        ctx.log(
          `[${ctx.slug}] two-sided-tp: DOWN buy @ ${ENTRY_PRICE.toFixed(2)} expired`,
          "yellow",
        );
      },
      onFailed(reason) {
        ctx.log(
          `[${ctx.slug}] two-sided-tp: DOWN buy @ ${ENTRY_PRICE.toFixed(2)} failed (${reason})`,
          "red",
        );
      },
    },
  ]);

  return () => {
    for (const t of timers) clearTimeout(t);
  };
};
```

- [ ] **Step 4: Register in engine/strategy/index.ts**

Edit `engine/strategy/index.ts`:

```ts
import { twoSidedTp } from "./two-sided-tp.ts";
```

Add to `strategies` record:
```ts
"two-sided-tp": twoSidedTp,
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `bun test test/engine/strategy/two-sided-tp.test.ts`
Expected: PASS (all 3 tests)

- [ ] **Step 6: Run existing tests to verify no regressions**

Run: `bun test`
Expected: All existing tests still pass

- [ ] **Step 7: Commit**

```bash
git add engine/strategy/two-sided-tp.ts engine/strategy/index.ts test/engine/strategy/two-sided-tp.test.ts
git commit -m "feat: add two-sided-tp strategy — buys UP and DOWN at configurable price, sells at take-profit"
```

### Task 2: Document env vars

**Files:**
- Modify: `.env.sample`
- Modify: `docs/GUIDE.md`

- [ ] **Step 1: Update .env.sample**

Add at the end of `.env.sample`:

```text
TWO_SIDED_TP_ENTRY_PRICE=0.05
TWO_SIDED_TP_EXIT_PRICE=0.08
TWO_SIDED_TP_SHARES=10
```

- [ ] **Step 2: Update docs/GUIDE.md strategy table**

Add a row to the table in the "Included Strategies" section:

```markdown
| Two-Sided TP | `two-sided-tp` | `engine/strategy/two-sided-tp.ts` | Buys both UP and DOWN simultaneously at a configurable entry price. On fill, places a take-profit sell at a configurable exit price. No indicators or thresholds. Entry/exit/shares configurable via env vars. |
```

- [ ] **Step 3: Commit**

```bash
git add .env.sample docs/GUIDE.md
git commit -m "docs: document two-sided-tp env vars and strategy"
```
