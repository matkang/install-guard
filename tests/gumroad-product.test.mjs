import test from "node:test";
import assert from "node:assert/strict";
import {
  INSTALL_GUARD_GUMROAD_PRODUCT_ID,
  INSTALL_GUARD_GUMROAD_PRODUCT_PERMALINK,
  INSTALL_GUARD_CHECKOUT_URL,
  verifyGumroadLicense,
} from "../packages/core/dist/index.js";

test("core exports the live Gumroad product id, permalink, and checkout URL", () => {
  assert.equal(INSTALL_GUARD_GUMROAD_PRODUCT_ID, "qWVsAhziDBqQoAi2-Fudmw==");
  assert.equal(INSTALL_GUARD_GUMROAD_PRODUCT_PERMALINK, "qpdija");
  assert.equal(INSTALL_GUARD_CHECKOUT_URL, "https://vortex4844.gumroad.com/l/qpdija");
});

test("license verify sends the live Gumroad product_id", async () => {
  let sent = "";
  const fetchFn = async (_url, init) => {
    sent = String(init?.body || "");
    return new Response(JSON.stringify({ success: false, message: "That license does not exist for the provided product." }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  };
  const res = await verifyGumroadLicense({
    licenseKey: "TEST-INVALID-KEY-0000",
    productId: INSTALL_GUARD_GUMROAD_PRODUCT_ID,
    productPermalink: INSTALL_GUARD_GUMROAD_PRODUCT_PERMALINK,
    fetchFn,
  });
  assert.equal(res.valid, false);
  assert.equal(res.tier, "free");
  assert.match(sent, /product_id=qWVsAhziDBqQoAi2-Fudmw%3D%3D/);
  assert.doesNotMatch(sent, /product_permalink=/);
});
