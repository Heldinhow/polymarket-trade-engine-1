import { ClobClient, Chain, SignatureTypeV2, AssetType } from "@polymarket/clob-client-v2";
import { Wallet } from "@ethersproject/wallet";
import { Env } from "../utils/config.ts";

const pk = Env.get("PRIVATE_KEY");
const funder = Env.get("POLY_FUNDER_ADDRESS");
if (!pk || !funder) { console.error("Missing env"); process.exit(1); }

const signer = new Wallet(pk);
const clob = new ClobClient({
  host: "https://clob.polymarket.com",
  chain: Chain.POLYGON,
  signer,
  signatureType: SignatureTypeV2.POLY_PROXY,
  funderAddress: funder,
});

const creds = await clob.createOrDeriveApiKey();
clob.creds = creds;

// Get open orders for the funder address
const orders = await clob.getOpenOrders({});
console.log(`Total open orders for funder: ${orders.length}`);
if (orders.length > 0) {
  for (const o of orders) {
    console.log(JSON.stringify({ id: o.id, asset_id: o.asset_id, side: o.side, price: o.price, size: o.size, status: o.status }, null, 2));
  }
} else {
  console.log("No open orders found. Checking recent orders via API...");
  // Try getting all orders (not just open)
  try {
    const allOrders = await clob.getOrders({});
    console.log(`Total orders (any status): ${allOrders.length}`);
    for (const o of allOrders.slice(0, 5)) {
      console.log(JSON.stringify({ id: o.id, asset_id: o.asset_id, side: o.side, price: o.price, size: o.size, status: o.status }, null, 2));
    }
  } catch (e) {
    console.log("getOrders error:", e);
  }
}
