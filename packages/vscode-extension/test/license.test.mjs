import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lic = require(path.join(root, "dist/test/license.js"));

function stores(initial = {}) {
  const secrets = new Map(Object.entries(initial.secrets ?? {}));
  const state = new Map(Object.entries(initial.state ?? {}));
  return {
    secrets: {
      get: async (k) => secrets.get(k),
      store: async (k, v) => void secrets.set(k, v),
      delete: async (k) => void secrets.delete(k),
    },
    state: { get: (k) => state.get(k), update: async (k, v) => void (v === undefined ? state.delete(k) : state.set(k, v)) },
    _secrets: secrets,
    _state: state,
  };
}

function gumroadMock(handler) {
  const calls = [];
  const fn = async (url, init) => {
    const body = new URLSearchParams(init.body);
    calls.push({ url, body: Object.fromEntries(body) });
    const { status = 200, json } = handler(Object.fromEntries(body));
    return { ok: status >= 200 && status < 300, status, json: async () => json };
  };
  fn.calls = calls;
  return fn;
}

const KEY = "AAAAAAAA-BBBBBBBB-CCCCCCCC-DDDDDDDD";

test("valid Gumroad license activates Pro, uses product_id, stores key in SecretStorage", async () => {
  const s = stores();
  const fetchFn = gumroadMock(() => ({ json: { success: true, purchase: { email: "buyer@example.com", refunded: false } } }));
  const res = await lic.activateLicense({ ...s, fetchFn }, `  ${KEY} `);
  assert.equal(res.tier, "pro");
  assert.equal(res.status, "valid");
  assert.equal(fetchFn.calls[0].url, "https://api.gumroad.com/v2/licenses/verify");
  assert.equal(fetchFn.calls[0].body.product_id, "qWVsAhziDBqQoAi2-Fudmw==");
  assert.equal(fetchFn.calls[0].body.license_key, KEY);
  assert.equal(fetchFn.calls[0].body.increment_uses_count, "false");
  assert.equal(s._secrets.get(lic.SECRET_LICENSE_KEY), KEY);
});

test("invalid license is rejected and not stored", async () => {
  const s = stores();
  const fetchFn = gumroadMock(() => ({ status: 404, json: { success: false, message: "That license does not exist for the provided product." } }));
  const res = await lic.activateLicense({ ...s, fetchFn }, KEY);
  assert.equal(res.tier, "free");
  assert.equal(res.status, "invalid");
  assert.match(res.reason, /does not exist/);
  assert.equal(s._secrets.has(lic.SECRET_LICENSE_KEY), false);
});

test("refunded license is rejected", async () => {
  const s = stores();
  const fetchFn = gumroadMock(() => ({ json: { success: true, purchase: { refunded: true } } }));
  const res = await lic.activateLicense({ ...s, fetchFn }, KEY);
  assert.equal(res.tier, "free");
  assert.match(res.reason, /refunded/);
});

test("restore keeps Pro during network outage within grace period, drops after", async () => {
  const now = Date.now();
  const offline = async () => { throw new Error("ENOTFOUND api.gumroad.com"); };
  const recent = stores({ secrets: { [lic.SECRET_LICENSE_KEY]: KEY }, state: { [lic.STATE_LAST_VALID]: now - 2 * 86400000 } });
  const g = await lic.restoreLicense({ ...recent, fetchFn: offline, now: () => now });
  assert.equal(g.tier, "pro");
  assert.equal(g.status, "offline-grace");

  const old = stores({ secrets: { [lic.SECRET_LICENSE_KEY]: KEY }, state: { [lic.STATE_LAST_VALID]: now - 30 * 86400000 } });
  const e = await lic.restoreLicense({ ...old, fetchFn: offline, now: () => now });
  assert.equal(e.tier, "free");
  assert.equal(old._secrets.get(lic.SECRET_LICENSE_KEY), KEY, "key retained for later re-verification");
});

test("restore removes a stored key that Gumroad now reports as refunded", async () => {
  const s = stores({ secrets: { [lic.SECRET_LICENSE_KEY]: KEY } });
  const fetchFn = gumroadMock(() => ({ json: { success: true, purchase: { refunded: true } } }));
  const res = await lic.restoreLicense({ ...s, fetchFn });
  assert.equal(res.status, "invalid");
  assert.equal(s._secrets.has(lic.SECRET_LICENSE_KEY), false);
});

test("no stored key means Free", async () => {
  const res = await lic.restoreLicense(stores());
  assert.deepEqual(res, { tier: "free", status: "none" });
});
