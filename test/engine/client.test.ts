import { afterEach, describe, expect, test } from "bun:test";
import { PolymarketEarlyBirdClient } from "../../engine/client.ts";

const TEST_PRIVATE_KEY =
  "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const TEST_FUNDER = "0x1111111111111111111111111111111111111111";

const savedEnv = {
  PRIVATE_KEY: process.env.PRIVATE_KEY,
  POLY_FUNDER_ADDRESS: process.env.POLY_FUNDER_ADDRESS,
  BUILDER_KEY: process.env.BUILDER_KEY,
  BUILDER_SECRET: process.env.BUILDER_SECRET,
  BUILDER_PASSPHRASE: process.env.BUILDER_PASSPHRASE,
};

function setRequiredEnv() {
  process.env.PRIVATE_KEY = TEST_PRIVATE_KEY;
  process.env.POLY_FUNDER_ADDRESS = TEST_FUNDER;
  process.env.BUILDER_KEY = "builder-key";
  process.env.BUILDER_SECRET = "builder-secret";
  process.env.BUILDER_PASSPHRASE = "builder-passphrase";
}

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("PolymarketEarlyBirdClient", () => {
  test("requires a deposit wallet funder address for proxy order signing", () => {
    setRequiredEnv();
    delete process.env.POLY_FUNDER_ADDRESS;

    expect(() => new PolymarketEarlyBirdClient()).toThrow(
      /POLY_FUNDER_ADDRESS/,
    );
  });

  test("returns failed placed orders when CLOB postOrders returns an API error object", async () => {
    setRequiredEnv();
    const client = new PolymarketEarlyBirdClient();
    client.clob = {
      orderBuilder: {
        buildOrder: async () => ({}),
      },
      postOrders: async () => ({
        status: 400,
        error: "maker address not allowed, please use the deposit wallet flow",
      }),
    } as any;

    const placed = await client.postMultipleOrders([
      {
        tokenId: "token-id",
        action: "buy",
        price: 0.02,
        shares: 10,
        tickSize: "0.01",
        negRisk: false,
        feeRateBps: 0,
      },
    ]);

    expect(placed).toEqual([
      {
        orderId: "",
        status: "",
        success: false,
        errorMsg: "maker address not allowed, please use the deposit wallet flow",
      },
    ]);
  });
});
