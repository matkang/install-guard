import test from "node:test";
import assert from "node:assert/strict";
import { verifyGumroadLicense } from "../packages/core/dist/index.js";

function mockFetch(payload, status = 200) {
  let calls = 0;
  const fn = async () => {
    calls++;
    return new Response(JSON.stringify(payload), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { fn, getCalls: () => calls };
}

test("verifyGumroadLicense accepts active license and caches result", async () => {
  const store = new Map();
  const cache = {
    get: (k) => store.get(k) ?? null,
    set: (k, v) => { store.set(k, v); },
  };
  const m = mockFetch({
    success: true,
    purchase: { email: "dev@example.com", product_id: "prod_123", refunded: false, chargebacked: false },
  });

  const first = await verifyGumroadLicense({
    licenseKey: "IGPRO-1234-5678-ABCD",
    productPermalink: "install-guard-pro",
    fetchFn: m.fn,
    cache,
  });
  assert.equal(first.valid, true);
  assert.equal(first.tier, "pro");
  assert.equal(first.cached, false);
  assert.equal(m.getCalls(), 1);

  const second = await verifyGumroadLicense({
    licenseKey: "IGPRO-1234-5678-ABCD",
    productPermalink: "install-guard-pro",
    fetchFn: m.fn,
    cache,
  });
  assert.equal(second.valid, true);
  assert.equal(second.cached, true);
  assert.equal(m.getCalls(), 1); // served from cache!
});

test("verifyGumroadLicense strictly rejects refunded, chargebacked, disputed, cancelled, ended, and invalid licenses", async () => {
  const cases = [
    { name: "refunded", payload: { success: true, purchase: { refunded: true } }, expect: /refunded/i },
    { name: "chargebacked", payload: { success: true, purchase: { chargebacked: true } }, expect: /chargebacked/i },
    { name: "disputed", payload: { success: true, purchase: { disputed: true, dispute_won: false } }, expect: /disputed/i },
    { name: "cancelled", payload: { success: true, purchase: { subscription_cancelled_at: "2026-12-01T00:00:00Z" } }, expect: /cancelled/i },
    { name: "ended", payload: { success: true, purchase: { subscription_ended_at: "2026-12-01T00:00:00Z" } }, expect: /ended/i },
    { name: "failed", payload: { success: true, purchase: { subscription_failed_at: "2026-12-01T00:00:00Z" } }, expect: /failed/i },
    { name: "invalid", payload: { success: false, message: "That license does not exist" }, expect: /does not exist/i },
  ];

  for (const c of cases) {
    const m = mockFetch(c.payload, c.name === "invalid" ? 404 : 200);
    const res = await verifyGumroadLicense({
      licenseKey: "IGPRO-TEST-KEY-9999",
      productPermalink: "install-guard-pro",
      fetchFn: m.fn,
    });
    assert.equal(res.valid, false, `Expected ${c.name} to be rejected`);
    assert.equal(res.tier, "free");
    assert.match(res.reason || "", c.expect);
  }
});
