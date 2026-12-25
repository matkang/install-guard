import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Module from "node:module";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const { createMock } = require(path.join(here, "vscode-mock.cjs"));

// Workspace on disk with the fixtures
const ws = fs.mkdtempSync(path.join(os.tmpdir(), "ig-vscode-"));
for (const f of fs.readdirSync(path.join(here, "fixtures"))) fs.copyFileSync(path.join(here, "fixtures", f), path.join(ws, f));

let current = createMock({ extensionPath: root });
// esbuild's CJS interop snapshots the module's own keys at load time, so expose a stable object.
const vscodeShim = { ...current.vscode };
const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "vscode") return vscodeShim;
  return origLoad.call(this, request, ...rest);
};
const ext = require(path.join(root, "dist/extension.js"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function boot(options = {}) {
  current = createMock({ extensionPath: root, workspaceFiles: fs.readdirSync(ws).map((f) => path.join(ws, f)), ...options });
  Object.assign(vscodeShim, current.vscode);
  await ext.activate(current.context);
  await sleep(50);
  return current;
}

const diagsFor = (state, file) => state.collections[0].map.get("file://" + path.join(ws, file)) ?? [];

test("activation registers commands, providers, status bar and scans workspace", async () => {
  const { state } = await boot();
  for (const id of ["installGuard.scanWorkspace", "installGuard.activateProLicense", "installGuard.upgradeToPro", "installGuard.checkPackage"]) {
    assert.ok(state.commands.has(id), `command ${id} registered`);
  }
  assert.equal(state.hoverProviders.length, 1);
  assert.equal(state.codeActionProviders.length, 1);
  const sb = state.statusBars[0];
  assert.equal(sb.visible, true);
  assert.match(sb.text, /^\$\((error|warning)\) Install Guard: .*critical/);

  const pkg = diagsFor(state, "package.json");
  assert.ok(pkg.some((d) => /lodash/.test(d.message) && /CVE-2021-23337/.test(d.message)), "lodash CVE squiggle");
  assert.ok(pkg.some((d) => /TYPOSQUAT/.test(d.message) && /expresss/.test(d.message)), "typosquat squiggle");
  assert.ok(pkg.some((d) => /INSTALL SCRIPT/.test(d.message)), "install script squiggle");
  assert.ok(pkg.every((d) => d.source === "Install Guard"));
  const lodashDiag = pkg.find((d) => /lodash/.test(d.message));
  const line = fs.readFileSync(path.join(ws, "package.json"), "utf8").split("\n")[lodashDiag.range.start.line];
  assert.equal(line.slice(lodashDiag.range.start.character, lodashDiag.range.end.character), "lodash");
  assert.equal(lodashDiag.code.target.toString(), "https://osv.dev/vulnerability/GHSA-35jh-r3h4-6jhm");

  const req = diagsFor(state, "requirements.txt");
  assert.ok(req.some((d) => /django/.test(d.message) && d.severity === 0), "django critical squiggle");
  assert.ok(req.some((d) => /reqeusts/.test(d.message)), "reqeusts typosquat squiggle");
  assert.ok(diagsFor(state, "pyproject.toml").some((d) => /pyyaml/.test(d.message)), "pyproject pyyaml squiggle");

  // Free tier hides transitive lockfile findings
  assert.equal(diagsFor(state, "package-lock.json").filter((d) => /minimist/.test(d.message)).length, 0);
});

test("hover shows severity, advisory ID and remediation", async () => {
  const { state, vscode } = await boot();
  const doc = state.docs.find((d) => d.uri.fsPath.endsWith("package.json"));
  const d = diagsFor(state, "package.json").find((x) => /lodash/.test(x.message));
  const hover = state.hoverProviders[0].provider.provideHover(doc, new vscode.Position(d.range.start.line, d.range.start.character + 1));
  assert.ok(hover, "hover returned");
  const md = hover.contents.value;
  assert.match(md, /Severity\*\* \| HIGH/);
  assert.match(md, /CVE-2021-23337/);
  assert.match(md, /\*\*Fix:\*\* Upgrade `lodash` to `4\.17\.21`/);
});

test("typing updates diagnostics in real time (debounced)", async () => {
  const { state, makeDoc } = await boot();
  const doc = state.docs.find((d) => d.uri.fsPath.endsWith("package.json"));
  doc.setText(JSON.stringify({ name: "demo", dependencies: { lodash: "4.18.1", react: "^18.2.0" } }, null, 2));
  for (const l of state.listeners.change) l({ document: doc });
  await sleep(450);
  assert.equal(diagsFor(state, "package.json").length, 0, "fixed package.json is clean");
  void makeDoc;
});

test("Activate Pro License verifies via Gumroad mock, stores secret, unlocks transitive findings", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: Object.fromEntries(new URLSearchParams(init.body)) });
    return { ok: true, status: 200, json: async () => ({ success: true, purchase: { email: "buyer@example.com" } }) };
  };
  try {
    const { state } = await boot({ inputBoxResponses: ["AAAAAAAA-BBBBBBBB-CCCCCCCC-DDDDDDDD"] });
    await state.commands.get("installGuard.activateProLicense")();
    await sleep(50);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.product_id, "qWVsAhziDBqQoAi2-Fudmw==");
    assert.equal(state.secrets.get("installGuard.proLicenseKey"), "AAAAAAAA-BBBBBBBB-CCCCCCCC-DDDDDDDD");
    assert.equal(ext.__testing.getLicense().tier, "pro");
    assert.ok(state.messages.some((m) => /Pro activated/.test(m.msg)));
    assert.ok(diagsFor(state, "package-lock.json").some((d) => /minimist/.test(d.message)), "Pro reveals transitive minimist");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("invalid license shows error and stays Free", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({ success: false, message: "That license does not exist for the provided product." }) });
  try {
    const { state } = await boot({ inputBoxResponses: ["BADBADBA-DBADBADB-ADBADBAD-BADBADBA"] });
    await state.commands.get("installGuard.activateProLicense")();
    assert.equal(state.secrets.has("installGuard.proLicenseKey"), false);
    assert.equal(ext.__testing.getLicense().tier, "free");
    assert.ok(state.messages.some((m) => m.kind === "error" && /could not be verified/.test(m.msg)));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Upgrade to Pro opens the Gumroad checkout", async () => {
  const { state } = await boot({ infoResponses: ["Buy on Gumroad"] });
  await state.commands.get("installGuard.upgradeToPro")();
  assert.deepEqual(state.openedExternal, ["https://vortex4844.gumroad.com/l/qpdija"]);
});

test("clean workspace shows shield Clean badge", async () => {
  const clean = fs.mkdtempSync(path.join(os.tmpdir(), "ig-clean-"));
  fs.writeFileSync(path.join(clean, "package.json"), JSON.stringify({ name: "ok", dependencies: { react: "18.2.0" } }));
  current = createMock({ extensionPath: root, workspaceFiles: [path.join(clean, "package.json")] });
  Object.assign(vscodeShim, current.vscode);
  await ext.activate(current.context);
  await sleep(50);
  assert.equal(current.state.statusBars[0].text, "$(shield) Install Guard: Clean");
});

test("manifest metadata is marketplace-ready", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.publisher, "matkang");
  assert.equal(pkg.name, "install-guard");
  assert.equal(pkg.displayName, "Install Guard — Supply Chain Security");
  assert.equal(pkg.version, "1.1.1");
  assert.equal(pkg.license, "MIT");
  assert.equal(pkg.icon, "icon.png");
  for (const k of ["security", "npm", "pypi", "supply-chain", "audit", "vulnerabilities", "osv", "typosquatting", "mcp", "dependencies"]) assert.ok(pkg.keywords.includes(k), k);
  const titles = pkg.contributes.commands.map((c) => c.title);
  for (const t of ["Install Guard: Scan Workspace", "Install Guard: Activate Pro License", "Install Guard: Upgrade to Pro"]) assert.ok(titles.includes(t), t);
  const png = fs.readFileSync(path.join(root, "icon.png"));
  assert.equal(png.readUInt32BE(16), 256);
  assert.equal(png.readUInt32BE(20), 256);
});
