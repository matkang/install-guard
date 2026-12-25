import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const analysis = require(path.join(root, "dist/test/analysis.js"));
const indexes = {
  npm: JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, "data/npm-index.json.gz")))),
  pypi: JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, "data/pypi-index.json.gz")))),
};
const fixture = (name) => fs.readFileSync(path.join(here, "fixtures", name), "utf8");
const run = (name, tier = "free", extra = {}) =>
  analysis.analyzeManifest("/work/" + name, fixture(name), { tier, indexes, ...extra });

test("detects supported manifest kinds including pyproject.toml", () => {
  assert.equal(analysis.detectManifestKind("/a/package.json"), "package.json");
  assert.equal(analysis.detectManifestKind("/a/package-lock.json"), "package-lock.json");
  assert.equal(analysis.detectManifestKind("/a/requirements-dev.txt"), "requirements.txt");
  assert.equal(analysis.detectManifestKind("/a/pyproject.toml"), "pyproject.toml");
  assert.equal(analysis.detectManifestKind("/a/index.js"), null);
});

test("package.json: OSV vulnerability, typosquat, install script, unpinned, git and URL deps", () => {
  const r = run("package.json");
  assert.equal(r.supported, true);
  const by = (cat) => r.issues.filter((i) => i.category === cat);
  const lodash = by("vulnerability").find((i) => i.package === "lodash");
  assert.ok(lodash, "lodash vulnerability detected");
  assert.equal(lodash.line, 8);
  assert.equal(lodash.alias, "CVE-2021-23337");
  assert.match(lodash.url, /^https:\/\/osv\.dev\/vulnerability\//);
  assert.match(lodash.remediation, /4\.17\.21/);

  const typo = by("typosquat").find((i) => i.package === "expresss");
  assert.ok(typo, "expresss typosquat detected");
  assert.equal(typo.line, 9);
  assert.match(typo.reason, /express/);

  const script = by("install-script")[0];
  assert.ok(script, "postinstall curl|bash detected");
  assert.equal(script.severity, "critical");
  assert.equal(script.line, 4);

  assert.ok(by("dependency-source").some((i) => i.ruleId === "IG-SPEC-UNPINNED" && i.package === "left-pad" && i.line === 10));
  assert.ok(by("dependency-source").some((i) => i.ruleId === "IG-SPEC-GIT" && i.package === "my-fork" && i.line === 11));
  assert.ok(by("dependency-source").some((i) => i.ruleId === "IG-SPEC-URL" && i.package === "tarball-dep" && i.line === 12));
  assert.ok(!r.issues.some((i) => i.package === "react"), "clean react dependency not flagged");
});

test("requirements.txt: OSV CVEs, typosquat, unpinned and git requirements", () => {
  const r = run("requirements.txt");
  const django = r.issues.filter((i) => i.package === "django" && i.category === "vulnerability");
  assert.ok(django.length >= 3, "django CVEs detected");
  assert.ok(django.every((i) => i.line === 2));
  assert.ok(django.some((i) => i.severity === "critical" && i.alias === "CVE-2022-28346"));
  const keys = django.map((i) => i.alias ?? i.id);
  assert.equal(new Set(keys).size, keys.length, "duplicate CVE aliases collapsed");
  assert.ok(r.issues.some((i) => i.category === "typosquat" && i.package === "reqeusts" && i.line === 3));
  assert.ok(r.issues.some((i) => i.ruleId === "IG-SPEC-UNPINNED" && i.package === "flask" && i.line === 4));
  assert.ok(r.issues.some((i) => i.ruleId === "IG-SPEC-UNPINNED" && i.package === "numpy" && i.line === 5));
  assert.ok(r.issues.some((i) => i.ruleId === "IG-SPEC-GIT" && i.package === "internal-lib" && i.line === 6));
});

test("pyproject.toml: PEP 621 and Poetry dependencies are analyzed", () => {
  const r = run("pyproject.toml");
  assert.ok(r.issues.some((i) => i.package === "requests" && i.category === "vulnerability" && i.line === 4));
  assert.ok(r.issues.some((i) => i.package === "colourama" && i.category === "typosquat" && i.line === 5));
  assert.ok(r.issues.some((i) => i.package === "pyyaml" && i.severity === "critical" && i.line === 11));
  assert.ok(r.issues.some((i) => i.package === "urllib3" && i.ruleId === "IG-SPEC-GIT" && i.line === 12));
});

test("package-lock.json: free tier hides transitive findings, Pro reveals them", () => {
  const free = run("package-lock.json", "free");
  const pro = run("package-lock.json", "pro");
  assert.equal(free.issues.filter((i) => i.package === "minimist").length, 0);
  assert.ok(free.hiddenTransitiveFindings >= 1);
  const m = pro.issues.find((i) => i.package === "minimist");
  assert.ok(m, "Pro shows transitive minimist vulnerability");
  assert.equal(m.direct, false);
  assert.equal(m.line, 7);
});

test("reportUnpinned=false suppresses unpinned notices only", () => {
  const r = run("package.json", "free", { reportUnpinned: false });
  assert.ok(!r.issues.some((i) => i.ruleId === "IG-SPEC-UNPINNED"));
  assert.ok(r.issues.some((i) => i.ruleId === "IG-SPEC-GIT"));
});

test("invalid JSON mid-edit does not throw", () => {
  const r = analysis.analyzeManifest("/work/package.json", '{ "dependencies": { "lodash": ', { tier: "free", indexes });
  assert.equal(r.issues.length, 0);
  assert.ok(r.parseError);
});

test("issueRange underlines the package token", () => {
  const lines = fixture("package.json").split(/\r?\n/);
  const r = analysis.issueRange(lines, { line: 8, token: "lodash" });
  assert.equal(r.startLine, 7);
  assert.equal(lines[7].slice(r.startChar, r.endChar), "lodash");
});
