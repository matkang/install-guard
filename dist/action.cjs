var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// packages/action/src/main.mjs
var main_exports = {};
__export(main_exports, {
  main: () => main
});
module.exports = __toCommonJS(main_exports);
var import_node_fs2 = __toESM(require("node:fs"), 1);
var import_node_path2 = __toESM(require("node:path"), 1);

// packages/core/dist/license.js
var INSTALL_GUARD_GUMROAD_PRODUCT_ID = "qWVsAhziDBqQoAi2-Fudmw==";
async function verifyGumroadLicense(options) {
  const key = (options.licenseKey || "").trim();
  const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
  if (!key || key.length < 8) {
    return {
      valid: false,
      tier: "free",
      reason: "Missing or malformed license key",
      checkedAt
    };
  }
  const productId = options.productId || "";
  const productPermalink = options.productPermalink || "";
  if (!productId && !productPermalink) {
    return {
      valid: false,
      tier: "free",
      reason: "Gumroad product_id or product_permalink is not configured",
      checkedAt
    };
  }
  const cacheKey = `gumroad:${productId || productPermalink}:${key}`;
  if (options.cache) {
    const cached = await options.cache.get(cacheKey);
    if (cached) {
      return { ...cached, cached: true };
    }
  }
  const fetchImpl = options.fetchFn ?? fetch;
  const body = new URLSearchParams({
    license_key: key,
    increment_uses_count: options.incrementUsesCount ? "true" : "false"
  });
  if (productId)
    body.set("product_id", productId);
  else
    body.set("product_permalink", productPermalink);
  let data;
  try {
    const res = await fetchImpl("https://api.gumroad.com/v2/licenses/verify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });
    data = await res.json();
    if (!res.ok && !data.message) {
      return {
        valid: false,
        tier: "free",
        reason: `Gumroad API returned HTTP ${res.status}`,
        checkedAt
      };
    }
  } catch (err) {
    return {
      valid: false,
      tier: "free",
      reason: `License verification network error: ${err instanceof Error ? err.message : String(err)}`,
      checkedAt
    };
  }
  if (!data.success || !data.purchase) {
    return {
      valid: false,
      tier: "free",
      reason: data.message || "Invalid license key",
      checkedAt
    };
  }
  const p = data.purchase;
  if (p.refunded) {
    return { valid: false, tier: "free", reason: "License has been refunded", checkedAt };
  }
  if (p.chargebacked) {
    return { valid: false, tier: "free", reason: "License has been chargebacked", checkedAt };
  }
  if (p.disputed && !p.dispute_won) {
    return { valid: false, tier: "free", reason: "License is currently disputed", checkedAt };
  }
  if (p.subscription_ended_at) {
    return { valid: false, tier: "free", reason: "Subscription has ended", checkedAt };
  }
  if (p.subscription_cancelled_at) {
    return { valid: false, tier: "free", reason: "Subscription has been cancelled", checkedAt };
  }
  if (p.subscription_failed_at) {
    return { valid: false, tier: "free", reason: "Subscription payment failed", checkedAt };
  }
  const result = {
    valid: true,
    tier: "pro",
    email: p.email,
    productId: p.product_id,
    cached: false,
    checkedAt
  };
  if (options.cache) {
    await options.cache.set(cacheKey, result, options.cacheTtlSeconds ?? 86400);
  }
  return result;
}

// packages/action/src/scan.mjs
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_path = __toESM(require("node:path"), 1);
var import_node_zlib = __toESM(require("node:zlib"), 1);

// packages/core/dist/semver.js
var SEMVER_RE = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;
function parseSemver(raw) {
  const cleaned = raw.trim();
  const m = SEMVER_RE.exec(cleaned);
  if (!m)
    return null;
  const major = Number(m[1]);
  const minor = m[2] !== void 0 ? Number(m[2]) : 0;
  const patch = m[3] !== void 0 ? Number(m[3]) : 0;
  const prerelease = m[4] ? m[4].split(".").map((part) => /^\d+$/.test(part) ? Number(part) : part) : [];
  return { major, minor, patch, prerelease };
}
function compareSemver(aStr, bStr) {
  const a = parseSemver(aStr);
  const b = parseSemver(bStr);
  if (!a || !b)
    return aStr.localeCompare(bStr);
  if (a.major !== b.major)
    return a.major - b.major;
  if (a.minor !== b.minor)
    return a.minor - b.minor;
  if (a.patch !== b.patch)
    return a.patch - b.patch;
  if (a.prerelease.length === 0 && b.prerelease.length === 0)
    return 0;
  if (a.prerelease.length === 0)
    return 1;
  if (b.prerelease.length === 0)
    return -1;
  const len = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i++) {
    const ai = a.prerelease[i];
    const bi = b.prerelease[i];
    if (ai === void 0)
      return -1;
    if (bi === void 0)
      return 1;
    if (ai === bi)
      continue;
    if (typeof ai === "number" && typeof bi === "number")
      return ai - bi;
    if (typeof ai === "number")
      return -1;
    if (typeof bi === "number")
      return 1;
    return ai < bi ? -1 : 1;
  }
  return 0;
}
function matchesSemverOsvRange(version, range) {
  const [introduced, fixed, lastAffected] = range;
  const parsed = parseSemver(version);
  if (!parsed) {
    return introduced === "0" && !fixed && !lastAffected;
  }
  if (introduced && introduced !== "0") {
    if (compareSemver(version, introduced) < 0)
      return false;
  }
  if (fixed) {
    if (compareSemver(version, fixed) >= 0)
      return false;
  }
  if (lastAffected) {
    if (compareSemver(version, lastAffected) > 0)
      return false;
  }
  return true;
}
function coerceSemverVersion(spec) {
  const s = spec.trim();
  if (!s || s === "*" || s === "latest" || s.startsWith("workspace:") || s.startsWith("file:") || s.startsWith("git+") || s.startsWith("http")) {
    return null;
  }
  if (parseSemver(s))
    return s.replace(/^v/, "");
  const stripped = s.replace(/^[\^~>=<\s]+/, "").split(/[\s|]/)[0];
  if (stripped && parseSemver(stripped))
    return stripped.replace(/^v/, "");
  return null;
}

// packages/core/dist/pep440.js
var PEP440_RE = /^v?(?:(\d+)!)?(\d+(?:\.\d+)*)(?:[-_.]?(a|alpha|b|beta|c|rc|pre|preview)[-_.]?(\d*))?(?:(?:-(\d+))|(?:[-_.]?(post|rev|r)[-_.]?(\d*)))?(?:[-_.]?dev[-_.]?(\d*))?(?:\+([a-zA-Z0-9._-]+))?$/i;
function preRank(tag) {
  const t = tag.toLowerCase();
  if (t === "a" || t === "alpha")
    return 0;
  if (t === "b" || t === "beta")
    return 1;
  return 2;
}
function parsePep440(raw) {
  const s = raw.trim();
  const m = PEP440_RE.exec(s);
  if (!m)
    return null;
  const epoch = m[1] ? Number(m[1]) : 0;
  const release = m[2].split(".").map(Number);
  const pre = m[3] ? [preRank(m[3]), m[4] ? Number(m[4]) : 0] : null;
  const post = m[5] !== void 0 ? Number(m[5]) : m[6] ? m[7] ? Number(m[7]) : 0 : null;
  const dev = m[8] !== void 0 || /(?:[-_.]?dev\d*)(?:\+|$)/i.test(s) ? m[8] ? Number(m[8]) : 0 : null;
  return { epoch, release, pre, post, dev };
}
function phaseTuple(v) {
  if (v.pre === null && v.post === null && v.dev !== null) {
    return [-2, v.dev, 0, 0, 0];
  }
  if (v.pre !== null) {
    if (v.dev !== null)
      return [-1, v.pre[0], v.pre[1], -1, v.dev];
    if (v.post !== null)
      return [-1, v.pre[0], v.pre[1], 1, v.post];
    return [-1, v.pre[0], v.pre[1], 0, 0];
  }
  if (v.post !== null) {
    if (v.dev !== null)
      return [1, v.post, -1, v.dev, 0];
    return [1, v.post, 0, 0, 0];
  }
  return [0, 0, 0, 0, 0];
}
function comparePep440(aStr, bStr) {
  const a = parsePep440(aStr);
  const b = parsePep440(bStr);
  if (!a || !b)
    return aStr.localeCompare(bStr);
  if (a.epoch !== b.epoch)
    return a.epoch - b.epoch;
  const relLen = Math.max(a.release.length, b.release.length);
  for (let i = 0; i < relLen; i++) {
    const ar = a.release[i] ?? 0;
    const br = b.release[i] ?? 0;
    if (ar !== br)
      return ar - br;
  }
  const pa = phaseTuple(a);
  const pb = phaseTuple(b);
  for (let i = 0; i < pa.length; i++) {
    if (pa[i] !== pb[i])
      return pa[i] - pb[i];
  }
  return 0;
}
function matchesPep440OsvRange(version, range) {
  const [introduced, fixed, lastAffected] = range;
  const parsed = parsePep440(version);
  if (!parsed) {
    return introduced === "0" && !fixed && !lastAffected;
  }
  if (introduced && introduced !== "0") {
    if (comparePep440(version, introduced) < 0)
      return false;
  }
  if (fixed) {
    if (comparePep440(version, fixed) >= 0)
      return false;
  }
  if (lastAffected) {
    if (comparePep440(version, lastAffected) > 0)
      return false;
  }
  return true;
}
function normalizePyPiName(name) {
  return name.trim().toLowerCase().replace(/[-_.]+/g, "-");
}

// packages/core/dist/parsers/package-lock.js
function findLine(lines, needle, startAt = 0) {
  for (let i = startAt; i < lines.length; i++) {
    if (lines[i].includes(needle))
      return i + 1;
  }
  return void 0;
}
function parsePackageLock(content, sourceFile = "package-lock.json") {
  const data = JSON.parse(content);
  const lines = content.split(/\r?\n/);
  const deps = [];
  const seen = /* @__PURE__ */ new Set();
  const pushDep = (name, version, direct, dev, keyHint) => {
    if (!name || !version)
      return;
    const norm = name.trim().toLowerCase();
    const dedupeKey = `${norm}@${version}@${direct ? 1 : 0}`;
    if (seen.has(dedupeKey))
      return;
    seen.add(dedupeKey);
    const line = keyHint ? findLine(lines, `"${keyHint}"`) : findLine(lines, `"${name}"`);
    deps.push({
      ecosystem: "npm",
      name,
      normalizedName: norm,
      version,
      direct,
      dev,
      line,
      sourceFile
    });
  };
  if (data.packages && typeof data.packages === "object") {
    const packages = data.packages;
    const rootPkg = packages[""] || {};
    const directNames = /* @__PURE__ */ new Set();
    for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
      const map = rootPkg[field];
      if (map && typeof map === "object") {
        for (const k of Object.keys(map))
          directNames.add(k.toLowerCase());
      }
    }
    for (const [pkgPath, meta] of Object.entries(packages)) {
      if (!pkgPath || !meta || typeof meta !== "object")
        continue;
      if (meta.link === true)
        continue;
      const version = typeof meta.version === "string" ? meta.version : "";
      if (!version)
        continue;
      const parts = pkgPath.split("node_modules/");
      const rawName = parts[parts.length - 1];
      if (!rawName)
        continue;
      const name = typeof meta.name === "string" ? meta.name : rawName;
      const isTopLevel = parts.length === 2 && parts[0] === "";
      const direct = isTopLevel && directNames.has(name.toLowerCase());
      pushDep(name, version, direct, Boolean(meta.dev), pkgPath);
    }
    return deps;
  }
  const walkV1 = (obj, depth) => {
    for (const [name, meta] of Object.entries(obj)) {
      if (!meta || typeof meta !== "object")
        continue;
      const version = typeof meta.version === "string" ? meta.version : "";
      if (version) {
        pushDep(name, version, depth === 0, Boolean(meta.dev));
      }
      if (meta.dependencies && typeof meta.dependencies === "object") {
        walkV1(meta.dependencies, depth + 1);
      }
    }
  };
  if (data.dependencies && typeof data.dependencies === "object") {
    walkV1(data.dependencies, 0);
  }
  return deps;
}

// packages/core/dist/parsers/pnpm-lock.js
function parsePnpmPkgKey(rawKey) {
  let k = rawKey.trim().replace(/:$/, "").replace(/^['"]|['"]$/g, "");
  if (k.startsWith("/"))
    k = k.slice(1);
  const parenIdx = k.indexOf("(");
  if (parenIdx > 0)
    k = k.slice(0, parenIdx);
  const underIdx = k.indexOf("_");
  if (underIdx > 0)
    k = k.slice(0, underIdx);
  const atIdx = k.startsWith("@") ? k.indexOf("@", 1) : k.indexOf("@");
  if (atIdx > 0) {
    const name = k.slice(0, atIdx);
    const version = k.slice(atIdx + 1);
    if (name && version)
      return { name, version };
  }
  const slashParts = k.split("/");
  if (k.startsWith("@") && slashParts.length >= 3) {
    return { name: `${slashParts[0]}/${slashParts[1]}`, version: slashParts[2] };
  }
  if (!k.startsWith("@") && slashParts.length >= 2) {
    return { name: slashParts[0], version: slashParts[1] };
  }
  return null;
}
function parsePnpmLock(content, sourceFile = "pnpm-lock.yaml") {
  const lines = content.split(/\r?\n/);
  const directNames = /* @__PURE__ */ new Set();
  const deps = [];
  const seen = /* @__PURE__ */ new Set();
  let topSection = "";
  let inDirectBlock = false;
  let directBlockIndent = -1;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim() || raw.trim().startsWith("#"))
      continue;
    const indent = raw.search(/\S/);
    const trimmed = raw.trim();
    if (indent === 0) {
      topSection = trimmed.replace(/:.*$/, "");
      inDirectBlock = ["dependencies", "devDependencies", "optionalDependencies"].includes(topSection);
      directBlockIndent = inDirectBlock ? 0 : -1;
      continue;
    }
    if (topSection === "importers") {
      if (/^(dependencies|devDependencies|optionalDependencies):$/.test(trimmed)) {
        inDirectBlock = true;
        directBlockIndent = indent;
        continue;
      }
      if (inDirectBlock && indent <= directBlockIndent) {
        inDirectBlock = false;
      }
    }
    if (inDirectBlock && indent === directBlockIndent + 2) {
      const keyMatch = /^['"]?(@?[a-zA-Z0-9._\/-]+)['"]?:/.exec(trimmed);
      if (keyMatch) {
        directNames.add(keyMatch[1].toLowerCase());
      }
    }
  }
  topSection = "";
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim() || raw.trim().startsWith("#"))
      continue;
    const indent = raw.search(/\S/);
    const trimmed = raw.trim();
    if (indent === 0) {
      topSection = trimmed.replace(/:.*$/, "");
      continue;
    }
    if ((topSection === "packages" || topSection === "snapshots") && indent === 2 && trimmed.endsWith(":")) {
      const parsed = parsePnpmPkgKey(trimmed);
      if (!parsed)
        continue;
      const norm = parsed.name.toLowerCase();
      const key = `${norm}@${parsed.version}`;
      if (seen.has(key))
        continue;
      seen.add(key);
      deps.push({
        ecosystem: "npm",
        name: parsed.name,
        normalizedName: norm,
        version: parsed.version,
        direct: directNames.has(norm),
        line: i + 1,
        sourceFile
      });
    }
  }
  return deps;
}

// packages/core/dist/parsers/yarn-lock.js
function extractYarnPkgName(headerLine) {
  const firstEntry = headerLine.split(",")[0].trim().replace(/^['"]|['":]+$/g, "");
  if (!firstEntry || firstEntry.startsWith("__metadata"))
    return null;
  const searchFrom = firstEntry.startsWith("@") ? 1 : 0;
  const atIdx = firstEntry.indexOf("@", searchFrom);
  if (atIdx <= 0)
    return null;
  return firstEntry.slice(0, atIdx);
}
function parseYarnLock(content, sourceFile = "yarn.lock", packageJsonContent) {
  const directNames = /* @__PURE__ */ new Set();
  if (packageJsonContent) {
    try {
      const pkg = JSON.parse(packageJsonContent);
      for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
        const map = pkg[field];
        if (map && typeof map === "object") {
          for (const k of Object.keys(map))
            directNames.add(k.toLowerCase());
        }
      }
    } catch {
    }
  }
  const lines = content.split(/\r?\n/);
  const deps = [];
  const seen = /* @__PURE__ */ new Set();
  let currentName = null;
  let currentLine = 1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#"))
      continue;
    if (!line.startsWith(" ") && !line.startsWith("	") && line.trim().endsWith(":")) {
      currentName = extractYarnPkgName(line);
      currentLine = i + 1;
      continue;
    }
    if (currentName) {
      const m = /^\s+version:?\s+['"]?([^'"\s]+)['"]?/.exec(line);
      if (m) {
        const version = m[1];
        const norm = currentName.toLowerCase();
        const key = `${norm}@${version}`;
        if (!seen.has(key)) {
          seen.add(key);
          deps.push({
            ecosystem: "npm",
            name: currentName,
            normalizedName: norm,
            version,
            direct: directNames.size > 0 ? directNames.has(norm) : true,
            line: currentLine,
            sourceFile
          });
        }
        currentName = null;
      }
    }
  }
  return deps;
}

// packages/core/dist/parsers/requirements.js
function parseRequirementsTxt(content, sourceFile = "requirements.txt") {
  const rawLines = content.split(/\r?\n/);
  const deps = [];
  const seen = /* @__PURE__ */ new Set();
  for (let i = 0; i < rawLines.length; i++) {
    let line = rawLines[i];
    const startLine = i + 1;
    while (line.trimEnd().endsWith("\\") && i + 1 < rawLines.length) {
      line = line.trimEnd().slice(0, -1) + " " + rawLines[++i];
    }
    const hashIdx = line.indexOf("#");
    if (hashIdx >= 0)
      line = line.slice(0, hashIdx);
    line = line.trim();
    if (!line)
      continue;
    if (line.startsWith("-") || line.startsWith("git+") || line.startsWith("http://") || line.startsWith("https://")) {
      continue;
    }
    line = line.split(";")[0].split("--hash")[0].trim();
    if (!line)
      continue;
    const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]+\])?\s*(?:(===|==|~=|>=|<=|!=|>|<)\s*([^,\s]+))?/.exec(line);
    if (!m)
      continue;
    const name = m[1];
    const version = m[3] ? m[3].trim() : "0.0.0";
    const norm = normalizePyPiName(name);
    const key = `${norm}@${version}`;
    if (seen.has(key))
      continue;
    seen.add(key);
    deps.push({
      ecosystem: "pypi",
      name,
      normalizedName: norm,
      version,
      direct: true,
      line: startLine,
      sourceFile
    });
  }
  return deps;
}

// packages/core/dist/parsers/poetry-lock.js
function parsePyprojectDirectDeps(pyprojectContent) {
  const direct = /* @__PURE__ */ new Set();
  const lines = pyprojectContent.split(/\r?\n/);
  let section = "";
  let inProjectDepsArray = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#"))
      continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1).trim();
      inProjectDepsArray = false;
      continue;
    }
    if (section.startsWith("tool.poetry") && section.endsWith("dependencies")) {
      const m = /^([A-Za-z0-9._-]+)\s*=/.exec(line);
      if (m && m[1].toLowerCase() !== "python") {
        direct.add(normalizePyPiName(m[1]));
      }
    } else if (section === "project") {
      if (/^dependencies\s*=\s*\[/.test(line)) {
        inProjectDepsArray = !line.includes("]");
        for (const match of line.matchAll(/["']([A-Za-z0-9._-]+)/g)) {
          direct.add(normalizePyPiName(match[1]));
        }
      } else if (inProjectDepsArray) {
        for (const match of line.matchAll(/["']([A-Za-z0-9._-]+)/g)) {
          direct.add(normalizePyPiName(match[1]));
        }
        if (line.includes("]"))
          inProjectDepsArray = false;
      }
    }
  }
  return direct;
}
function parsePoetryLock(content, sourceFile = "poetry.lock", pyprojectContent) {
  const lines = content.split(/\r?\n/);
  const packages = [];
  let current = null;
  let inPkgDeps = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#"))
      continue;
    if (line === "[[package]]") {
      if (current && current.name && current.version)
        packages.push(current);
      current = { name: "", norm: "", version: "", line: i + 1, deps: [] };
      inPkgDeps = false;
      continue;
    }
    if (line.startsWith("[")) {
      inPkgDeps = line === "[package.dependencies]";
      continue;
    }
    if (!current)
      continue;
    if (inPkgDeps) {
      const dm = /^([A-Za-z0-9._-]+)\s*=/.exec(line);
      if (dm)
        current.deps.push(normalizePyPiName(dm[1]));
    } else {
      const nm = /^name\s*=\s*["']([^"']+)["']/.exec(line);
      if (nm) {
        current.name = nm[1];
        current.norm = normalizePyPiName(nm[1]);
        continue;
      }
      const vm = /^version\s*=\s*["']([^"']+)["']/.exec(line);
      if (vm) {
        current.version = vm[1];
        continue;
      }
    }
  }
  if (current && current.name && current.version)
    packages.push(current);
  let directSet = pyprojectContent ? parsePyprojectDirectDeps(pyprojectContent) : /* @__PURE__ */ new Set();
  if (directSet.size === 0) {
    const referenced = /* @__PURE__ */ new Set();
    for (const p of packages) {
      for (const d of p.deps)
        referenced.add(d);
    }
    for (const p of packages) {
      if (!referenced.has(p.norm))
        directSet.add(p.norm);
    }
  }
  return packages.map((p) => ({
    ecosystem: "pypi",
    name: p.name,
    normalizedName: p.norm,
    version: p.version,
    direct: directSet.has(p.norm),
    line: p.line,
    sourceFile
  }));
}

// packages/core/dist/parsers/uv-lock.js
function parseUvLock(content, sourceFile = "uv.lock") {
  const lines = content.split(/\r?\n/);
  const packages = [];
  let current = null;
  let inDepsArray = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#"))
      continue;
    if (line === "[[package]]") {
      if (current && current.name)
        packages.push(current);
      current = { name: "", norm: "", version: "", line: i + 1, isRoot: false, deps: [] };
      inDepsArray = false;
      continue;
    }
    if (line.startsWith("[")) {
      inDepsArray = line.includes("dependencies");
      continue;
    }
    if (!current)
      continue;
    if (/^dependencies\s*=\s*\[/.test(line)) {
      inDepsArray = !line.includes("]");
      for (const m of line.matchAll(/name\s*=\s*["']([^"']+)["']/g)) {
        current.deps.push(normalizePyPiName(m[1]));
      }
      continue;
    }
    if (inDepsArray) {
      for (const m of line.matchAll(/name\s*=\s*["']([^"']+)["']/g)) {
        current.deps.push(normalizePyPiName(m[1]));
      }
      if (line.includes("]"))
        inDepsArray = false;
      continue;
    }
    const nm = /^name\s*=\s*["']([^"']+)["']/.exec(line);
    if (nm) {
      current.name = nm[1];
      current.norm = normalizePyPiName(nm[1]);
      continue;
    }
    const vm = /^version\s*=\s*["']([^"']+)["']/.exec(line);
    if (vm) {
      current.version = vm[1];
      continue;
    }
    if (/^source\s*=\s*\{\s*(virtual|editable)\s*=/.test(line)) {
      current.isRoot = true;
    }
  }
  if (current && current.name)
    packages.push(current);
  const directNames = /* @__PURE__ */ new Set();
  for (const p of packages) {
    if (p.isRoot) {
      for (const d of p.deps)
        directNames.add(d);
    }
  }
  if (directNames.size === 0) {
    const referenced = /* @__PURE__ */ new Set();
    for (const p of packages) {
      for (const d of p.deps)
        referenced.add(d);
    }
    for (const p of packages) {
      if (!referenced.has(p.norm))
        directNames.add(p.norm);
    }
  }
  return packages.filter((p) => !p.isRoot && Boolean(p.version)).map((p) => ({
    ecosystem: "pypi",
    name: p.name,
    normalizedName: p.norm,
    version: p.version,
    direct: directNames.has(p.norm),
    line: p.line,
    sourceFile
  }));
}

// packages/core/dist/parsers/index.js
function detectLockfileType(filename) {
  const base = filename.split(/[\\/]/).pop()?.toLowerCase() || "";
  if (base === "package-lock.json" || base === "npm-shrinkwrap.json")
    return "package-lock.json";
  if (base === "pnpm-lock.yaml")
    return "pnpm-lock.yaml";
  if (base === "yarn.lock")
    return "yarn.lock";
  if (base === "poetry.lock")
    return "poetry.lock";
  if (base === "uv.lock")
    return "uv.lock";
  if (base === "package.json")
    return "package.json";
  if (base === "requirements.txt" || /^requirements[-_a-z0-9]*\.txt$/.test(base))
    return "requirements.txt";
  return null;
}
function parsePackageJsonDeps(content, sourceFile = "package.json") {
  const pkg = JSON.parse(content);
  const lines = content.split(/\r?\n/);
  const deps = [];
  const fields = [
    ["dependencies", false],
    ["devDependencies", true],
    ["optionalDependencies", false]
  ];
  for (const [field, isDev] of fields) {
    const map = pkg[field];
    if (!map || typeof map !== "object")
      continue;
    for (const [name, rawSpec] of Object.entries(map)) {
      if (typeof rawSpec !== "string")
        continue;
      const version = coerceSemverVersion(rawSpec) || rawSpec;
      const lineIdx = lines.findIndex((l) => l.includes(`"${name}"`));
      deps.push({
        ecosystem: "npm",
        name,
        normalizedName: name.toLowerCase(),
        version,
        direct: true,
        dev: isDev,
        line: lineIdx >= 0 ? lineIdx + 1 : void 0,
        sourceFile
      });
    }
  }
  return deps;
}
function parseLockfile(filename, content, companion) {
  const kind = detectLockfileType(filename);
  if (!kind) {
    throw new Error(`Unsupported lockfile type: ${filename}`);
  }
  switch (kind) {
    case "package-lock.json":
      return parsePackageLock(content, filename);
    case "pnpm-lock.yaml":
      return parsePnpmLock(content, filename);
    case "yarn.lock":
      return parseYarnLock(content, filename, companion?.packageJson);
    case "requirements.txt":
      return parseRequirementsTxt(content, filename);
    case "poetry.lock":
      return parsePoetryLock(content, filename, companion?.pyprojectToml);
    case "uv.lock":
      return parseUvLock(content, filename);
    case "package.json":
      return parsePackageJsonDeps(content, filename);
  }
}

// packages/core/dist/scripts-audit.js
var LIFECYCLE_HOOKS = /* @__PURE__ */ new Set([
  "preinstall",
  "install",
  "postinstall",
  "prepare",
  "prepublish",
  "prepublishOnly",
  "preuninstall",
  "postuninstall"
]);
var RULES = [
  {
    id: "IG-SCRIPT-001",
    severity: "CRITICAL",
    pattern: /(?:curl|wget|fetch)\b[^\n|]*\|\s*(?:sh|bash|zsh|dash|ksh|node|python3?|perl|ruby)\b/i,
    reason: "Pipes remote network output directly into a shell or interpreter (classic supply-chain dropper)"
  },
  {
    id: "IG-SCRIPT-002",
    severity: "CRITICAL",
    pattern: /powershell(?:\.exe)?\b[^\n]*(?:-enc(?:odedcommand)?|invoke-expression|\biex\b|downloadstring|bypass)/i,
    reason: "Invokes obfuscated or remote-download PowerShell payload during install"
  },
  {
    id: "IG-SCRIPT-003",
    severity: "CRITICAL",
    pattern: /(?:base64\s+(?:-d|--decode)[^\n]*\|\s*(?:sh|bash|node|python)|eval\s*\(\s*(?:atob|Buffer\.from)\b|Buffer\.from\([^)]+,\s*['"]base64['"]\))/i,
    reason: "Decodes and executes base64-obfuscated payload during package installation"
  },
  {
    id: "IG-SCRIPT-004",
    severity: "CRITICAL",
    pattern: /(?:process\.env|~\/\.ssh|~\/\.aws|~\/\.npmrc|\/etc\/passwd|id_rsa)[^\n]*(?:curl|wget|http|fetch|nc\b|dns|socket)|(?:curl|wget|http|fetch)[^\n]*(?:process\.env|\.ssh|\.aws|\.npmrc|env\b)/i,
    reason: "Potential credential or environment-secret exfiltration during install lifecycle"
  },
  {
    id: "IG-SCRIPT-005",
    severity: "CRITICAL",
    pattern: /(?:\/dev\/tcp\/|\bnc\s+-e\b|bash\s+-i\s+>&|python3?\s+-c\s+['"][^'"]*socket)/i,
    reason: "Reverse-shell or raw socket execution pattern detected in lifecycle hook"
  },
  {
    id: "IG-SCRIPT-006",
    severity: "HIGH",
    pattern: /(?:^|[;&|\s])(?:curl|wget)\s+[^\n]*https?:\/\//i,
    reason: "Downloads external remote content during package install lifecycle"
  },
  {
    id: "IG-SCRIPT-007",
    severity: "HIGH",
    pattern: /node\s+-e\s+['"][^'"]*(?:https?:\/\/|child_process|execSync|spawn\(|eval\()/i,
    reason: "Executes inline Node.js code with network, eval, or child_process spawning"
  },
  {
    id: "IG-SCRIPT-008",
    severity: "HIGH",
    pattern: /(?:chmod\s+\+x\s+[^\n]*(?:\/tmp\/|\.\/)|nohup\s+[^\n]+&)/i,
    reason: "Marks dropped binary executable or spawns detached background process"
  }
];
function auditPackageJsonScripts(content, sourceFile = "package.json") {
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    return [];
  }
  const scripts = parsed.scripts;
  if (!scripts || typeof scripts !== "object")
    return [];
  const lines = content.split(/\r?\n/);
  const findings = [];
  for (const [scriptName, cmd2] of Object.entries(scripts)) {
    if (!LIFECYCLE_HOOKS.has(scriptName) || typeof cmd2 !== "string")
      continue;
    const trimmed = cmd2.trim();
    if (!trimmed)
      continue;
    const lineIdx = lines.findIndex((l) => l.includes(`"${scriptName}"`));
    const line = lineIdx >= 0 ? lineIdx + 1 : void 0;
    for (const rule of RULES) {
      if (rule.pattern.test(trimmed)) {
        findings.push({
          ruleId: rule.id,
          severity: rule.severity,
          scriptName,
          scriptCommand: trimmed,
          reason: rule.reason,
          sourceFile,
          line
        });
        break;
      }
    }
  }
  return findings;
}

// packages/core/dist/matcher.js
function createMemoryIndexProvider(indexes) {
  return {
    getAdvisories(ecosystem, normalizedPackageName) {
      const idx = ecosystem === "npm" ? indexes.npm : indexes.pypi;
      return idx ? idx[normalizedPackageName] : void 0;
    }
  };
}
function advisoryMatchesVersion(ecosystem, version, advisory) {
  if (!version) {
    const firstFix = advisory.r?.find((r) => Boolean(r[1]))?.[1];
    return { matched: true, fixedVersion: firstFix || void 0 };
  }
  if (advisory.v && advisory.v.includes(version)) {
    const firstFix = advisory.r?.find((r) => Boolean(r[1]))?.[1];
    return { matched: true, fixedVersion: firstFix || void 0 };
  }
  if (advisory.r && advisory.r.length > 0) {
    const matcher = ecosystem === "npm" ? matchesSemverOsvRange : matchesPep440OsvRange;
    for (const range of advisory.r) {
      if (matcher(version, range)) {
        return { matched: true, fixedVersion: range[1] || void 0 };
      }
    }
    return { matched: false };
  }
  if (advisory.t === "M" && (!advisory.v || advisory.v.length === 0)) {
    return { matched: true };
  }
  return { matched: false };
}
function sortFindings(list) {
  return [...list].sort((a, b) => {
    if (a.type !== b.type)
      return a.type === "MALWARE" ? -1 : 1;
    if (a.severity !== b.severity)
      return a.severity === "CRITICAL" ? -1 : 1;
    if (a.direct !== b.direct)
      return a.direct ? -1 : 1;
    return a.package.localeCompare(b.package) || a.id.localeCompare(b.id);
  });
}
function scanDependencies(provider, dependencies, scriptFindings = [], options = {}) {
  const tier = options.tier ?? "free";
  const scannedFiles = Array.from(/* @__PURE__ */ new Set([
    ...dependencies.map((d) => d.sourceFile),
    ...scriptFindings.map((s) => s.sourceFile)
  ]));
  const directDeps = dependencies.filter((d) => d.direct);
  const transitiveDeps = dependencies.filter((d) => !d.direct);
  const allFindings = [];
  const seen = /* @__PURE__ */ new Set();
  for (const dep of dependencies) {
    const advisories = provider.getAdvisories(dep.ecosystem, dep.normalizedName);
    if (!advisories || advisories.length === 0)
      continue;
    for (const adv of advisories) {
      const { matched, fixedVersion } = advisoryMatchesVersion(dep.ecosystem, dep.version, adv);
      if (!matched)
        continue;
      const dedupeKey = `${adv.id}@${dep.normalizedName}@${dep.version}@${dep.sourceFile}`;
      if (seen.has(dedupeKey))
        continue;
      seen.add(dedupeKey);
      allFindings.push({
        id: adv.id,
        alias: adv.a,
        type: adv.t === "M" ? "MALWARE" : "CVE",
        severity: adv.s === "C" ? "CRITICAL" : "HIGH",
        ecosystem: dep.ecosystem,
        package: dep.name,
        installedVersion: dep.version,
        fixedVersion,
        direct: dep.direct,
        summary: adv.d,
        published: adv.p,
        url: `https://osv.dev/vulnerability/${adv.id}`,
        sourceFile: dep.sourceFile,
        line: dep.line
      });
    }
  }
  const sortedAll = sortFindings(allFindings);
  let visibleFindings = sortedAll;
  let hiddenTransitiveFindings = 0;
  if (tier === "free") {
    const directFindings = sortedAll.filter((f) => f.direct);
    hiddenTransitiveFindings = sortedAll.length - directFindings.length;
    visibleFindings = options.maxFreeFindings !== void 0 ? directFindings.slice(0, options.maxFreeFindings) : directFindings;
  }
  return {
    summary: {
      scannedFiles,
      totalDependencies: dependencies.length,
      directDependencies: directDeps.length,
      transitiveDependencies: transitiveDeps.length,
      totalFindings: visibleFindings.length,
      malwareCount: visibleFindings.filter((f) => f.type === "MALWARE").length,
      criticalCount: visibleFindings.filter((f) => f.severity === "CRITICAL").length,
      highCount: visibleFindings.filter((f) => f.severity === "HIGH").length,
      installScriptRisks: scriptFindings.length,
      hiddenTransitiveFindings,
      tier
    },
    findings: visibleFindings,
    scriptFindings,
    indexBuiltAt: options.indexBuiltAt
  };
}

// packages/action/src/specs.mjs
var DEP_FIELDS = [
  ["dependencies", false],
  ["devDependencies", true],
  ["optionalDependencies", false],
  ["peerDependencies", false]
];
function lineOf(lines, needle, from = 0) {
  for (let i = from; i < lines.length; i++) {
    if (lines[i].includes(needle)) return i + 1;
  }
  return void 0;
}
function classifyNpmSpec(spec) {
  const s = spec.trim();
  if (!s) return { kind: "unpinned", detail: "empty version specifier" };
  const lower = s.toLowerCase();
  if (lower.startsWith("git+") || lower.startsWith("git://") || lower.startsWith("github:") || lower.startsWith("gitlab:") || lower.startsWith("bitbucket:") || lower.startsWith("gist:") || /^[\w.-]+\/[\w.-]+(#.*)?$/.test(s)) {
    return { kind: "git", detail: s };
  }
  if (lower.startsWith("http://") || lower.startsWith("https://")) {
    return { kind: "url", detail: s };
  }
  if (lower.startsWith("file:") || lower.startsWith("link:") || lower.startsWith("portal:")) {
    return { kind: "local", detail: s };
  }
  if (lower.startsWith("workspace:")) return null;
  if (lower.startsWith("npm:")) {
    const inner = s.slice(4);
    const at = inner.startsWith("@") ? inner.indexOf("@", 1) : inner.indexOf("@");
    const innerSpec = at > 0 ? inner.slice(at + 1) : "";
    if (!innerSpec) return { kind: "unpinned", detail: s };
    return classifyNpmSpec(innerSpec);
  }
  if (s === "*" || lower === "latest" || lower === "x" || /^[x*]$/i.test(s) || s === ">=0.0.0" || s === ">0" || lower === "next") {
    return { kind: "unpinned", detail: s };
  }
  return null;
}
function auditPackageJsonSpecs(content, sourceFile = "package.json") {
  let pkg;
  try {
    pkg = JSON.parse(content);
  } catch {
    return { findings: [], declared: [], parseError: true };
  }
  const lines = content.split(/\r?\n/);
  const findings = [];
  const declared = [];
  for (const [field, isDev] of DEP_FIELDS) {
    const map = pkg[field];
    if (!map || typeof map !== "object") continue;
    for (const [name, raw] of Object.entries(map)) {
      if (typeof raw !== "string") continue;
      const line = lineOf(lines, JSON.stringify(name));
      declared.push({ ecosystem: "npm", name, normalizedName: name.toLowerCase(), spec: raw, dev: isDev, sourceFile, line, direct: true });
      const c = classifyNpmSpec(raw);
      if (!c || c.kind === "local") {
        if (c && c.kind === "local") {
          findings.push(specFinding(
            "IG-SPEC-LOCAL",
            "LOW",
            "npm",
            name,
            raw,
            line,
            sourceFile,
            "Dependency is installed from a local path; its contents are not verified by the registry"
          ));
        }
        continue;
      }
      if (c.kind === "git") {
        findings.push(specFinding(
          "IG-SPEC-GIT",
          "HIGH",
          "npm",
          name,
          raw,
          line,
          sourceFile,
          "Dependency is installed directly from a git source, bypassing registry provenance and integrity checks"
        ));
      } else if (c.kind === "url") {
        findings.push(specFinding(
          "IG-SPEC-URL",
          "HIGH",
          "npm",
          name,
          raw,
          line,
          sourceFile,
          "Dependency is installed from an arbitrary URL (tarball), bypassing registry provenance"
        ));
      } else if (c.kind === "unpinned") {
        findings.push(specFinding(
          "IG-SPEC-UNPINNED",
          "MEDIUM",
          "npm",
          name,
          raw,
          line,
          sourceFile,
          "Dependency is unpinned and will resolve to whatever version is published at install time"
        ));
      }
    }
  }
  return { findings, declared, parseError: false, pkg };
}
function specFinding(ruleId, severity, ecosystem, pkg, spec, line, sourceFile, reason) {
  return { ruleId, severity, ecosystem, package: pkg, spec, reason, line, sourceFile, category: "dependency-source" };
}
var REQ_LINE = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]+\])?\s*(.*)$/;
function auditRequirementsSpecs(content, sourceFile = "requirements.txt") {
  const rawLines = content.split(/\r?\n/);
  const findings = [];
  const declared = [];
  for (let i = 0; i < rawLines.length; i++) {
    let line = rawLines[i];
    const startLine = i + 1;
    while (line.trimEnd().endsWith("\\") && i + 1 < rawLines.length) {
      line = line.trimEnd().slice(0, -1) + " " + rawLines[++i];
    }
    const hashIdx = line.indexOf(" #");
    if (hashIdx >= 0) line = line.slice(0, hashIdx);
    if (line.trim().startsWith("#")) continue;
    line = line.trim();
    if (!line) continue;
    if (/^(-e|--editable)\s+/.test(line)) line = line.replace(/^(-e|--editable)\s+/, "");
    else if (line.startsWith("-")) continue;
    const directRef = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]+\])?\s*@\s*(\S+)/.exec(line);
    const bareUrl = /^(git\+|hg\+|svn\+|bzr\+|https?:\/\/)/i.test(line);
    if (directRef || bareUrl) {
      const url = directRef ? directRef[2] : line;
      const name2 = directRef ? directRef[1] : /(?:#|&)egg=([A-Za-z0-9._-]+)/.exec(line)?.[1] || url;
      const isGit = /^(git\+|hg\+|svn\+|bzr\+)/i.test(url) || /\.git(@|#|$)/i.test(url);
      findings.push(specFinding(
        isGit ? "IG-SPEC-GIT" : "IG-SPEC-URL",
        "HIGH",
        "pypi",
        name2,
        url,
        startLine,
        sourceFile,
        isGit ? "Requirement is installed directly from a VCS source, bypassing PyPI provenance" : "Requirement is installed directly from a URL, bypassing PyPI provenance"
      ));
      continue;
    }
    const noMarker = line.split(";")[0].split("--hash")[0].trim();
    const m = REQ_LINE.exec(noMarker);
    if (!m) continue;
    const name = m[1];
    const rest = (m[2] || "").trim();
    declared.push({ ecosystem: "pypi", name, normalizedName: normalizePyPiName(name), spec: rest, sourceFile, line: startLine, direct: true });
    const pinned = /^(===|==)\s*[^,*\s]+\s*$/.test(rest);
    if (!pinned) {
      findings.push(specFinding(
        "IG-SPEC-UNPINNED",
        "MEDIUM",
        "pypi",
        name,
        rest || "(any version)",
        startLine,
        sourceFile,
        rest ? "Requirement is not pinned to an exact version (==)" : "Requirement has no version constraint and installs the latest release"
      ));
    }
  }
  return { findings, declared };
}
function parsePyprojectToml(content, sourceFile = "pyproject.toml") {
  const lines = content.split(/\r?\n/);
  const requirements = [];
  const findings = [];
  const declared = [];
  let section = "";
  let inArray = false;
  let arrayBuf = "";
  let arrayStart = 0;
  const addReq = (raw, line) => {
    const req = raw.trim();
    if (!req) return;
    requirements.push({ req, line });
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (!inArray) {
      const sec = /^\[([^\]]+)\]$/.exec(trimmed);
      if (sec) {
        section = sec[1].trim();
        continue;
      }
    }
    const isProjectDeps = section === "project" && /^dependencies\s*=/.test(trimmed);
    const isOptional = section === "project.optional-dependencies";
    const isGroups = section === "dependency-groups";
    const isPoetry = section === "tool.poetry.dependencies" || section === "tool.poetry.dev-dependencies" || /^tool\.poetry\.group\.[^.]+\.dependencies$/.test(section);
    if (isPoetry && !inArray) {
      const kv = /^(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9._-]+))\s*=\s*(.+)$/.exec(trimmed);
      if (!kv) continue;
      const name = kv[1] || kv[2] || kv[3];
      if (name.toLowerCase() === "python") continue;
      const value = kv[4].trim();
      declared.push({ ecosystem: "pypi", name, normalizedName: normalizePyPiName(name), spec: value, sourceFile, line: i + 1, direct: true });
      if (/\bgit\s*=/.test(value)) {
        findings.push(specFinding(
          "IG-SPEC-GIT",
          "HIGH",
          "pypi",
          name,
          value,
          i + 1,
          sourceFile,
          "Poetry dependency is installed directly from a git source, bypassing PyPI provenance"
        ));
        continue;
      }
      if (/\burl\s*=/.test(value)) {
        findings.push(specFinding(
          "IG-SPEC-URL",
          "HIGH",
          "pypi",
          name,
          value,
          i + 1,
          sourceFile,
          "Poetry dependency is installed directly from a URL, bypassing PyPI provenance"
        ));
        continue;
      }
      if (/\bpath\s*=/.test(value)) continue;
      const vm = /^["']([^"']*)["']/.exec(value);
      const spec = vm ? vm[1].trim() : "";
      const pinned = /^(==)?\s*\d[^*]*$/.test(spec) && !/[*^~><|,]/.test(spec);
      if (!pinned) {
        findings.push(specFinding(
          "IG-SPEC-UNPINNED",
          "MEDIUM",
          "pypi",
          name,
          spec || "*",
          i + 1,
          sourceFile,
          "Poetry dependency is not pinned to an exact version"
        ));
      }
      continue;
    }
    if (!(isProjectDeps || ((isOptional || isGroups) && /=\s*\[/.test(trimmed) || (isOptional || isGroups) && inArray)) && !inArray) continue;
    if (!inArray && !(isProjectDeps || isOptional || isGroups)) continue;
    if (!inArray) {
      const idx = trimmed.indexOf("[");
      if (idx < 0) continue;
      inArray = true;
      arrayStart = i;
      arrayBuf = "";
      const after = trimmed.slice(idx + 1);
      const close2 = findArrayClose(after);
      if (close2 >= 0) {
        collectStrings(after.slice(0, close2), i + 1, addReq);
        inArray = false;
      } else {
        arrayBuf = after;
      }
      continue;
    }
    const close = findArrayClose(trimmed);
    if (close >= 0) {
      arrayBuf += "\n" + trimmed.slice(0, close);
      const bufLines = arrayBuf.split("\n");
      bufLines.forEach((l, k) => collectStrings(l, arrayStart + 1 + k, addReq));
      inArray = false;
      arrayBuf = "";
    } else {
      arrayBuf += "\n" + trimmed;
    }
  }
  for (const { req, line } of requirements) {
    const sub = auditRequirementsSpecs(req, sourceFile);
    for (const f of sub.findings) findings.push({ ...f, line });
    for (const d of sub.declared) declared.push({ ...d, line });
  }
  return { findings, declared, requirementCount: requirements.length };
}
function findArrayClose(s) {
  let quote = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "]") return i;
    else if (ch === "#") return -1;
  }
  return -1;
}
function collectStrings(s, line, add) {
  const re = /"([^"]*)"|'([^']*)'/g;
  let m;
  while (m = re.exec(s)) add(m[1] ?? m[2] ?? "", line);
}

// packages/action/src/popular.mjs
var POPULAR_NPM = [
  "lodash",
  "react",
  "react-dom",
  "express",
  "axios",
  "chalk",
  "commander",
  "debug",
  "request",
  "moment",
  "async",
  "tslib",
  "underscore",
  "mkdirp",
  "glob",
  "minimist",
  "yargs",
  "semver",
  "uuid",
  "rimraf",
  "webpack",
  "typescript",
  "eslint",
  "prettier",
  "vue",
  "next",
  "jquery",
  "bootstrap",
  "dotenv",
  "cors",
  "body-parser",
  "mongoose",
  "socket.io",
  "redux",
  "rxjs",
  "zone.js",
  "core-js",
  "prop-types",
  "classnames",
  "bluebird",
  "q",
  "colors",
  "inquirer",
  "ora",
  "fs-extra",
  "chokidar",
  "minimatch",
  "braces",
  "micromatch",
  "readable-stream",
  "through2",
  "pump",
  "inherits",
  "safe-buffer",
  "string-width",
  "strip-ansi",
  "ansi-styles",
  "supports-color",
  "has-flag",
  "color-convert",
  "color-name",
  "ms",
  "qs",
  "mime",
  "mime-types",
  "negotiator",
  "accepts",
  "cookie",
  "cookie-parser",
  "express-session",
  "passport",
  "jsonwebtoken",
  "bcrypt",
  "bcryptjs",
  "nodemon",
  "concurrently",
  "cross-env",
  "rimraf",
  "npm",
  "yarn",
  "pnpm",
  "lerna",
  "turbo",
  "vite",
  "rollup",
  "esbuild",
  "parcel",
  "babel-core",
  "jest",
  "mocha",
  "chai",
  "sinon",
  "nyc",
  "karma",
  "jasmine",
  "ava",
  "puppeteer",
  "playwright",
  "selenium-webdriver",
  "cheerio",
  "jsdom",
  "node-fetch",
  "cross-fetch",
  "got",
  "superagent",
  "request-promise",
  "form-data",
  "multer",
  "formidable",
  "sharp",
  "jimp",
  "canvas",
  "pdfkit",
  "nodemailer",
  "winston",
  "pino",
  "bunyan",
  "morgan",
  "log4js",
  "dayjs",
  "date-fns",
  "luxon",
  "moment-timezone",
  "ramda",
  "immutable",
  "immer",
  "mobx",
  "recoil",
  "zustand",
  "styled-components",
  "emotion",
  "tailwindcss",
  "postcss",
  "autoprefixer",
  "sass",
  "less",
  "stylus",
  "graphql",
  "apollo-server",
  "apollo-client",
  "prisma",
  "sequelize",
  "typeorm",
  "knex",
  "pg",
  "mysql",
  "mysql2",
  "redis",
  "ioredis",
  "mongodb",
  "sqlite3",
  "better-sqlite3",
  "aws-sdk",
  "firebase",
  "googleapis",
  "stripe",
  "twilio",
  "openai",
  "electron",
  "ws",
  "socket.io-client",
  "http-proxy",
  "http-proxy-middleware",
  "compression",
  "helmet",
  "serve-static",
  "send",
  "etag",
  "fresh",
  "vary",
  "depd",
  "destroy",
  "on-finished",
  "ee-first",
  "unpipe",
  "statuses",
  "content-disposition",
  "content-type",
  "iconv-lite",
  "raw-body",
  "bytes",
  "media-typer",
  "type-is",
  "escape-html",
  "merge-descriptors",
  "methods",
  "path-to-regexp",
  "proxy-addr",
  "range-parser",
  "utils-merge",
  "cookie-signature",
  "finalhandler",
  "parseurl",
  "array-flatten",
  "setprototypeof",
  "toidentifier",
  "side-channel",
  "object-inspect",
  "call-bind",
  "get-intrinsic",
  "has-symbols",
  "function-bind",
  "define-data-property",
  "gopd",
  "es-errors",
  "has-property-descriptors",
  "object-keys",
  "is-core-module",
  "resolve",
  "path-parse",
  "supports-preserve-symlinks-flag",
  "picocolors",
  "nanoid",
  "postcss-selector-parser",
  "source-map",
  "source-map-js",
  "json5",
  "terser",
  "acorn",
  "acorn-walk",
  "eslint-plugin-react",
  "eslint-plugin-import",
  "@babel/core",
  "@babel/runtime",
  "@babel/parser",
  "@babel/types",
  "typescript-eslint",
  "@typescript-eslint/parser",
  "@types/node",
  "@types/react",
  "@types/express",
  "vue-router",
  "vuex",
  "pinia",
  "nuxt",
  "svelte",
  "astro",
  "gatsby",
  "remix",
  "express-validator",
  "joi",
  "yup",
  "zod",
  "ajv",
  "validator",
  "xss",
  "dompurify",
  "sanitize-html",
  "marked",
  "markdown-it",
  "highlight.js",
  "prismjs",
  "ejs",
  "pug",
  "handlebars",
  "mustache",
  "nunjucks",
  "yaml",
  "js-yaml",
  "toml",
  "xml2js",
  "fast-xml-parser",
  "csv-parse",
  "papaparse",
  "xlsx",
  "exceljs",
  "archiver",
  "adm-zip",
  "yauzl",
  "yazl",
  "tar",
  "tar-fs",
  "decompress",
  "unzipper",
  "glob-parent",
  "is-glob",
  "fast-glob",
  "globby",
  "find-up",
  "pkg-dir",
  "locate-path",
  "p-locate",
  "p-limit",
  "p-map",
  "execa",
  "shelljs",
  "cross-spawn",
  "which",
  "npm-run-all",
  "wait-on",
  "open",
  "ora",
  "cli-progress",
  "cli-table3",
  "boxen",
  "figlet",
  "gradient-string",
  "yargs-parser",
  "meow",
  "minimist",
  "argparse",
  "commander",
  "dotenv-expand",
  "config",
  "convict",
  "nconf",
  "rc",
  "cosmiconfig",
  "lilconfig",
  "deepmerge",
  "lodash.merge",
  "lodash.debounce",
  "lodash.throttle",
  "lodash.clonedeep",
  "lodash.get",
  "lodash.set",
  "eventemitter3",
  "mitt",
  "events",
  "abort-controller",
  "web-streams-polyfill",
  "whatwg-url",
  "tr46",
  "punycode",
  "idna-uts46",
  "tough-cookie",
  "psl",
  "http-errors",
  "toidentifier",
  "ipaddr.js",
  "forwarded",
  "proxy-from-env",
  "follow-redirects",
  "delayed-stream",
  "asynckit",
  "combined-stream",
  "mime-db",
  "wrappy",
  "once",
  "inflight",
  "concat-map",
  "balanced-match",
  "brace-expansion",
  "fill-range",
  "to-regex-range",
  "is-number",
  "kind-of",
  "is-extendable",
  "extend-shallow",
  "assign-symbols",
  "is-plain-object",
  "isobject",
  "extend",
  "deep-extend",
  "defaults",
  "clone",
  "clone-deep",
  "shallow-clone",
  "arr-diff",
  "arr-union",
  "array-unique",
  "for-own",
  "for-in",
  "mixin-deep",
  "object-copy",
  "pascalcase",
  "camelcase",
  "decamelize",
  "kebab-case",
  "snake-case",
  "change-case",
  "param-case",
  "title-case",
  "escape-string-regexp",
  "escape-goat",
  "ansi-regex",
  "strip-ansi",
  "wrap-ansi",
  "cliui",
  "y18n",
  "get-caller-file",
  "require-directory",
  "require-main-filename",
  "set-blocking",
  "which-module",
  "decamelize",
  "find-up",
  "lru-cache",
  "yallist",
  "minipass",
  "minizlib",
  "fs-minipass",
  "mkdirp",
  "rimraf",
  "glob",
  "inflight",
  "graceful-fs",
  "universalify",
  "jsonfile",
  "fs-extra",
  "ncp",
  "cpy",
  "del",
  "make-dir",
  "tempy",
  "temp-dir",
  "tmp",
  "tmp-promise",
  "rimraf",
  "trash",
  "is-wsl",
  "is-docker",
  "ci-info",
  "is-ci",
  "env-paths",
  "os-tmpdir",
  "xdg-basedir",
  "untildify",
  "home-or-tmp",
  "os-homedir",
  "user-home",
  "figures",
  "log-symbols",
  "ansi-escapes",
  "restore-cursor",
  "cli-cursor",
  "mute-stream",
  "run-async",
  "rxjs",
  "through",
  "duplexify",
  "end-of-stream",
  "pumpify",
  "stream-shift",
  "bl",
  "buffer",
  "base64-js",
  "ieee754",
  "isarray",
  "process",
  "util-deprecate",
  "string_decoder",
  "typedarray",
  "concat-stream",
  "split2",
  "from2",
  "to-arraybuffer",
  "get-stream",
  "into-stream",
  "is-stream",
  "through2",
  "readable-stream",
  "queue-microtask",
  "reusify",
  "run-parallel",
  "fastq",
  "atomic-sleep",
  "pino-std-serializers",
  "thread-stream",
  "sonic-boom",
  "fast-redact",
  "safe-stable-stringify",
  "on-exit-leak-free",
  "real-require",
  "process-warning",
  "quick-format-unescaped",
  "@fastify/busboy",
  "light-my-request",
  "toad-cache",
  "fastify",
  "koa",
  "koa-router",
  "@koa/router",
  "hapi",
  "@hapi/hapi",
  "restify",
  "nestjs",
  "@nestjs/core",
  "@nestjs/common",
  "socket.io-parser",
  "engine.io",
  "engine.io-client",
  "ws",
  "faye-websocket",
  "sockjs",
  "primus",
  "uws",
  "express-rate-limit",
  "rate-limiter-flexible",
  "csurf",
  "lusca",
  "hpp",
  "express-mongo-sanitize",
  "xss-clean",
  "connect-redis",
  "connect-mongo",
  "memorystore",
  "express-mysql-session",
  "passport-local",
  "passport-jwt",
  "passport-google-oauth20",
  "passport-facebook",
  "oauth",
  "simple-oauth2",
  "openid-client",
  "grant",
  "jose",
  "node-forge",
  "crypto-js",
  "sjcl",
  "tweetnacl",
  "libsodium-wrappers",
  "argon2",
  "scrypt",
  "pbkdf2",
  "sha.js",
  "create-hash",
  "md5",
  "hash.js",
  "crc",
  "crc-32",
  "xxhash",
  "murmurhash",
  "farmhash",
  "spark-md5",
  "chance",
  "faker",
  "@faker-js/faker",
  "casual",
  "falso",
  "uuid",
  "nanoid",
  "cuid",
  "shortid",
  "ksuid",
  "ulid",
  "bson",
  "bson-objectid",
  "mongoose-paginate",
  "mongoose-unique-validator",
  "mongodb-memory-server",
  "pg-promise",
  "pg-cursor",
  "postgres",
  "slonik",
  "mysql",
  "mariadb",
  "tedious",
  "mssql",
  "oracledb",
  "sqlite",
  "cassandra-driver",
  "neo4j-driver",
  "couchbase",
  "nano",
  "pouchdb",
  "level",
  "leveldown",
  "rocksdb",
  "amqplib",
  "amqp-connection-manager",
  "kafkajs",
  "bull",
  "bullmq",
  "bee-queue",
  "agenda",
  "kue",
  "bree",
  "node-cron",
  "cron",
  "later",
  "node-schedule",
  "toad-scheduler",
  "bottleneck",
  "p-queue",
  "async-mutex",
  "await-lock",
  "dataloader",
  "graphql-tag",
  "graphql-tools",
  "@apollo/server",
  "@apollo/client",
  "urql",
  "relay-runtime",
  "swr",
  "@tanstack/react-query",
  "react-query",
  "axios-retry",
  "ky",
  "wretch",
  "redaxios",
  "superagent",
  "needle",
  "phin",
  "bent",
  "undici",
  "got",
  "make-fetch-happen",
  "minipass-fetch",
  "node-fetch-native",
  "formdata-node",
  "form-data-encoder",
  "busboy",
  "multiparty",
  "multer",
  "formidable",
  "skipper",
  "nodemailer",
  "emailjs",
  "sendgrid",
  "@sendgrid/mail",
  "mailgun.js",
  "postmark",
  "resend",
  "mjml",
  "juice",
  "handlebars",
  "pug",
  "eta",
  "liquidjs",
  "squirrelly",
  "dot",
  "art-template",
  "swig",
  "ejs",
  "winston-daily-rotate-file",
  "rotating-file-stream",
  "file-stream-rotator",
  "pino-pretty",
  "signale",
  "consola",
  "debug",
  "loglevel",
  "loglevelnext",
  "npmlog",
  "signale",
  "tracer",
  "intel",
  "caterpillar",
  "moment",
  "dayjs",
  "date-fns",
  "luxon",
  "fecha",
  "ms",
  "pretty-ms",
  "parse-ms",
  "humanize-duration",
  "numeral",
  "accounting",
  "currency.js",
  "dinero.js",
  "big.js",
  "bignumber.js",
  "decimal.js",
  "bn.js",
  "mathjs",
  "lodash",
  "underscore",
  "ramda",
  "lazy.js",
  "immutable",
  "immer",
  "seamless-immutable",
  "mori",
  "rxjs",
  "most",
  "xstream",
  "baconjs",
  "kefir",
  "callbag",
  "zen-observable",
  "observable-fns",
  "redux",
  "@reduxjs/toolkit",
  "redux-thunk",
  "redux-saga",
  "redux-observable",
  "reselect",
  "react-redux",
  "mobx",
  "mobx-react",
  "zustand",
  "jotai",
  "recoil",
  "valtio",
  "xstate",
  "@xstate/react",
  "effector",
  "react-router",
  "react-router-dom",
  "@reach/router",
  "wouter",
  "history",
  "path-to-regexp",
  "formik",
  "react-hook-form",
  "final-form",
  "redux-form",
  "yup",
  "zod",
  "vest",
  "superstruct",
  "io-ts",
  "styled-components",
  "@emotion/react",
  "@emotion/styled",
  "@mui/material",
  "antd",
  "react-bootstrap",
  "bootstrap",
  "tailwindcss",
  "bulma",
  "foundation-sites",
  "semantic-ui",
  "materialize-css",
  "three",
  "d3",
  "chart.js",
  "echarts",
  "highcharts",
  "plotly.js",
  "recharts",
  "victory",
  "apexcharts",
  "leaflet",
  "mapbox-gl",
  "ol",
  "cesium",
  "pixi.js",
  "phaser",
  "babylonjs",
  "matter-js",
  "p5",
  "framer-motion",
  "gsap",
  "animejs",
  "popmotion",
  "velocity-animate",
  "lottie-web",
  "react-spring",
  "i18next",
  "react-intl",
  "vue-i18n",
  "formatjs",
  "globalize",
  "polyglot",
  "counterpart",
  "webpack-cli",
  "webpack-dev-server",
  "html-webpack-plugin",
  "mini-css-extract-plugin",
  "css-loader",
  "style-loader",
  "babel-loader",
  "ts-loader",
  "file-loader",
  "url-loader",
  "sass-loader",
  "postcss-loader",
  "terser-webpack-plugin",
  "copy-webpack-plugin",
  "clean-webpack-plugin",
  "fork-ts-checker-webpack-plugin",
  "@vitejs/plugin-react",
  "@vitejs/plugin-vue",
  "vite-plugin-pwa",
  "rollup-plugin-typescript2",
  "@rollup/plugin-node-resolve",
  "@rollup/plugin-commonjs",
  "@rollup/plugin-babel",
  "@rollup/plugin-terser",
  "esbuild-loader",
  "swc",
  "@swc/core",
  "@swc/cli",
  "sucrase",
  "tsx",
  "ts-node",
  "ts-jest",
  "babel-jest",
  "@babel/preset-env",
  "@babel/preset-react",
  "@babel/preset-typescript",
  "@babel/plugin-transform-runtime",
  "eslint-config-prettier",
  "eslint-plugin-prettier",
  "eslint-plugin-jsx-a11y",
  "eslint-plugin-react-hooks",
  "eslint-plugin-vue",
  "@typescript-eslint/eslint-plugin",
  "prettier",
  "stylelint",
  "husky",
  "lint-staged",
  "commitlint",
  "@commitlint/cli",
  "semantic-release",
  "standard-version",
  "changesets",
  "@changesets/cli",
  "jest",
  "vitest",
  "mocha",
  "ava",
  "tap",
  "jasmine",
  "uvu",
  "c8",
  "nyc",
  "istanbul",
  "supertest",
  "nock",
  "sinon",
  "chai",
  "expect",
  "should",
  "proxyquire",
  "mock-fs",
  "testdouble",
  "jest-mock",
  "@testing-library/react",
  "@testing-library/jest-dom",
  "@testing-library/user-event",
  "enzyme",
  "cypress",
  "playwright",
  "puppeteer",
  "selenium-webdriver",
  "webdriverio",
  "testcafe",
  "nightwatch",
  "karma",
  "protractor",
  "typescript",
  "tslib",
  "@types/node",
  "@types/react",
  "@types/react-dom",
  "@types/lodash",
  "@types/express",
  "@types/jest",
  "@types/mocha",
  "@types/chai",
  "@types/jquery",
  "@types/uuid",
  "@types/cors",
  "@types/debug",
  "nodemon",
  "ts-node-dev",
  "concurrently",
  "npm-run-all",
  "cross-env",
  "dotenv",
  "dotenv-cli",
  "env-cmd",
  "pm2",
  "forever",
  "nodemon",
  "supervisor",
  "strong-pm",
  "clinic",
  "0x",
  "autocannon",
  "wrk",
  "loadtest",
  "electron",
  "electron-builder",
  "electron-updater",
  "@electron/remote",
  "neutralino",
  "nw",
  "tauri",
  "react-native",
  "expo",
  "@ionic/react",
  "cordova",
  "capacitor",
  "@capacitor/core",
  "nativescript",
  "aws-sdk",
  "@aws-sdk/client-s3",
  "@aws-sdk/client-dynamodb",
  "@google-cloud/storage",
  "@azure/storage-blob",
  "firebase",
  "firebase-admin",
  "@supabase/supabase-js",
  "appwrite",
  "pocketbase",
  "parse",
  "realm",
  "stripe",
  "paypal-rest-sdk",
  "braintree",
  "square",
  "razorpay",
  "twilio",
  "plivo",
  "nexmo",
  "vonage",
  "openai",
  "@anthropic-ai/sdk",
  "langchain",
  "@langchain/core",
  "cohere-ai",
  "replicate",
  "huggingface",
  "sharp",
  "jimp",
  "canvas",
  "gm",
  "lwip",
  "probe-image-size",
  "image-size",
  "exif-parser",
  "qrcode",
  "jsqr",
  "pdfkit",
  "pdf-lib",
  "pdfjs-dist",
  "puppeteer-core",
  "html-pdf",
  "jspdf",
  "docx",
  "officegen",
  "exceljs",
  "xlsx",
  "cheerio",
  "jsdom",
  "htmlparser2",
  "parse5",
  "linkedom",
  "node-html-parser",
  "xmldom",
  "xpath",
  "libxmljs",
  "xml2js",
  "fast-xml-parser",
  "xmlbuilder",
  "sax",
  "html-entities",
  "entities",
  "he",
  "decode-html",
  "marked",
  "markdown-it",
  "remark",
  "rehype",
  "unified",
  "micromark",
  "showdown",
  "turndown",
  "dompurify",
  "highlight.js",
  "prismjs",
  "shiki",
  "refractor",
  "lowlight",
  "cli-highlight",
  "chalk",
  "kleur",
  "colorette",
  "picocolors",
  "ansi-colors",
  "colors",
  "colour",
  "cli-color",
  "colors.js",
  "yoctocolors",
  "sisteransi",
  "ora",
  "listr",
  "listr2",
  "cli-progress",
  "progress",
  "nanospinner",
  "yocto-spinner",
  "draftlog",
  "inquirer",
  "prompts",
  "enquirer",
  "@inquirer/prompts",
  "prompt",
  "readline-sync",
  "vorpal",
  "commander",
  "yargs",
  "meow",
  "minimist",
  "mri",
  "arg",
  "cac",
  "caporal",
  "sade",
  "clipanion",
  "oclif",
  "@oclif/core",
  "boxen",
  "figlet",
  "cfonts",
  "gradient-string",
  "terminal-link",
  "terminal-image",
  "blessed",
  "ink",
  "react-blessed",
  "winston",
  "pino",
  "bunyan",
  "log4js",
  "morgan",
  "debug",
  "signale",
  "consola",
  "roarr",
  "npmlog",
  "helmet",
  "cors",
  "compression",
  "morgan",
  "cookie-parser",
  "body-parser",
  "multer",
  "express-session",
  "csurf",
  "hpp",
  "express-rate-limit",
  "express-validator",
  "passport",
  "jsonwebtoken",
  "bcrypt",
  "bcryptjs",
  "dotenv",
  "config",
  "convict",
  "nconf",
  "rc",
  "cosmiconfig",
  "env-var",
  "envalid",
  "joi",
  "zod",
  "yup",
  "ajv",
  "lodash",
  "underscore",
  "ramda",
  "immutable",
  "immer",
  "date-fns",
  "dayjs",
  "moment",
  "luxon",
  "uuid",
  "nanoid",
  "axios",
  "node-fetch",
  "got",
  "superagent",
  "request",
  "cross-fetch",
  "undici",
  "ky",
  "phin",
  "needle",
  "socket.io",
  "ws",
  "engine.io",
  "sockjs",
  "mqtt",
  "amqplib",
  "kafkajs",
  "redis",
  "ioredis",
  "mongodb",
  "mongoose",
  "pg",
  "mysql2",
  "sqlite3",
  "better-sqlite3",
  "sequelize",
  "typeorm",
  "prisma",
  "@prisma/client",
  "knex",
  "drizzle-orm",
  "next",
  "react",
  "react-dom",
  "vue",
  "nuxt",
  "svelte",
  "@angular/core",
  "@angular/common",
  "rxjs",
  "zone.js",
  "tslib",
  "express",
  "koa",
  "fastify",
  "@nestjs/core",
  "hapi",
  "restify",
  "polka",
  "micro",
  "hono",
  "itty-router",
  "webpack",
  "vite",
  "rollup",
  "esbuild",
  "parcel",
  "turbo",
  "gulp",
  "grunt",
  "browserify",
  "snowpack",
  "rspack",
  "eslint",
  "prettier",
  "typescript",
  "jest",
  "mocha",
  "vitest",
  "cypress",
  "playwright",
  "puppeteer",
  "babel",
  "jquery",
  "bootstrap",
  "d3",
  "three",
  "lodash",
  "moment",
  "chalk",
  "debug",
  "commander",
  "yargs",
  "minimist",
  "semver",
  "uuid",
  "glob",
  "rimraf",
  "mkdirp",
  "fs-extra",
  "chokidar",
  "minimatch",
  "cross-spawn",
  "execa",
  "which",
  "shelljs",
  "ora",
  "inquirer",
  "boxen",
  "figlet",
  "cli-table",
  "cli-table3",
  "blessed",
  "ink",
  "nodemailer",
  "winston",
  "pino",
  "morgan",
  "helmet",
  "cors",
  "dotenv",
  "mongoose",
  "jsonwebtoken",
  "bcryptjs",
  "socket.io",
  "axios",
  "express",
  "react",
  "vue",
  "lodash",
  "jquery",
  "moment",
  "chalk",
  "request",
  "async",
  "event-source-polyfill",
  "eventsource",
  "reconnecting-websocket",
  "isomorphic-ws",
  "websocket",
  "uws",
  "graphql",
  "apollo-server-express",
  "express-graphql",
  "graphql-yoga",
  "mercurius",
  "type-graphql",
  "class-validator",
  "class-transformer",
  "reflect-metadata",
  "inversify",
  "tsyringe",
  "typedi",
  "awilix",
  "rxjs",
  "tslib",
  "core-js",
  "regenerator-runtime",
  "@babel/runtime",
  "@swc/helpers",
  "ts-mixer",
  "immer",
  "immutable",
  "seamless-immutable",
  "mutative",
  "structurajs",
  "proxy-compare",
  "valtio",
  "mitt",
  "eventemitter3",
  "eventemitter2",
  "wolfy87-eventemitter",
  "events",
  "nanoevents",
  "mitt",
  "qs",
  "query-string",
  "querystring",
  "querystringify",
  "query-string",
  "fast-querystring",
  "querystringify",
  "path-browserify",
  "browserify-zlib",
  "stream-browserify",
  "buffer",
  "process",
  "util",
  "assert",
  "os-browserify",
  "crypto-browserify",
  "vm-browserify",
  "https-browserify",
  "stream-http",
  "url",
  "punycode",
  "querystring-es3",
  "readable-stream",
  "string_decoder",
  "inherits",
  "safe-buffer",
  "base64-js",
  "ieee754",
  "bn.js",
  "elliptic",
  "browserify-aes",
  "browserify-cipher",
  "browserify-sign",
  "browserify-rsa",
  "create-hash",
  "create-hmac",
  "hash-base",
  "md5.js",
  "ripemd160",
  "sha.js",
  "cipher-base",
  "des.js",
  "diffie-hellman",
  "miller-rabin",
  "public-encrypt",
  "randombytes",
  "randomfill",
  "parse-asn1",
  "asn1.js",
  "minimalistic-assert",
  "minimalistic-crypto-utils",
  "hmac-drbg",
  "hash.js",
  "brorand",
  "elliptic",
  "bn.js",
  "inherits"
];
var POPULAR_PYPI = [
  "requests",
  "urllib3",
  "certifi",
  "charset-normalizer",
  "idna",
  "setuptools",
  "pip",
  "wheel",
  "six",
  "python-dateutil",
  "pytz",
  "numpy",
  "pandas",
  "scipy",
  "matplotlib",
  "pillow",
  "boto3",
  "botocore",
  "s3transfer",
  "jmespath",
  "pyyaml",
  "jinja2",
  "markupsafe",
  "click",
  "flask",
  "django",
  "fastapi",
  "starlette",
  "uvicorn",
  "gunicorn",
  "pydantic",
  "pydantic-core",
  "typing-extensions",
  "packaging",
  "attrs",
  "pluggy",
  "pytest",
  "coverage",
  "tox",
  "black",
  "isort",
  "flake8",
  "mypy",
  "pylint",
  "ruff",
  "poetry",
  "virtualenv",
  "pipenv",
  "twine",
  "cryptography",
  "cffi",
  "pycparser",
  "pyopenssl",
  "bcrypt",
  "paramiko",
  "pynacl",
  "redis",
  "celery",
  "kombu",
  "amqp",
  "vine",
  "sqlalchemy",
  "alembic",
  "psycopg2",
  "psycopg2-binary",
  "pymysql",
  "pymongo",
  "asyncpg",
  "aiosqlite",
  "httpx",
  "httpcore",
  "h11",
  "anyio",
  "sniffio",
  "aiohttp",
  "aiosignal",
  "frozenlist",
  "multidict",
  "yarl",
  "beautifulsoup4",
  "soupsieve",
  "lxml",
  "html5lib",
  "webencodings",
  "scrapy",
  "selenium",
  "playwright",
  "openpyxl",
  "xlsxwriter",
  "xlrd",
  "python-docx",
  "pypdf",
  "pypdf2",
  "reportlab",
  "pdfminer.six",
  "scikit-learn",
  "scikit-image",
  "statsmodels",
  "seaborn",
  "plotly",
  "bokeh",
  "sympy",
  "networkx",
  "tensorflow",
  "torch",
  "torchvision",
  "keras",
  "transformers",
  "tokenizers",
  "huggingface-hub",
  "safetensors",
  "opencv-python",
  "imageio",
  "tqdm",
  "rich",
  "colorama",
  "pygments",
  "tabulate",
  "prettytable",
  "termcolor",
  "python-dotenv",
  "toml",
  "tomli",
  "tomli-w",
  "jsonschema",
  "jsonschema-specifications",
  "referencing",
  "rpds-py",
  "protobuf",
  "grpcio",
  "googleapis-common-protos",
  "google-auth",
  "google-api-core",
  "google-cloud-storage",
  "azure-core",
  "azure-storage-blob",
  "openai",
  "anthropic",
  "langchain",
  "tiktoken",
  "sentencepiece",
  "werkzeug",
  "itsdangerous",
  "blinker",
  "jinja2",
  "markupsafe",
  "wtforms",
  "flask-login",
  "flask-sqlalchemy",
  "flask-cors",
  "djangorestframework",
  "django-cors-headers",
  "django-filter",
  "gunicorn",
  "uvicorn",
  "hypercorn",
  "websockets",
  "websocket-client",
  "socketio",
  "python-socketio",
  "python-engineio",
  "channels",
  "pyjwt",
  "oauthlib",
  "requests-oauthlib",
  "authlib",
  "passlib",
  "argon2-cffi",
  "argon2-cffi-bindings",
  "rsa",
  "ecdsa",
  "pyasn1",
  "pyasn1-modules",
  "cachetools",
  "google-auth-oauthlib",
  "google-auth-httplib2",
  "httplib2",
  "pyparsing",
  "uritemplate",
  "oauth2client",
  "google-api-python-client",
  "decorator",
  "wrapt",
  "deprecated",
  "more-itertools",
  "toolz",
  "cytoolz",
  "sortedcontainers",
  "zipp",
  "importlib-metadata",
  "importlib-resources",
  "backports.zoneinfo",
  "tzdata",
  "tzlocal",
  "arrow",
  "pendulum",
  "babel",
  "humanize",
  "inflection",
  "python-slugify",
  "text-unidecode",
  "unidecode",
  "chardet",
  "charset-normalizer",
  "filelock",
  "platformdirs",
  "appdirs",
  "distlib",
  "pathspec",
  "mccabe",
  "pycodestyle",
  "pyflakes",
  "autopep8",
  "yapf",
  "isort",
  "bandit",
  "safety",
  "pip-audit",
  "pre-commit",
  "identify",
  "nodeenv",
  "cfgv",
  "virtualenv",
  "iniconfig",
  "exceptiongroup",
  "tomli",
  "pluggy",
  "pytest-cov",
  "pytest-asyncio",
  "pytest-mock",
  "pytest-xdist",
  "coverage",
  "hypothesis",
  "faker",
  "factory-boy",
  "freezegun",
  "responses",
  "requests-mock",
  "httpretty",
  "moto",
  "mock",
  "unittest2",
  "nose",
  "nose2",
  "doctest",
  "behave",
  "robotframework",
  "locust",
  "pytest-django",
  "sphinx",
  "sphinx-rtd-theme",
  "docutils",
  "myst-parser",
  "mkdocs",
  "mkdocs-material",
  "pdoc",
  "pydocstyle",
  "ipython",
  "ipykernel",
  "jupyter",
  "jupyterlab",
  "notebook",
  "nbformat",
  "nbclient",
  "nbconvert",
  "traitlets",
  "pyzmq",
  "tornado",
  "nest-asyncio",
  "jedi",
  "parso",
  "prompt-toolkit",
  "wcwidth",
  "matplotlib-inline",
  "debugpy",
  "psutil",
  "py-cpuinfo",
  "joblib",
  "threadpoolctl",
  "cloudpickle",
  "dill",
  "multiprocess",
  "loky",
  "futures",
  "greenlet",
  "gevent",
  "eventlet",
  "uvloop",
  "httptools",
  "watchfiles",
  "watchdog",
  "pyinotify",
  "orjson",
  "ujson",
  "simplejson",
  "msgpack",
  "cbor2",
  "pyyaml",
  "ruamel.yaml",
  "tomlkit",
  "xmltodict",
  "defusedxml",
  "marshmallow",
  "cerberus",
  "voluptuous",
  "schema",
  "pydantic-settings",
  "dynaconf",
  "hydra-core",
  "omegaconf",
  "typer",
  "fire",
  "docopt",
  "argparse",
  "click-plugins",
  "shellingham",
  "cleo",
  "crashtest",
  "dulwich",
  "gitpython",
  "gitdb",
  "smmap",
  "pygithub",
  "gitlab",
  "atlassian-python-api",
  "jira",
  "slack-sdk",
  "slack-bolt",
  "stripe",
  "twilio",
  "sendgrid",
  "mailchimp",
  "boto",
  "awscli",
  "s3fs",
  "gcsfs",
  "fsspec",
  "adlfs",
  "minio",
  "docker",
  "kubernetes",
  "ansible",
  "fabric",
  "invoke",
  "paramiko",
  "scp",
  "pexpect",
  "ptyprocess",
  "sh",
  "plumbum",
  "supervisor",
  "circus",
  "flower",
  "dramatiq",
  "rq",
  "huey",
  "apscheduler",
  "schedule",
  "croniter",
  "arrow",
  "elasticsearch",
  "opensearch-py",
  "pymongo",
  "motor",
  "cassandra-driver",
  "neo4j",
  "redis",
  "hiredis",
  "fakeredis",
  "sqlalchemy",
  "databases",
  "tortoise-orm",
  "peewee",
  "pony",
  "sqlmodel",
  "piccolo",
  "ormar",
  "encode-databases",
  "alembic",
  "mako",
  "markupsafe",
  "sqlparse",
  "greenlet",
  "typing-extensions",
  "numpy",
  "pandas",
  "polars",
  "pyarrow",
  "dask",
  "modin",
  "vaex",
  "duckdb",
  "numba",
  "llvmlite",
  "cython",
  "scipy",
  "sympy",
  "mpmath",
  "statsmodels",
  "patsy",
  "scikit-learn",
  "xgboost",
  "lightgbm",
  "catboost",
  "shap",
  "matplotlib",
  "seaborn",
  "plotly",
  "bokeh",
  "altair",
  "holoviews",
  "panel",
  "dash",
  "streamlit",
  "gradio",
  "shiny",
  "pillow",
  "opencv-python",
  "imageio",
  "scikit-image",
  "tifffile",
  "pywavelets",
  "rawpy",
  "wand",
  "nltk",
  "spacy",
  "gensim",
  "textblob",
  "wordcloud",
  "langdetect",
  "polyglot",
  "stanza",
  "flair",
  "sentence-transformers",
  "transformers",
  "datasets",
  "accelerate",
  "evaluate",
  "peft",
  "trl",
  "diffusers",
  "safetensors",
  "huggingface-hub",
  "torch",
  "torchvision",
  "torchaudio",
  "tensorflow",
  "keras",
  "jax",
  "jaxlib",
  "onnx",
  "onnxruntime",
  "tflite",
  "openai",
  "anthropic",
  "langchain",
  "langchain-core",
  "langchain-community",
  "llama-index",
  "chromadb",
  "faiss-cpu",
  "tiktoken",
  "sentencepiece",
  "tokenizers",
  "protobuf",
  "grpcio",
  "flatbuffers",
  "fastapi",
  "starlette",
  "uvicorn",
  "pydantic",
  "httpx",
  "anyio",
  "sniffio",
  "h11",
  "httpcore",
  "email-validator",
  "python-multipart",
  "orjson",
  "ujson",
  "jinja2",
  "itsdangerous",
  "aiofiles",
  "python-jose",
  "passlib",
  "bcrypt",
  "flask",
  "werkzeug",
  "django",
  "asgiref",
  "sqlparse",
  "gunicorn",
  "whitenoise",
  "dj-database-url",
  "requests",
  "urllib3",
  "certifi",
  "idna",
  "charset-normalizer",
  "httpx",
  "aiohttp",
  "urllib3",
  "pycurl",
  "beautifulsoup4",
  "lxml",
  "soupsieve",
  "html5lib",
  "cssselect",
  "pyquery",
  "parsel",
  "w3lib",
  "scrapy",
  "selenium",
  "playwright",
  "pyppeteer",
  "mechanicalsoup",
  "robobrowser",
  "requests-html",
  "cryptography",
  "pyopenssl",
  "cffi",
  "pycparser",
  "bcrypt",
  "pynacl",
  "paramiko",
  "pyjwt",
  "cryptography",
  "python-dateutil",
  "pytz",
  "tzdata",
  "arrow",
  "pendulum",
  "maya",
  "delorean",
  "moment",
  "dateparser",
  "parsedatetime",
  "click",
  "typer",
  "rich",
  "colorama",
  "tqdm",
  "alive-progress",
  "progressbar2",
  "halo",
  "yaspin",
  "blessed",
  "tabulate",
  "prettytable",
  "texttable",
  "terminaltables",
  "pygments",
  "colorlog",
  "loguru",
  "structlog",
  "python-json-logger",
  "pytest",
  "unittest",
  "nose",
  "coverage",
  "tox",
  "nox",
  "hypothesis",
  "mock",
  "faker",
  "freezegun",
  "responses",
  "black",
  "ruff",
  "flake8",
  "pylint",
  "mypy",
  "isort",
  "autopep8",
  "yapf",
  "bandit",
  "pydocstyle",
  "vulture",
  "poetry",
  "pip",
  "setuptools",
  "wheel",
  "build",
  "twine",
  "pipenv",
  "virtualenv",
  "hatch",
  "flit",
  "pdm",
  "uv",
  "pyyaml",
  "toml",
  "tomli",
  "jsonschema",
  "cerberus",
  "marshmallow",
  "voluptuous",
  "attrs",
  "cattrs",
  "dataclasses-json",
  "sqlalchemy",
  "alembic",
  "psycopg",
  "psycopg2-binary",
  "asyncpg",
  "pymysql",
  "mysqlclient",
  "pymongo",
  "redis",
  "motor",
  "celery",
  "kombu",
  "billiard",
  "vine",
  "amqp",
  "flower",
  "redis",
  "rq",
  "dramatiq",
  "huey",
  "boto3",
  "botocore",
  "awscli",
  "s3transfer",
  "aiobotocore",
  "aioboto3",
  "moto",
  "localstack",
  "google-cloud-storage",
  "google-cloud-bigquery",
  "google-cloud-pubsub",
  "google-auth",
  "googleapis-common-protos",
  "azure-identity",
  "azure-storage-blob",
  "azure-keyvault-secrets",
  "msal",
  "adal",
  "pandas",
  "numpy",
  "openpyxl",
  "xlsxwriter",
  "xlrd",
  "pyxlsb",
  "odfpy",
  "tables",
  "h5py",
  "zarr",
  "netcdf4",
  "pillow",
  "qrcode",
  "python-barcode",
  "reportlab",
  "pypdf",
  "pikepdf",
  "pdfplumber",
  "pymupdf",
  "camelot-py",
  "python-docx",
  "python-pptx",
  "docx2txt",
  "mammoth",
  "striprtf",
  "extract-msg",
  "networkx",
  "igraph",
  "graph-tool",
  "pyvis",
  "pydot",
  "graphviz",
  "sympy",
  "mpmath",
  "gmpy2",
  "numexpr",
  "bottleneck",
  "sparse",
  "opt-einsum",
  "shapely",
  "fiona",
  "geopandas",
  "pyproj",
  "rasterio",
  "folium",
  "cartopy",
  "basemap",
  "geojson",
  "h3",
  "biopython",
  "pysam",
  "scanpy",
  "anndata",
  "loompy",
  "mygene",
  "pygame",
  "pyglet",
  "arcade",
  "panda3d",
  "moderngl",
  "pyopengl",
  "pyqt5",
  "pyqt6",
  "pyside2",
  "pyside6",
  "wxpython",
  "kivy",
  "dearpygui",
  "customtkinter",
  "pyautogui",
  "pynput",
  "pyinstaller",
  "cx-freeze",
  "py2exe",
  "nuitka",
  "briefcase",
  "shiv",
  "pex",
  "sentry-sdk",
  "rollbar",
  "bugsnag",
  "newrelic",
  "ddtrace",
  "opentelemetry-api",
  "opentelemetry-sdk",
  "prometheus-client",
  "python-decouple",
  "python-dotenv",
  "environs",
  "dynaconf",
  "pydantic-settings",
  "configparser",
  "python-dotenv",
  "marshmallow",
  "apispec",
  "flasgger",
  "drf-yasg",
  "drf-spectacular",
  "connexion",
  "graphene",
  "strawberry-graphql",
  "ariadne",
  "graphene-django",
  "tartiflette",
  "zeep",
  "suds",
  "spyne",
  "xmlrpc",
  "rpyc",
  "pyro4",
  "pika",
  "kombu",
  "confluent-kafka",
  "kafka-python",
  "aiokafka",
  "pulsar-client",
  "nats-py",
  "pymemcache",
  "python-memcached",
  "diskcache",
  "cachetools",
  "dogpile.cache",
  "beaker",
  "redis",
  "passlib",
  "bcrypt",
  "argon2-cffi",
  "pyotp",
  "qrcode",
  "cryptography",
  "fernet",
  "email-validator",
  "validate-email",
  "phonenumbers",
  "pycountry",
  "babel",
  "iso3166",
  "python-stdnum",
  "humanize",
  "inflection",
  "case-converter",
  "stringcase",
  "python-slugify",
  "unidecode",
  "ftfy",
  "clean-text",
  "chardet",
  "cchardet",
  "charset-normalizer",
  "ftfy",
  "regex",
  "re2",
  "hyperscan",
  "psutil",
  "distro",
  "platformdirs",
  "appdirs",
  "py-cpuinfo",
  "gputil",
  "nvidia-ml-py",
  "pynvml",
  "filelock",
  "portalocker",
  " fasteners",
  "tendo",
  "pid",
  "daemonize",
  "python-daemon",
  "supervisor",
  "schedule",
  "apscheduler",
  "croniter",
  "rq-scheduler",
  "celery-beat",
  "timeloop",
  "schedule",
  "tenacity",
  "retrying",
  "backoff",
  "retry",
  "stamina",
  "more-itertools",
  "itertools",
  "toolz",
  "cytoolz",
  "funcy",
  "boltons",
  "fn",
  "returns",
  "pymonad",
  "attrs",
  "cattrs",
  "dataclasses",
  "pydantic",
  "marshmallow",
  "typedload",
  "mashumaro",
  "serde",
  "orjson",
  "ujson",
  "rapidjson",
  "simplejson",
  "msgpack",
  "bson",
  "cbor",
  "pickle5",
  "dill",
  "cloudpickle",
  "joblib",
  "pyarrow",
  "fastparquet",
  "polars",
  "duckdb",
  "ibis-framework",
  "vaex",
  "modin",
  "dask",
  "ray",
  "pyspark",
  "koalas",
  "sqlalchemy",
  "pandas",
  "numpy",
  "scipy",
  "matplotlib",
  "seaborn",
  "scikit-learn",
  "statsmodels",
  "xgboost",
  "jupyter",
  "notebook",
  "jupyterlab",
  "ipython",
  "ipykernel",
  "nbconvert",
  "papermill",
  "voila",
  "panel",
  "streamlit",
  "dash",
  "gradio",
  "shiny",
  "panel",
  "bokeh",
  "plotly",
  "altair",
  "holoviews",
  "fastapi",
  "uvicorn",
  "starlette",
  "httpx",
  "pydantic",
  "sqlmodel",
  "tortoise-orm",
  "databases",
  "django",
  "djangorestframework",
  "django-filter",
  "django-cors-headers",
  "celery",
  "gunicorn",
  "whitenoise",
  "flask",
  "flask-restful",
  "flask-sqlalchemy",
  "flask-migrate",
  "flask-login",
  "flask-wtf",
  "flask-cors",
  "flask-mail",
  "requests",
  "beautifulsoup4",
  "scrapy",
  "selenium",
  "playwright",
  "httpx",
  "aiohttp",
  "lxml",
  "parsel",
  "pillow",
  "opencv-python",
  "numpy",
  "torch",
  "tensorflow",
  "transformers",
  "scikit-learn",
  "pandas",
  "pytest",
  "black",
  "ruff",
  "mypy",
  "flake8",
  "isort",
  "pylint",
  "coverage",
  "tox",
  "pre-commit",
  "poetry",
  "pip"
];
var TYPOSQUAT_ALLOWLIST = /* @__PURE__ */ new Set([
  "preact",
  "preact-render-to-string",
  "reacts",
  "lodash-es",
  "lodash.isequal",
  "lodash.debounce",
  "lodash.merge",
  "vuex",
  "pinia",
  "nest",
  "next-auth",
  "nuxt",
  "vite",
  "vitest",
  "jest",
  "jiti",
  "tsup",
  "tsx",
  "ts-node",
  "express-session",
  "koa",
  "koa-router",
  "hono",
  "polka",
  "micro",
  "fastify",
  "restify",
  "colorette",
  "kleur",
  "picocolors",
  "yoctocolors",
  "ansi-colors",
  "chalk",
  "colors",
  "ms",
  "qs",
  "debug",
  "depd",
  "ee-first",
  "fresh",
  "vary",
  "etag",
  "mime",
  "send",
  "destroy",
  "undici",
  "got",
  "ky",
  "phin",
  "needle",
  "axios",
  "wreck",
  "bent",
  "wretch",
  "uuid",
  "nanoid",
  "cuid",
  "ulid",
  "ksuid",
  "shortid",
  "yargs",
  "meow",
  "mri",
  "arg",
  "cac",
  "sade",
  "clipanion",
  "ora",
  "yocto-spinner",
  "nanospinner",
  "listr",
  "listr2",
  "dotenv",
  "dotenv-expand",
  "envalid",
  "convict",
  "nconf",
  "zod",
  "yup",
  "joi",
  "ajv",
  "superstruct",
  "io-ts",
  "valibot",
  "rxjs",
  "most",
  "xstream",
  "kefir",
  "immer",
  "mutative",
  "seamless-immutable",
  "dayjs",
  "luxon",
  "fecha",
  "ms",
  "ws",
  "uws",
  "sockjs",
  "primus",
  "pg",
  "mysql",
  "mysql2",
  "mariadb",
  "sqlite3",
  "tedious",
  "mssql",
  "redis",
  "ioredis",
  "hiredis",
  "mongodb",
  "mongoose",
  "monk",
  "prisma",
  "knex",
  "sequelize",
  "typeorm",
  "objection",
  "bookshelf",
  "eslint",
  "stylelint",
  "prettier",
  "biome",
  "oxlint",
  "rome",
  "webpack",
  "rollup",
  "esbuild",
  "parcel",
  "vite",
  "rspack",
  "farm",
  "tsup",
  "unbuild",
  "mocha",
  "chai",
  "sinon",
  "ava",
  "tap",
  "uvu",
  "jasmine",
  "vitest",
  "jest",
  "cypress",
  "playwright",
  "puppeteer",
  "webdriverio",
  "nightwatch",
  "testcafe",
  "electron",
  "tauri",
  "neutralino",
  "three",
  "d3",
  "chart.js",
  "echarts",
  "recharts",
  "victory",
  "sass",
  "less",
  "stylus",
  "postcss",
  "lightningcss",
  "tailwindcss",
  "bootstrap",
  "bulma",
  "unocss",
  "graphql",
  "urql",
  "relay-runtime",
  "swr",
  "stripe",
  "twilio",
  "openai",
  "replicate",
  "sharp",
  "jimp",
  "canvas",
  "gm",
  "cheerio",
  "jsdom",
  "linkedom",
  "parse5",
  "htmlparser2",
  "marked",
  "remark",
  "rehype",
  "showdown",
  "turndown",
  "yaml",
  "js-yaml",
  "toml",
  "json5",
  "jsonc-parser",
  "glob",
  "globby",
  "fast-glob",
  "tinyglobby",
  "fdir",
  "execa",
  "shelljs",
  "zx",
  "gulp",
  "grunt",
  "husky",
  "lint-staged",
  "simple-git-hooks",
  "lefthook",
  "semver",
  "compare-versions",
  "semver-compare",
  "commander",
  "caporal",
  "oclif",
  "clipanion",
  "inquirer",
  "prompts",
  "enquirer",
  "@inquirer/prompts",
  "winston",
  "pino",
  "bunyan",
  "log4js",
  "consola",
  "signale",
  "roarr",
  "helmet",
  "cors",
  "compression",
  "morgan",
  "csurf",
  "hpp",
  "passport",
  "jsonwebtoken",
  "jose",
  "bcrypt",
  "bcryptjs",
  "argon2",
  "nodemailer",
  "mjml",
  "juice",
  "multer",
  "formidable",
  "busboy",
  "multiparty",
  "socket.io",
  "engine.io",
  "mqtt",
  "amqplib",
  "kafkajs",
  "bull",
  "bullmq",
  "aws-sdk",
  "firebase",
  "googleapis",
  "@supabase/supabase-js",
  "react-dom",
  "react-router",
  "react-redux",
  "react-query",
  "react-hook-form",
  "react-intl",
  "vue-router",
  "vuex",
  "pinia",
  "nuxt",
  "@types/node",
  "@types/react",
  "@types/react-dom",
  "@types/lodash",
  "@types/express",
  "@babel/core",
  "@babel/parser",
  "@babel/types",
  "@babel/runtime",
  "@babel/traverse",
  "@babel/generator",
  "typescript",
  "tslib",
  "@types/node",
  "core-js",
  "regenerator-runtime",
  "zone.js",
  "classnames",
  "clsx",
  "classcat",
  "class-variance-authority",
  "prop-types",
  "hoist-non-react-statics",
  "react-is",
  "scheduler",
  "loose-envify",
  "js-tokens",
  "object-assign",
  "xtend",
  "extend",
  "deepmerge",
  "merge-options",
  "minimist",
  "minimatch",
  "braces",
  "micromatch",
  "picomatch",
  "anymatch",
  "glob-parent",
  "rimraf",
  "mkdirp",
  "fs-extra",
  "graceful-fs",
  "universalify",
  "jsonfile",
  "chokidar",
  "watchpack",
  "sane",
  "nsfw",
  "fsevents",
  "cross-env",
  "cross-spawn",
  "which",
  "npm-run-all",
  "concurrently",
  "npm-run-all2",
  "nodemon",
  "ts-node-dev",
  "tsx",
  "pm2",
  "lerna",
  "nx",
  "turbo",
  "changesets",
  "rush",
  "lage",
  "standard-version",
  "semantic-release",
  "release-it",
  "np",
  "commitlint",
  "commitizen",
  "cz-conventional-changelog",
  "lint-staged",
  "pretty-quick",
  "husky",
  "source-map",
  "source-map-support",
  "convert-source-map",
  "sourcemap-codec",
  "terser",
  "uglify-js",
  "esbuild",
  "swc",
  "@swc/core",
  "sucrase",
  "babel-loader",
  "acorn",
  "acorn-walk",
  "espree",
  "esprima",
  "estraverse",
  "escodegen",
  "esutils",
  "postcss",
  "autoprefixer",
  "cssnano",
  "postcss-loader",
  "css-loader",
  "style-loader",
  "sass-loader",
  "less-loader",
  "resolve-url-loader",
  "html-webpack-plugin",
  "mini-css-extract-plugin",
  "copy-webpack-plugin",
  "clean-webpack-plugin",
  "webpack-dev-server",
  "webpack-cli",
  "webpack-merge",
  "webpack-bundle-analyzer",
  "fork-ts-checker-webpack-plugin",
  "ts-loader",
  "babel-loader",
  "esbuild-loader",
  "@vitejs/plugin-react",
  "@vitejs/plugin-vue",
  "@vitejs/plugin-react-swc",
  "vite-plugin-pwa",
  "vite-tsconfig-paths",
  "rollup-plugin-dts",
  "@rollup/plugin-node-resolve",
  "@rollup/plugin-commonjs",
  "@rollup/plugin-typescript",
  "eslint-plugin-react",
  "eslint-plugin-import",
  "eslint-plugin-jsx-a11y",
  "eslint-plugin-react-hooks",
  "eslint-plugin-vue",
  "eslint-config-prettier",
  "eslint-plugin-prettier",
  "@typescript-eslint/parser",
  "@typescript-eslint/eslint-plugin",
  "typescript-eslint",
  "jest-environment-jsdom",
  "babel-jest",
  "ts-jest",
  "@swc/jest",
  "vitest",
  "@testing-library/react",
  "@testing-library/dom",
  "@testing-library/jest-dom",
  "@testing-library/user-event",
  "supertest",
  "nock",
  "msw",
  "sinon",
  "proxyquire",
  "mockdate",
  "timekeeper",
  "enzyme",
  "react-test-renderer",
  "@vue/test-utils",
  "playwright-core",
  "puppeteer-core",
  "@playwright/test",
  "selenium-webdriver",
  "chromedriver",
  "geckodriver",
  "edgedriver",
  // PyPI near-misses and legitimate short names
  "pip",
  "pipx",
  "uv",
  "pdm",
  "hatch",
  "flit",
  "poetry",
  "twine",
  "build",
  "wheel",
  "setuptools",
  "six",
  "attrs",
  "attr",
  "click",
  "cligj",
  "rich",
  "httpx",
  "httpcore",
  "h11",
  "h2",
  "hpack",
  "hyperframe",
  "anyio",
  "sniffio",
  "trio",
  "curio",
  "asks",
  "httpx",
  "flask",
  "fastapi",
  "starlette",
  "django",
  "falcon",
  "bottle",
  "tornado",
  "sanic",
  "quart",
  "litestar",
  "blacksheep",
  "numpy",
  "scipy",
  "pandas",
  "polars",
  "numba",
  "sympy",
  "statsmodels",
  "pillow",
  "pil",
  "imageio",
  "tifffile",
  "boto3",
  "botocore",
  "boto",
  "awscli",
  "aiobotocore",
  "pytest",
  "py",
  "pluggy",
  "iniconfig",
  "coverage",
  "tox",
  "nox",
  "black",
  "ruff",
  "flake8",
  "mypy",
  "pylint",
  "isort",
  "yapf",
  "autopep8",
  "pyyaml",
  "yaml",
  "toml",
  "tomli",
  "tomllib",
  "tomlkit",
  "jinja2",
  "markupsafe",
  "mako",
  "chameleon",
  "genshi",
  "requests",
  "urllib3",
  "certifi",
  "idna",
  "charset-normalizer",
  "chardet",
  "pycurl",
  "cryptography",
  "pyopenssl",
  "cffi",
  "pycparser",
  "bcrypt",
  "pynacl",
  "paramiko",
  "sqlalchemy",
  "alembic",
  "sqlmodel",
  "peewee",
  "pony",
  "tortoise-orm",
  "psycopg",
  "psycopg2",
  "psycopg2-binary",
  "asyncpg",
  "pymysql",
  "pymongo",
  "redis",
  "motor",
  "celery",
  "kombu",
  "billiard",
  "vine",
  "amqp",
  "flower",
  "pydantic",
  "pydantic-core",
  "pydantic-settings",
  "annotated-types",
  "typing-extensions",
  "typing-inspection",
  "packaging",
  "pyparsing",
  "platformdirs",
  "filelock",
  "distlib",
  "virtualenv",
  "tqdm",
  "colorama",
  "pygments",
  "tabulate",
  "termcolor",
  "python-dotenv",
  "python-dateutil",
  "pytz",
  "tzdata",
  "tzlocal",
  "beautifulsoup4",
  "bs4",
  "soupsieve",
  "lxml",
  "html5lib",
  "webencodings",
  "scrapy",
  "selenium",
  "playwright",
  "pyppeteer",
  "openpyxl",
  "xlsxwriter",
  "xlrd",
  "xlwt",
  "et-xmlfile",
  "matplotlib",
  "seaborn",
  "plotly",
  "bokeh",
  "altair",
  "scikit-learn",
  "sklearn",
  "scikit-image",
  "skimage",
  "tensorflow",
  "torch",
  "keras",
  "jax",
  "transformers",
  "tokenizers",
  "opencv-python",
  "opencv-contrib-python",
  "cv2",
  "protobuf",
  "grpcio",
  "grpcio-tools",
  "google-auth",
  "googleapis-common-protos",
  "proto-plus",
  "werkzeug",
  "itsdangerous",
  "blinker",
  "wtforms",
  "uvicorn",
  "gunicorn",
  "hypercorn",
  "waitress",
  "daphne",
  "websockets",
  "websocket-client",
  "wsproto",
  "pyjwt",
  "jwt",
  "oauthlib",
  "authlib",
  "passlib",
  "decorator",
  "wrapt",
  "deprecated",
  "more-itertools",
  "toolz",
  "zipp",
  "importlib-metadata",
  "importlib-resources",
  "zipp",
  "jsonschema",
  "referencing",
  "rpds-py",
  "jsonschema-specifications",
  "orjson",
  "ujson",
  "simplejson",
  "msgpack",
  "rapidjson",
  "aiohttp",
  "aiosignal",
  "frozenlist",
  "multidict",
  "yarl",
  "async-timeout",
  "aiosqlite",
  "greenlet",
  "gevent",
  "eventlet",
  "uvloop",
  "httptools",
  "watchfiles",
  "psutil",
  "joblib",
  "threadpoolctl",
  "cloudpickle",
  "dill",
  "loky",
  "ipython",
  "ipykernel",
  "jupyter",
  "jupyterlab",
  "notebook",
  "traitlets",
  "jedi",
  "parso",
  "sphinx",
  "docutils",
  "mkdocs",
  "pdoc",
  "pre-commit",
  "identify",
  "nodeenv",
  "cfgv",
  "virtualenv",
  "faker",
  "factory-boy",
  "freezegun",
  "responses",
  "moto",
  "mock",
  "sentry-sdk",
  "newrelic",
  "ddtrace",
  "prometheus-client",
  "stripe",
  "twilio",
  "openai",
  "anthropic",
  "langchain",
  "tiktoken",
  "docker",
  "kubernetes",
  "ansible",
  "fabric",
  "invoke",
  "pexpect",
  "ptyprocess",
  "gitpython",
  "gitdb",
  "smmap",
  "dulwich",
  "pygithub",
  "elasticsearch",
  "opensearch-py",
  "pymongo",
  "networkx",
  "shapely",
  "pyproj",
  "geopandas",
  "fiona",
  "rasterio",
  "folium",
  "nltk",
  "spacy",
  "gensim",
  "textblob",
  "pygame",
  "pyqt5",
  "pyside6",
  "kivy",
  "pyautogui",
  "pyinstaller",
  "nuitka",
  "cx-freeze",
  "arrow",
  "pendulum",
  "humanize",
  "inflection",
  "python-slugify",
  "unidecode",
  "ftfy",
  "tenacity",
  "retrying",
  "backoff",
  "cachetools",
  "filelock",
  "portalocker",
  "loguru",
  "structlog",
  "colorlog",
  "python-json-logger",
  "typer",
  "fire",
  "docopt",
  "shellingham",
  "cleo",
  "hydra-core",
  "omegaconf",
  "dynaconf",
  "environs",
  "python-decouple",
  "marshmallow",
  "cerberus",
  "voluptuous",
  "schema",
  "cattrs",
  "email-validator",
  "phonenumbers",
  "pycountry",
  "babel",
  "regex",
  "chardet",
  "ftfy",
  "unidecode",
  "distro",
  "py-cpuinfo",
  "platformdirs",
  "appdirs",
  "schedule",
  "apscheduler",
  "croniter",
  "dask",
  "ray",
  "pyspark",
  "duckdb",
  "pyarrow",
  "fastparquet",
  "ibis-framework",
  "streamlit",
  "dash",
  "gradio",
  "panel",
  "voila",
  "huggingface-hub",
  "safetensors",
  "accelerate",
  "datasets",
  "diffusers",
  "peft",
  "sentencepiece",
  "sentence-transformers",
  "onnx",
  "onnxruntime",
  "python-multipart",
  "aiofiles",
  "python-jose",
  "email-validator",
  "asgiref",
  "sqlparse",
  "whitenoise",
  "dj-database-url",
  "django-filter",
  "flask-cors",
  "flask-login",
  "flask-sqlalchemy",
  "djangorestframework",
  "requests-oauthlib",
  "google-auth-oauthlib",
  "msal",
  "rsa",
  "ecdsa",
  "pyasn1",
  "pyasn1-modules",
  "uritemplate",
  "httplib2",
  "oauth2client",
  "pathspec",
  "mccabe",
  "pycodestyle",
  "pyflakes",
  "bandit",
  "exceptiongroup",
  "pytest-cov",
  "pytest-asyncio",
  "pytest-mock",
  "nbformat",
  "nbclient",
  "nbconvert",
  "pyzmq",
  "prompt-toolkit",
  "wcwidth",
  "debugpy",
  "watchdog",
  "pyinotify",
  "ruamel.yaml",
  "xmltodict",
  "defusedxml",
  "s3fs",
  "gcsfs",
  "fsspec",
  "minio",
  "s3transfer",
  "jmespath",
  "confluent-kafka",
  "kafka-python",
  "pika",
  "aiokafka",
  "zeep",
  "graphene",
  "strawberry-graphql",
  "shap",
  "lightgbm",
  "catboost",
  "xgboost",
  "pymupdf",
  "pdfplumber",
  "pikepdf",
  "pypdf",
  "pypdf2",
  "reportlab",
  "pdfminer.six",
  "python-docx",
  "python-pptx",
  "mammoth",
  "qrcode",
  "python-barcode",
  "biopython",
  "pysam",
  "cython",
  "llvmlite",
  "mpmath",
  "numexpr",
  "bottleneck",
  "jupyterlab",
  "nbformat",
  "ipywidgets",
  "widgetsnbextension",
  "jupyter-client",
  "jupyter-core",
  "matplotlib-inline",
  "stack-data",
  "executing",
  "asttokens",
  "pure-eval",
  "wcwidth",
  "comm",
  "nest-asyncio",
  "tornado",
  "pyzmq",
  "argon2-cffi",
  "argon2-cffi-bindings",
  "cffi",
  "soupsieve",
  "webencodings",
  "html5lib",
  "charset-normalizer",
  "idna",
  "certifi",
  "urllib3",
  "annotated-types",
  "typing-extensions",
  "typing-inspection",
  "pydantic-core",
  "mdurl",
  "markdown-it-py",
  "rich",
  "pygments",
  "shellingham",
  "annotated-doc",
  "typer",
  "uvloop",
  "watchfiles",
  "websockets",
  "httptools",
  "python-dotenv",
  "pyyaml",
  "starlette",
  "uvicorn",
  "fastapi",
  "httpx",
  "sniffio",
  "anyio",
  "h11",
  "httpcore",
  "click",
  "colorama",
  "blinker",
  "itsdangerous",
  "werkzeug",
  "jinja2",
  "markupsafe",
  "setuptools",
  "wheel",
  "pip",
  "packaging"
]);

// packages/action/src/typosquat.mjs
var POPULAR = {
  npm: new Set(POPULAR_NPM.map((n) => n.toLowerCase())),
  pypi: new Set(POPULAR_PYPI.map((n) => normalizePy(n)))
};
function normalizePy(name) {
  return name.trim().toLowerCase().replace(/[-_.]+/g, "-");
}
function editDistance(a, b) {
  const al = a.length;
  const bl = b.length;
  if (a === b) return 0;
  if (al === 0) return bl;
  if (bl === 0) return al;
  const dp = Array.from({ length: al + 1 }, () => new Array(bl + 1).fill(0));
  for (let i = 0; i <= al; i++) dp[i][0] = i;
  for (let j = 0; j <= bl; j++) dp[0][j] = j;
  for (let i = 1; i <= al; i++) {
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[al][bl];
}
function stripSeparators(name) {
  return name.replace(/[-_.]/g, "");
}
var HOMOGLYPHS = { "0": "o", "1": "l", "3": "e", "5": "s", "@": "a", "$": "s" };
function dehomoglyph(name) {
  return name.replace(/[0135@$]/g, (ch) => HOMOGLYPHS[ch] || ch);
}
function detectTyposquat(ecosystem, rawName) {
  const eco = ecosystem === "pypi" ? "pypi" : "npm";
  let name = String(rawName || "").trim().toLowerCase();
  if (!name) return null;
  if (eco === "pypi") name = normalizePy(name);
  if (name.startsWith("@")) return null;
  if (name.length < 4) return null;
  const popular = POPULAR[eco];
  if (popular.has(name)) return null;
  if (TYPOSQUAT_ALLOWLIST.has(name)) return null;
  const stripped = stripSeparators(name);
  const homo = dehomoglyph(name);
  let best = null;
  for (const candidate of popular) {
    if (candidate.startsWith("@")) continue;
    if (candidate.length < 4) continue;
    if (Math.abs(candidate.length - name.length) > 2) continue;
    let reason = null;
    let distance = editDistance(name, candidate);
    if (stripped !== name || stripSeparators(candidate) !== candidate) {
      if (stripped === stripSeparators(candidate) && name !== candidate) {
        reason = "separator substitution";
        distance = Math.min(distance, 1);
      }
    }
    if (!reason && homo !== name && (homo === candidate || stripSeparators(homo) === stripSeparators(candidate))) {
      reason = "homoglyph substitution";
      distance = Math.min(distance, 1);
    }
    if (!reason && distance === 1 && Math.min(name.length, candidate.length) >= 5) {
      reason = "edit distance 1";
    }
    if (!reason && distance === 1 && name.length >= 5) {
      reason = "edit distance 1";
    }
    if (!reason) continue;
    if (!best || distance < best.distance || distance === best.distance && candidate.length > best.target.length) {
      best = { target: candidate, distance, reason };
    }
  }
  if (!best) return null;
  return best;
}

// packages/action/src/osv-live.mjs
var OSV_API = "https://api.osv.dev";
async function fetchJson(url, init, timeoutMs, fetchImpl) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...init, signal: ctrl.signal });
    if (!res.ok) throw new Error(`OSV HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}
function cvss3BaseScore(vector) {
  const m = {};
  for (const part of vector.split("/")) {
    const [k, v] = part.split(":");
    if (k && v) m[k] = v;
  }
  const AV = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 }[m.AV];
  const AC = { L: 0.77, H: 0.44 }[m.AC];
  const scopeChanged = m.S === "C";
  const PR = scopeChanged ? { N: 0.85, L: 0.68, H: 0.5 }[m.PR] : { N: 0.85, L: 0.62, H: 0.27 }[m.PR];
  const UI = { N: 0.85, R: 0.62 }[m.UI];
  const C = { H: 0.56, L: 0.22, N: 0 }[m.C];
  const I = { H: 0.56, L: 0.22, N: 0 }[m.I];
  const A = { H: 0.56, L: 0.22, N: 0 }[m.A];
  if ([AV, AC, PR, UI, C, I, A].some((x) => x === void 0)) return null;
  const iss = 1 - (1 - C) * (1 - I) * (1 - A);
  const impact = scopeChanged ? 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15) : 6.42 * iss;
  if (impact <= 0) return 0;
  const expl = 8.22 * AV * AC * PR * UI;
  let score = scopeChanged ? Math.min(1.08 * (impact + expl), 10) : Math.min(impact + expl, 10);
  score = Math.ceil(score * 10 - 1e-9) / 10;
  return score;
}
function classifyOsvSeverity(vuln) {
  if (String(vuln.id || "").startsWith("MAL-")) return { severity: "CRITICAL", type: "MALWARE", score: 10 };
  const label = String(vuln.database_specific?.severity || "").toUpperCase();
  let score = null;
  for (const s of vuln.severity || []) {
    if (s.type === "CVSS_V3" && typeof s.score === "string") {
      const v = cvss3BaseScore(s.score);
      if (v !== null) score = Math.max(score ?? 0, v);
    } else if (s.type === "CVSS_V4" && typeof s.score === "string") {
    }
  }
  if (score === null && Array.isArray(vuln.affected)) {
    for (const a of vuln.affected) {
      const l = String(a.database_specific?.severity || a.ecosystem_specific?.severity || "").toUpperCase();
      if (l === "CRITICAL") score = Math.max(score ?? 0, 9.5);
      else if (l === "HIGH") score = Math.max(score ?? 0, 7.5);
      else if (l === "MODERATE" || l === "MEDIUM") score = Math.max(score ?? 0, 5);
      else if (l === "LOW") score = Math.max(score ?? 0, 2);
    }
  }
  let severity;
  if (label === "CRITICAL") severity = "CRITICAL";
  else if (label === "HIGH") severity = "HIGH";
  else if (label === "MODERATE" || label === "MEDIUM") severity = "MEDIUM";
  else if (label === "LOW") severity = "LOW";
  else if (score !== null) severity = score >= 9 ? "CRITICAL" : score >= 7 ? "HIGH" : score >= 4 ? "MEDIUM" : "LOW";
  else severity = "MEDIUM";
  return { severity, type: "CVE", score };
}
async function queryOsvLive(dependencies, options = {}) {
  const fetchImpl = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 1e4;
  const maxDetails = options.maxDetails ?? 150;
  const known = options.knownIds ?? /* @__PURE__ */ new Set();
  const unique = /* @__PURE__ */ new Map();
  for (const d of dependencies) {
    if (!d.version || !/^\d/.test(String(d.version).replace(/^v/, ""))) continue;
    const eco = d.ecosystem === "pypi" ? "PyPI" : "npm";
    const key = `${d.ecosystem}|${d.normalizedName}|${d.version}`;
    if (!unique.has(key)) unique.set(key, { dep: d, eco });
  }
  const entries = Array.from(unique.values());
  if (entries.length === 0) return { findings: [], status: "ok", queried: 0 };
  const hits = [];
  let failures = 0;
  let lastError;
  for (let i = 0; i < entries.length; i += 500) {
    const chunk = entries.slice(i, i + 500);
    try {
      const data = await fetchJson(
        `${OSV_API}/v1/querybatch`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "user-agent": "install-guard-action" },
          body: JSON.stringify({
            queries: chunk.map(({ dep, eco }) => ({
              version: String(dep.version).replace(/^v/, ""),
              package: { name: dep.ecosystem === "pypi" ? dep.normalizedName : dep.name, ecosystem: eco }
            }))
          })
        },
        timeoutMs,
        fetchImpl
      );
      const results = Array.isArray(data.results) ? data.results : [];
      results.forEach((r, idx) => {
        const target = chunk[idx];
        if (!target) return;
        for (const v of r?.vulns || []) {
          if (v?.id) hits.push({ dep: target.dep, id: v.id });
        }
      });
    } catch (err) {
      failures++;
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  if (failures > 0 && hits.length === 0) {
    return { findings: [], status: "unavailable", queried: entries.length, error: lastError };
  }
  const idsToFetch = Array.from(new Set(hits.filter((h) => !known.has(`${h.id}|${h.dep.normalizedName}`)).map((h) => h.id)));
  const details = /* @__PURE__ */ new Map();
  let detailFailures = 0;
  const queue = idsToFetch.slice(0, maxDetails);
  const workers = Array.from({ length: Math.min(8, queue.length) }, async () => {
    while (queue.length) {
      const id = queue.shift();
      try {
        const v = await fetchJson(`${OSV_API}/v1/vulns/${encodeURIComponent(id)}`, { headers: { "user-agent": "install-guard-action" } }, timeoutMs, fetchImpl);
        details.set(id, v);
      } catch {
        detailFailures++;
      }
    }
  });
  await Promise.all(workers);
  const findings = [];
  const seen = /* @__PURE__ */ new Set();
  for (const { dep, id } of hits) {
    if (known.has(`${id}|${dep.normalizedName}`)) continue;
    const v = details.get(id);
    if (!v || v.withdrawn) continue;
    const key = `${id}|${dep.normalizedName}|${dep.version}|${dep.sourceFile}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cls = classifyOsvSeverity(v);
    const alias = (v.aliases || []).find((a) => String(a).startsWith("CVE-"));
    let fixedVersion;
    for (const a of v.affected || []) {
      const pkgName = String(a.package?.name || "").toLowerCase();
      if (pkgName && pkgName !== dep.normalizedName && pkgName !== String(dep.name).toLowerCase()) continue;
      for (const r of a.ranges || []) {
        for (const ev of r.events || []) {
          if (ev.fixed) {
            fixedVersion = ev.fixed;
            break;
          }
        }
        if (fixedVersion) break;
      }
      if (fixedVersion) break;
    }
    findings.push({
      id,
      alias,
      type: cls.type,
      severity: cls.severity,
      ecosystem: dep.ecosystem,
      package: dep.name,
      installedVersion: dep.version,
      fixedVersion,
      direct: dep.direct,
      summary: v.summary || (v.details ? String(v.details).split("\n")[0].slice(0, 160) : id),
      published: String(v.published || "").slice(0, 10),
      url: `https://osv.dev/vulnerability/${id}`,
      sourceFile: dep.sourceFile,
      line: dep.line,
      origin: "osv.dev"
    });
  }
  const status = failures > 0 || detailFailures > 0 || idsToFetch.length > maxDetails ? "partial" : "ok";
  return { findings, status, queried: entries.length, error: lastError };
}

// packages/action/src/scan.mjs
var ACTION_VERSION = "1.1.0";
var SKIP_DIRS = /* @__PURE__ */ new Set([
  "node_modules",
  ".git",
  ".hg",
  ".svn",
  "dist",
  "build",
  "out",
  "coverage",
  ".venv",
  "venv",
  "env",
  ".tox",
  ".nox",
  "__pycache__",
  "site-packages",
  ".next",
  ".nuxt",
  ".cache",
  "vendor",
  "bower_components",
  ".yarn",
  ".pnpm-store",
  "target"
]);
var LOCKFILE_NAMES = /* @__PURE__ */ new Set(["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "poetry.lock", "uv.lock"]);
function discoverManifests(rootDir, options = {}) {
  const maxFiles = options.maxFiles ?? 500;
  const found = [];
  const stack = [rootDir];
  while (stack.length && found.length < maxFiles) {
    const dir = stack.pop();
    let entries;
    try {
      entries = import_node_fs.default.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      const full = import_node_path.default.join(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        if (e.isSymbolicLink()) continue;
        stack.push(full);
        continue;
      }
      if (!e.isFile()) continue;
      const lower = e.name.toLowerCase();
      if (lower === "package.json" || LOCKFILE_NAMES.has(lower) || lower === "pyproject.toml" || lower === "requirements.txt" || /^requirements[-_.a-z0-9]*\.txt$/.test(lower) || /^[a-z0-9_-]*requirements\.txt$/.test(lower)) {
        found.push(full);
      }
    }
  }
  return found.sort();
}
function loadIndex(dataDir, eco) {
  const gz = import_node_path.default.join(dataDir, `${eco}-index.json.gz`);
  return JSON.parse(import_node_zlib.default.gunzipSync(import_node_fs.default.readFileSync(gz)).toString("utf8"));
}
function resolveDataDir(actionRoot) {
  const candidates = [
    process.env.INSTALL_GUARD_DATA_DIR || "",
    import_node_path.default.join(actionRoot, "data")
  ].filter(Boolean);
  for (const dir of candidates) {
    if (import_node_fs.default.existsSync(import_node_path.default.join(dir, "npm-index.json.gz"))) return dir;
  }
  throw new Error("Install Guard OSV index not found (expected data/npm-index.json.gz in the action repository).");
}
var exactPinCache = /* @__PURE__ */ new Map();
function hasExactPin(dep) {
  const key = dep.sourceFile;
  if (!exactPinCache.has(key)) {
    try {
      exactPinCache.set(key, import_node_fs.default.readFileSync(import_node_path.default.resolve(process.env.GITHUB_WORKSPACE || process.cwd(), key), "utf8"));
    } catch {
      exactPinCache.set(key, "");
    }
  }
  const content = exactPinCache.get(key);
  const lines = content.split(/\r?\n/);
  const line = dep.line ? lines[dep.line - 1] || "" : content;
  return /(===|==)\s*v?0\.0\.0/.test(line);
}
function relPath(workspace, file) {
  const rel = import_node_path.default.relative(workspace, file).split(import_node_path.default.sep).join("/");
  return rel.startsWith("..") ? file.split(import_node_path.default.sep).join("/") : rel;
}
var SEVERITY_RANK = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
async function runScan(options) {
  const workspace = options.workspace;
  const scanRoot = import_node_path.default.resolve(workspace, options.path || ".");
  if (!import_node_fs.default.existsSync(scanRoot)) throw new Error(`Scan path does not exist: ${options.path}`);
  const ecosystems = new Set(options.ecosystems?.length ? options.ecosystems : ["npm", "pypi"]);
  const dataDir = resolveDataDir(options.actionRoot);
  const files = discoverManifests(scanRoot);
  const byDir = /* @__PURE__ */ new Map();
  for (const f of files) {
    const d = import_node_path.default.dirname(f);
    if (!byDir.has(d)) byDir.set(d, []);
    byDir.get(d).push(f);
  }
  const dependencies = [];
  const scriptFindings = [];
  const specFindings = [];
  const declared = [];
  const scannedFiles = [];
  const warnings = [];
  for (const [dir, dirFiles] of byDir) {
    const names = new Map(dirFiles.map((f) => [import_node_path.default.basename(f).toLowerCase(), f]));
    const npmLock = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock"].map((n) => names.get(n)).filter(Boolean);
    const pyLock = ["poetry.lock", "uv.lock"].map((n) => names.get(n)).filter(Boolean);
    const pkgJson = names.get("package.json");
    const pyproject = names.get("pyproject.toml");
    const read = (f) => import_node_fs.default.readFileSync(f, "utf8");
    const companion = {
      packageJson: pkgJson ? read(pkgJson) : void 0,
      pyprojectToml: pyproject ? read(pyproject) : void 0
    };
    if (ecosystems.has("npm")) {
      if (pkgJson) {
        const content = companion.packageJson;
        const rel = relPath(workspace, pkgJson);
        scannedFiles.push(rel);
        for (const s of auditPackageJsonScripts(content, rel)) {
          scriptFindings.push({ ...s, category: "install-script", ecosystem: "npm", package: import_node_path.default.basename(dir) });
        }
        const spec = auditPackageJsonSpecs(content, rel);
        if (spec.parseError) warnings.push(`Could not parse ${rel} as JSON`);
        specFindings.push(...spec.findings);
        declared.push(...spec.declared);
        if (npmLock.length === 0 && !spec.parseError) {
          try {
            for (const d of parseLockfile("package.json", content)) dependencies.push({ ...d, sourceFile: rel });
          } catch (err) {
            warnings.push(`Could not parse dependencies in ${rel}: ${err.message}`);
          }
        }
      }
      for (const lf of npmLock) {
        const rel = relPath(workspace, lf);
        scannedFiles.push(rel);
        try {
          for (const d of parseLockfile(import_node_path.default.basename(lf), read(lf), companion)) dependencies.push({ ...d, sourceFile: rel });
        } catch (err) {
          warnings.push(`Could not parse ${rel}: ${err.message}`);
        }
      }
    }
    if (ecosystems.has("pypi")) {
      for (const lf of pyLock) {
        const rel = relPath(workspace, lf);
        scannedFiles.push(rel);
        try {
          for (const d of parseLockfile(import_node_path.default.basename(lf), read(lf), companion)) dependencies.push({ ...d, sourceFile: rel });
        } catch (err) {
          warnings.push(`Could not parse ${rel}: ${err.message}`);
        }
      }
      for (const f of dirFiles) {
        const base = import_node_path.default.basename(f).toLowerCase();
        if (detectLockfileType(base) === "requirements.txt") {
          const rel = relPath(workspace, f);
          const content = read(f);
          scannedFiles.push(rel);
          try {
            for (const d of parseLockfile(base, content)) dependencies.push({ ...d, sourceFile: rel, direct: true });
          } catch (err) {
            warnings.push(`Could not parse ${rel}: ${err.message}`);
          }
          const audit = auditRequirementsSpecs(content, rel);
          specFindings.push(...audit.findings);
          declared.push(...audit.declared);
        }
      }
      if (pyproject) {
        const rel = relPath(workspace, pyproject);
        scannedFiles.push(rel);
        const parsed = parsePyprojectToml(companion.pyprojectToml, rel);
        specFindings.push(...parsed.findings);
        declared.push(...parsed.declared);
        if (pyLock.length === 0) {
          for (const d of parsed.declared) {
            const m = /^(?:==)?\s*v?(\d[A-Za-z0-9.!+_-]*)\s*$/.exec(String(d.spec).replace(/^["']|["']$/g, "").trim());
            dependencies.push({
              ecosystem: "pypi",
              name: d.name,
              normalizedName: d.normalizedName,
              version: m ? m[1] : "",
              direct: true,
              line: d.line,
              sourceFile: rel
            });
          }
        }
      }
    }
  }
  const depSeen = /* @__PURE__ */ new Set();
  const deps = [];
  for (const d of dependencies) {
    const key = `${d.ecosystem}|${d.normalizedName}|${d.version}|${d.sourceFile}`;
    if (depSeen.has(key)) continue;
    depSeen.add(key);
    deps.push(d);
  }
  const indexes = {};
  if (ecosystems.has("npm")) indexes.npm = loadIndex(dataDir, "npm");
  if (ecosystems.has("pypi")) indexes.pypi = loadIndex(dataDir, "pypi");
  const provider = createMemoryIndexProvider(indexes);
  let indexBuiltAt;
  try {
    indexBuiltAt = JSON.parse(import_node_fs.default.readFileSync(import_node_path.default.join(dataDir, "index-meta.json"), "utf8")).builtAt;
  } catch {
  }
  const versioned = deps.filter((d) => d.version && !(d.ecosystem === "pypi" && d.version === "0.0.0" && d.sourceFile.endsWith(".txt") && !hasExactPin(d)));
  const snapshot = scanDependencies(provider, versioned, scriptFindings, { tier: "pro", indexBuiltAt });
  let vulnFindings = snapshot.findings.map((f) => ({ ...f, origin: "osv-snapshot", category: f.type === "MALWARE" ? "malware" : "vulnerability" }));
  let live = { findings: [], status: "disabled", queried: 0 };
  if (options.liveOsv !== false) {
    const known = new Set(vulnFindings.map((f) => `${f.id}|${f.ecosystem === "pypi" ? f.package.toLowerCase().replace(/[-_.]+/g, "-") : f.package.toLowerCase()}`));
    for (const f of vulnFindings) if (f.alias) known.add(`${f.alias}|${f.package.toLowerCase()}`);
    live = await queryOsvLive(versioned, { knownIds: known, fetchFn: options.fetchFn, timeoutMs: options.osvTimeoutMs });
    for (const f of live.findings) {
      const dup = vulnFindings.some((g) => g.package.toLowerCase() === f.package.toLowerCase() && g.installedVersion === f.installedVersion && (g.id === f.id || g.alias === f.id || f.alias && g.alias === f.alias || g.id === f.alias));
      if (dup) continue;
      vulnFindings.push({ ...f, category: f.type === "MALWARE" ? "malware" : "vulnerability" });
    }
  }
  {
    const rank = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
    const groups = [];
    for (const f of vulnFindings) {
      const scope = f.ecosystem + "|" + String(f.package).toLowerCase() + "|" + f.installedVersion + "|" + f.sourceFile;
      const keys = new Set([f.id, f.alias].filter(Boolean));
      const summaryKey = String(f.summary || "").trim().toLowerCase();
      const group = groups.find((g2) => g2.scope === scope && ([...keys].some((k) => g2.keys.has(k)) || summaryKey && g2.summaries.has(summaryKey)));
      const g = group || { scope, keys: /* @__PURE__ */ new Set(), summaries: /* @__PURE__ */ new Set(), items: [] };
      if (!group) groups.push(g);
      for (const k of keys) g.keys.add(k);
      if (summaryKey) g.summaries.add(summaryKey);
      g.items.push(f);
    }
    vulnFindings = groups.map((g) => {
      const items = [...g.items].sort((a, b) => {
        if (a.type !== b.type) return a.type === "MALWARE" ? -1 : 1;
        const ag = a.id.startsWith("GHSA-") ? 1 : 0;
        const bg = b.id.startsWith("GHSA-") ? 1 : 0;
        if (ag !== bg) return bg - ag;
        return (rank[b.severity] || 0) - (rank[a.severity] || 0);
      });
      const keep = { ...items[0] };
      for (const it of items) {
        if ((rank[it.severity] || 0) > (rank[keep.severity] || 0)) keep.severity = it.severity;
        if (!keep.fixedVersion && it.fixedVersion) keep.fixedVersion = it.fixedVersion;
        if (!keep.alias && it.alias) keep.alias = it.alias;
        if (it.type === "MALWARE") keep.type = "MALWARE";
      }
      keep.category = keep.type === "MALWARE" ? "malware" : "vulnerability";
      return keep;
    });
  }
  const typoFindings = [];
  const typoSeen = /* @__PURE__ */ new Set();
  const typoCandidates = [
    ...declared,
    ...deps.filter((d) => d.direct).map((d) => ({ ...d, spec: d.version }))
  ];
  for (const c of typoCandidates) {
    if (!ecosystems.has(c.ecosystem)) continue;
    const key = `${c.ecosystem}|${c.normalizedName}`;
    if (typoSeen.has(key)) continue;
    typoSeen.add(key);
    const hit = detectTyposquat(c.ecosystem, c.name);
    if (!hit) continue;
    typoFindings.push({
      ruleId: "IG-TYPOSQUAT",
      severity: "HIGH",
      ecosystem: c.ecosystem,
      package: c.name,
      resembles: hit.target,
      reason: `"${c.name}" closely resembles the popular ${c.ecosystem} package "${hit.target}" (${hit.reason}); verify this is the intended dependency`,
      sourceFile: c.sourceFile,
      line: c.line,
      category: "typosquatting"
    });
  }
  const findings = [];
  for (const f of vulnFindings) {
    findings.push({
      ruleId: f.id,
      severity: f.severity,
      category: f.category,
      type: f.type,
      ecosystem: f.ecosystem,
      package: f.package,
      version: f.installedVersion,
      fixedVersion: f.fixedVersion,
      direct: f.direct,
      title: f.type === "MALWARE" ? `Malicious package ${f.package}@${f.installedVersion}` : `${f.severity} vulnerability in ${f.package}@${f.installedVersion}`,
      message: `${f.type === "MALWARE" ? "MALWARE" : f.severity}: ${f.package}@${f.installedVersion} (${f.ecosystem}, ${f.direct ? "direct" : "transitive"}) \u2014 ${f.summary}${f.fixedVersion ? ` Upgrade to >= ${f.fixedVersion}.` : ""}`,
      url: f.url,
      alias: f.alias,
      sourceFile: f.sourceFile,
      line: f.line,
      origin: f.origin
    });
  }
  for (const s of scriptFindings) {
    findings.push({
      ruleId: s.ruleId,
      severity: s.severity,
      category: "install-script",
      ecosystem: "npm",
      package: s.scriptName,
      title: `Risky ${s.scriptName} script`,
      message: `Risky ${s.scriptName} script: ${s.reason} (${s.scriptCommand})`,
      sourceFile: s.sourceFile,
      line: s.line,
      direct: true
    });
  }
  for (const t of typoFindings) {
    findings.push({
      ruleId: t.ruleId,
      severity: t.severity,
      category: t.category,
      ecosystem: t.ecosystem,
      package: t.package,
      title: `Possible typosquat of ${t.resembles}`,
      message: `Possible typosquatting: ${t.reason}`,
      sourceFile: t.sourceFile,
      line: t.line,
      direct: true
    });
  }
  for (const s of specFindings) {
    findings.push({
      ruleId: s.ruleId,
      severity: s.severity,
      category: s.category,
      ecosystem: s.ecosystem,
      package: s.package,
      title: s.ruleId === "IG-SPEC-UNPINNED" ? `Unpinned dependency ${s.package}` : `Non-registry dependency source for ${s.package}`,
      message: `${s.package}: ${s.reason} [${s.spec}]`,
      sourceFile: s.sourceFile,
      line: s.line,
      direct: true
    });
  }
  findings.sort(
    (a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || String(a.sourceFile).localeCompare(String(b.sourceFile)) || (a.line || 0) - (b.line || 0) || String(a.ruleId).localeCompare(String(b.ruleId))
  );
  return {
    scannedFiles: Array.from(new Set(scannedFiles)).sort(),
    dependencies: deps,
    findings,
    warnings,
    liveOsv: { status: live.status, queried: live.queried, error: live.error },
    indexBuiltAt
  };
}
function computeRiskScore(findings) {
  let score = 0;
  for (const f of findings) {
    if (f.category === "malware") score += 50;
    else if (f.severity === "CRITICAL") score += 30;
    else if (f.severity === "HIGH") score += 15;
    else if (f.severity === "MEDIUM") score += 4;
    else score += 1;
  }
  return Math.min(100, score);
}
var FAIL_LEVELS = ["none", "critical", "high", "medium", "low", "any"];
function shouldFail(findings, failOn) {
  const level = String(failOn || "high").toLowerCase();
  if (level === "none") return false;
  const threshold = { critical: 4, high: 3, medium: 2, low: 1, any: 1 }[level];
  if (!threshold) throw new Error(`Invalid fail-on value "${failOn}". Use one of: ${FAIL_LEVELS.join(", ")}`);
  return findings.some((f) => {
    if (level === "critical" && f.category === "malware") return true;
    return (SEVERITY_RANK[f.severity] || 0) >= threshold;
  });
}
function countBySeverity(findings) {
  const counts = { critical: 0, high: 0, medium: 0, low: 0, malware: 0 };
  for (const f of findings) {
    counts[String(f.severity).toLowerCase()] = (counts[String(f.severity).toLowerCase()] || 0) + 1;
    if (f.category === "malware") counts.malware++;
  }
  return counts;
}

// packages/action/src/report.mjs
var LINKS = {
  pro: "https://vortex4844.gumroad.com/l/qpdija",
  rapidapi: "https://rapidapi.com/minjaenova/api/npm-and-pypi-supply-chain-security",
  zyla: "https://zylalabs.com/api-marketplace/other/npm+and+pypi+supply+chain+security+api/17445",
  mcp: "dev.workers.minjae-nova.install-guard-mcp/install-guard",
  repo: "https://github.com/matkang/install-guard"
};
var RULE_META = {
  "IG-TYPOSQUAT": { name: "PossibleTyposquatting", description: "Dependency name closely resembles a popular package" },
  "IG-SPEC-GIT": { name: "GitDependencySource", description: "Dependency installed directly from a git/VCS source" },
  "IG-SPEC-URL": { name: "UrlDependencySource", description: "Dependency installed directly from a URL" },
  "IG-SPEC-UNPINNED": { name: "UnpinnedDependency", description: "Dependency is not pinned to an exact version" },
  "IG-SPEC-LOCAL": { name: "LocalPathDependency", description: "Dependency installed from a local path" }
};
function sarifLevel(f) {
  if (f.category === "malware" || f.severity === "CRITICAL") return "error";
  if (f.severity === "HIGH") return "warning";
  return "note";
}
function securitySeverity(f) {
  if (f.category === "malware") return "10.0";
  return { CRITICAL: "9.5", HIGH: "7.5", MEDIUM: "5.0", LOW: "2.0" }[f.severity] || "5.0";
}
function safeUri(file) {
  const uri = String(file || "").split("\\").join("/");
  return encodeURI(uri).replace(/#/g, "%23").replace(/\?/g, "%3F");
}
function buildSarif(findings, meta = {}) {
  const rules = /* @__PURE__ */ new Map();
  const results = [];
  for (const f of findings) {
    if (!rules.has(f.ruleId)) {
      const preset = RULE_META[f.ruleId];
      const isScript = f.category === "install-script";
      const name = preset?.name || (isScript ? "SuspiciousInstallScript" : f.category === "malware" ? "MaliciousPackage" : "VulnerableDependency");
      const rule = {
        id: f.ruleId,
        name,
        shortDescription: { text: (preset?.description || f.title || f.ruleId).slice(0, 120) },
        fullDescription: { text: f.message.slice(0, 1e3) },
        defaultConfiguration: { level: sarifLevel(f) },
        help: {
          text: `${f.message}

Install Guard: ${LINKS.repo}`,
          markdown: `${f.message}

[Install Guard](${LINKS.repo}) \xB7 [Pro](${LINKS.pro})`
        },
        properties: {
          tags: ["security", "supply-chain", f.ecosystem || "npm", f.category || "vulnerability"].filter(Boolean),
          "security-severity": securitySeverity(f),
          precision: f.category === "typosquatting" || f.category === "dependency-source" ? "medium" : "high"
        }
      };
      if (f.url) rule.helpUri = f.url;
      else if (isScript || preset) rule.helpUri = LINKS.repo;
      rules.set(f.ruleId, rule);
    }
    const ruleIds = Array.from(rules.keys());
    const line = Number.isInteger(f.line) && f.line >= 1 ? f.line : 1;
    results.push({
      ruleId: f.ruleId,
      ruleIndex: ruleIds.indexOf(f.ruleId),
      level: sarifLevel(f),
      message: { text: f.message },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: safeUri(f.sourceFile), uriBaseId: "%SRCROOT%" },
            region: { startLine: line }
          }
        }
      ],
      partialFingerprints: {
        installGuardV1: [f.ruleId, f.sourceFile, f.package || "", f.version || ""].join("|")
      },
      properties: {
        severity: f.severity,
        category: f.category,
        ...f.package ? { package: f.package } : {},
        ...f.version ? { version: f.version } : {},
        ...f.fixedVersion ? { fixedVersion: f.fixedVersion } : {}
      }
    });
  }
  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "Install Guard",
            version: ACTION_VERSION,
            semanticVersion: ACTION_VERSION,
            informationUri: LINKS.repo,
            rules: Array.from(rules.values())
          }
        },
        automationDetails: { id: "install-guard/" },
        originalUriBaseIds: meta.srcRoot ? { "%SRCROOT%": { uri: meta.srcRoot } } : void 0,
        invocations: [
          {
            executionSuccessful: true,
            endTimeUtc: meta.endTimeUtc || (/* @__PURE__ */ new Date()).toISOString()
          }
        ],
        results
      }
    ]
  };
}
function validateSarif(log) {
  const errors = [];
  if (!log || typeof log !== "object") return ["log is not an object"];
  if (log.version !== "2.1.0") errors.push("version must be 2.1.0");
  if (!Array.isArray(log.runs) || log.runs.length === 0) errors.push("runs must be a non-empty array");
  for (const [i, run] of (log.runs || []).entries()) {
    const driver = run?.tool?.driver;
    if (!driver || typeof driver.name !== "string" || !driver.name) errors.push(`runs[${i}].tool.driver.name missing`);
    const rules = driver?.rules || [];
    const ids = /* @__PURE__ */ new Set();
    rules.forEach((r, j) => {
      if (typeof r.id !== "string" || !r.id) errors.push(`rule[${j}] id missing`);
      if (ids.has(r.id)) errors.push(`duplicate rule id ${r.id}`);
      ids.add(r.id);
      const ss = r.properties?.["security-severity"];
      if (ss !== void 0 && (typeof ss !== "string" || Number.isNaN(Number(ss)) || Number(ss) < 0 || Number(ss) > 10)) {
        errors.push(`rule ${r.id} security-severity invalid`);
      }
    });
    if (!Array.isArray(run.results)) errors.push(`runs[${i}].results missing`);
    for (const [k, res] of (run.results || []).entries()) {
      if (typeof res.ruleId !== "string" || !ids.has(res.ruleId)) errors.push(`result[${k}] ruleId not declared`);
      if (res.ruleIndex !== void 0 && rules[res.ruleIndex]?.id !== res.ruleId) errors.push(`result[${k}] ruleIndex mismatch`);
      if (!["none", "note", "warning", "error"].includes(res.level)) errors.push(`result[${k}] invalid level`);
      if (typeof res.message?.text !== "string" || !res.message.text) errors.push(`result[${k}] message missing`);
      const loc = res.locations?.[0]?.physicalLocation;
      const uri = loc?.artifactLocation?.uri;
      if (typeof uri !== "string" || !uri) errors.push(`result[${k}] artifact uri missing`);
      else if (/^file:\/\//.test(uri) || uri.startsWith("/") || /^[A-Za-z]:/.test(uri)) errors.push(`result[${k}] uri must be relative: ${uri}`);
      if (!Number.isInteger(loc?.region?.startLine) || loc.region.startLine < 1) errors.push(`result[${k}] startLine invalid`);
    }
  }
  return errors;
}
function md(s) {
  return String(s ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
var COMMENT_MARKER = "<!-- install-guard-action -->";
function buildMarkdownReport(report, opts = {}) {
  const { counts, riskScore, findings, scannedFiles, dependencies, tier, liveOsv, compliance } = report;
  const verdict = report.failed ? "\u274C Policy failed" : findings.length ? "\u26A0\uFE0F Findings below failure threshold" : "\u2705 No blocking issues";
  const lines = [];
  if (opts.marker) lines.push(COMMENT_MARKER);
  lines.push(`## \u{1F6E1}\uFE0F Install Guard \u2014 Supply-Chain Scan`);
  lines.push("");
  lines.push(`**${verdict}** \xB7 Risk score **${riskScore}/100** \xB7 ${findings.length} finding(s) \xB7 ${dependencies.length} dependencies across ${scannedFiles.length} manifest(s)`);
  lines.push("");
  lines.push("| Critical | High | Medium | Low | Malware |");
  lines.push("| ---: | ---: | ---: | ---: | ---: |");
  lines.push(`| ${counts.critical} | ${counts.high} | ${counts.medium} | ${counts.low} | ${counts.malware} |`);
  lines.push("");
  if (findings.length) {
    const shown = findings.slice(0, opts.maxRows ?? 25);
    lines.push("| Severity | Rule | Package | Location | Details |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const f of shown) {
      const pkg = f.package ? `${f.package}${f.version ? "@" + f.version : ""}` : "";
      const rule = f.url ? `[${md(f.ruleId)}](${f.url})` : md(f.ruleId);
      const detail = md(f.message).slice(0, 220);
      lines.push(`| ${f.category === "malware" ? "MALWARE" : f.severity} | ${rule} | \`${md(pkg)}\` | \`${md(f.sourceFile)}${f.line ? ":" + f.line : ""}\` | ${detail} |`);
    }
    if (findings.length > shown.length) lines.push(`
_\u2026and ${findings.length - shown.length} more finding(s). See the SARIF upload or job log._`);
    lines.push("");
  }
  if (compliance) {
    lines.push("### Pro compliance summary");
    lines.push("");
    for (const row of compliance) lines.push(`- ${row}`);
    lines.push("");
  }
  const liveText = liveOsv.status === "ok" ? "live OSV.dev query OK" : liveOsv.status === "disabled" ? "live OSV.dev disabled" : `live OSV.dev ${liveOsv.status} (bundled snapshot used)`;
  lines.push(`<sub>Tier: ${tier === "pro" ? "Pro" : "Free"} \xB7 ${liveText} \xB7 OSV snapshot ${(report.indexBuiltAt || "").slice(0, 10)} \xB7 fail-on: ${report.failOn}</sub>`);
  lines.push("");
  lines.push(`<sub>Install Guard ${ACTION_VERSION} \xB7 [Pro license ($12 lifetime)](${LINKS.pro}) \xB7 [RapidAPI](${LINKS.rapidapi}) \xB7 [Zyla API Hub](${LINKS.zyla}) \xB7 MCP: \`${LINKS.mcp}\`</sub>`);
  return lines.join("\n");
}

// packages/action/src/comment.mjs
async function githubRequest(method, url, token, body) {
  const res = await fetch(url, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "user-agent": "install-guard-action",
      "x-github-api-version": "2022-11-28"
    },
    body: body ? JSON.stringify(body) : void 0
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
  }
  return { ok: res.ok, status: res.status, json };
}
async function upsertPrComment({ token, repo, prNumber, body, apiUrl }) {
  const base = (apiUrl || "https://api.github.com").replace(/\/$/, "");
  let existing = null;
  for (let page = 1; page <= 10 && !existing; page++) {
    const list = await githubRequest("GET", `${base}/repos/${repo}/issues/${prNumber}/comments?per_page=100&page=${page}`, token);
    if (!list.ok) return { ok: false, reason: `list comments failed: HTTP ${list.status}` };
    const comments = Array.isArray(list.json) ? list.json : [];
    existing = comments.find((c) => typeof c.body === "string" && c.body.includes(COMMENT_MARKER)) || null;
    if (comments.length < 100) break;
  }
  if (existing) {
    const upd = await githubRequest("PATCH", `${base}/repos/${repo}/issues/comments/${existing.id}`, token, { body });
    return upd.ok ? { ok: true, action: "updated", id: existing.id } : { ok: false, reason: `update comment failed: HTTP ${upd.status}` };
  }
  const created = await githubRequest("POST", `${base}/repos/${repo}/issues/${prNumber}/comments`, token, { body });
  return created.ok ? { ok: true, action: "created", id: created.json?.id } : { ok: false, reason: `create comment failed: HTTP ${created.status}` };
}

// packages/action/src/main.mjs
var moduleDir = typeof __dirname !== "undefined" ? __dirname : process.cwd();
function getInput(name, fallback = "") {
  const key = `INPUT_${name.replace(/ /g, "_").toUpperCase()}`;
  const v = process.env[key] ?? process.env[key.replace(/-/g, "_")];
  return v === void 0 || v.trim() === "" ? fallback : v.trim();
}
function isTrue(v) {
  return /^(true|1|yes|on)$/i.test(String(v).trim());
}
function cmd(kind, message, props = {}) {
  const p = Object.entries(props).filter(([, v]) => v !== void 0 && v !== null && v !== "").map(([k, v]) => `${k}=${String(v).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A").replace(/:/g, "%3A").replace(/,/g, "%2C")}`).join(",");
  const msg = String(message).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  process.stdout.write(`::${kind}${p ? " " + p : ""}::${msg}
`);
}
function setOutput(name, value) {
  const file = process.env.GITHUB_OUTPUT;
  if (file) import_node_fs2.default.appendFileSync(file, `${name}=${String(value)}
`);
}
function appendSummary(markdown) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) import_node_fs2.default.appendFileSync(file, markdown + "\n");
}
function parseEcosystems(raw) {
  const v = String(raw || "npm,pypi").toLowerCase();
  if (v === "all" || v === "both") return ["npm", "pypi"];
  const out = /* @__PURE__ */ new Set();
  for (const part of v.split(/[\s,]+/).filter(Boolean)) {
    if (part === "npm" || part === "node" || part === "javascript") out.add("npm");
    else if (part === "pypi" || part === "python" || part === "py") out.add("pypi");
    else throw new Error(`Unknown ecosystem "${part}". Use npm, pypi, or npm,pypi.`);
  }
  if (out.size === 0) return ["npm", "pypi"];
  return Array.from(out);
}
async function resolveLicense(licenseKey) {
  if (!licenseKey) return { tier: "free", note: "" };
  const endpoint = process.env.INSTALL_GUARD_GUMROAD_VERIFY_URL;
  const fetchFn = endpoint ? (url, init) => fetch(endpoint, init) : void 0;
  const result = await verifyGumroadLicense({
    licenseKey,
    productId: INSTALL_GUARD_GUMROAD_PRODUCT_ID,
    incrementUsesCount: false,
    fetchFn
  });
  if (result.valid) return { tier: "pro", note: "Pro license verified" };
  return { tier: "free", note: `License key not accepted (${result.reason || "invalid"}); continuing with the Free tier`, invalid: true };
}
function loadPolicy(workspace, scanPath) {
  const candidates = [
    import_node_path2.default.resolve(workspace, scanPath || ".", ".install-guard.json"),
    import_node_path2.default.resolve(workspace, ".install-guard.json")
  ];
  for (const file of candidates) {
    if (import_node_fs2.default.existsSync(file)) {
      const policy = JSON.parse(import_node_fs2.default.readFileSync(file, "utf8"));
      return { file, policy };
    }
  }
  return null;
}
function applyPolicy(findings, policy) {
  const ignore = policy.ignore || {};
  const ids = new Set((ignore.ids || []).map(String));
  const packages = new Set((ignore.packages || []).map((p) => String(p).toLowerCase()));
  const rules = new Set((ignore.rules || []).map(String));
  const paths = (ignore.paths || []).map(String);
  const rank = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
  const minRank = policy.minimumSeverity ? rank[String(policy.minimumSeverity).toUpperCase()] || 1 : 1;
  const kept = [];
  let ignored = 0;
  for (const f of findings) {
    const drop = ids.has(f.ruleId) || f.alias && ids.has(f.alias) || rules.has(f.ruleId) || f.package && packages.has(String(f.package).toLowerCase()) || paths.some((p) => String(f.sourceFile || "").startsWith(p)) || (rank[f.severity] || 0) < minRank && f.category !== "malware";
    if (drop) ignored++;
    else kept.push(f);
  }
  return { findings: kept, ignored };
}
function readEvent() {
  const p = process.env.GITHUB_EVENT_PATH;
  if (!p || !import_node_fs2.default.existsSync(p)) return null;
  try {
    return JSON.parse(import_node_fs2.default.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}
async function main() {
  const started = Date.now();
  const workspace = process.env.GITHUB_WORKSPACE || process.cwd();
  const actionRoot = process.env.GITHUB_ACTION_PATH || import_node_path2.default.resolve(moduleDir, "..");
  const scanPath = getInput("path", ".");
  const ecosystems = parseEcosystems(getInput("ecosystems", "npm,pypi"));
  let failOn = getInput("fail-on", "high").toLowerCase();
  if (failOn === "never" || failOn === "off" || failOn === "false") failOn = "none";
  if (!FAIL_LEVELS.includes(failOn)) throw new Error(`Invalid fail-on value "${failOn}". Use one of: ${FAIL_LEVELS.join(", ")}`);
  const sarifFile = getInput("sarif-file", "");
  const commentPr = isTrue(getInput("comment-pr", "true"));
  const licenseKey = getInput("license-key", "");
  const token = getInput("github-token", "") || process.env.GITHUB_TOKEN || "";
  const liveOsv = !/^(false|0|off|no)$/i.test(getInput("live-osv", "true"));
  console.log(`Install Guard Action v${ACTION_VERSION} \u2014 scanning "${scanPath}" (${ecosystems.join(", ")})`);
  const license = await resolveLicense(licenseKey);
  if (license.invalid) cmd("warning", `Install Guard: ${license.note}`);
  else if (license.tier === "pro") console.log("Install Guard Pro license verified.");
  const scan = await runScan({ workspace, path: scanPath, ecosystems, actionRoot, liveOsv });
  let findings = scan.findings;
  const compliance = [];
  let policyApplied = false;
  const policyHit = loadPolicy(workspace, scanPath);
  if (policyHit) {
    if (license.tier === "pro") {
      const applied = applyPolicy(findings, policyHit.policy);
      findings = applied.findings;
      if (policyHit.policy.failOn) {
        const pf = String(policyHit.policy.failOn).toLowerCase();
        if (!FAIL_LEVELS.includes(pf)) throw new Error(`Invalid failOn in ${import_node_path2.default.basename(policyHit.file)}: ${pf}`);
        failOn = pf;
      }
      policyApplied = true;
      compliance.push(`Policy file \`${import_node_path2.default.relative(workspace, policyHit.file) || ".install-guard.json"}\` applied; ${applied.ignored} finding(s) ignored by policy.`);
    } else {
      cmd("warning", `Install Guard: ${import_node_path2.default.basename(policyHit.file)} found but custom policy overrides require an Install Guard Pro license; using default policy.`);
    }
  }
  const counts = countBySeverity(findings);
  const riskScore = computeRiskScore(findings);
  const failed = shouldFail(findings, failOn);
  if (license.tier === "pro") {
    const byCategory = {};
    for (const f of findings) byCategory[f.category] = (byCategory[f.category] || 0) + 1;
    compliance.push(`Findings by category: ${Object.entries(byCategory).map(([k, v]) => `${k}=${v}`).join(", ") || "none"}`);
    const fixable = findings.filter((f) => f.fixedVersion).length;
    compliance.push(`Vulnerabilities with a known fixed version: ${fixable}`);
    compliance.push(`Transitive findings: ${findings.filter((f) => f.direct === false).length}`);
    compliance.push(`Effective fail-on threshold: ${failOn} \u2192 ${failed ? "FAIL" : "PASS"}`);
  }
  let sarifPath = "";
  if (sarifFile) {
    const abs = import_node_path2.default.resolve(workspace, sarifFile);
    const repoUrl = process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_SHA ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/blob/${process.env.GITHUB_SHA}/` : void 0;
    const log = buildSarif(findings, { srcRoot: repoUrl });
    const errors = validateSarif(log);
    if (errors.length) throw new Error(`Generated SARIF failed validation: ${errors.join("; ")}`);
    import_node_fs2.default.mkdirSync(import_node_path2.default.dirname(abs), { recursive: true });
    import_node_fs2.default.writeFileSync(abs, JSON.stringify(log, null, 2) + "\n");
    sarifPath = sarifFile;
    console.log(`SARIF 2.1.0 written to ${sarifFile} (${findings.length} result(s))`);
  }
  const report = {
    counts,
    riskScore,
    findings,
    scannedFiles: scan.scannedFiles,
    dependencies: scan.dependencies,
    tier: license.tier,
    liveOsv: scan.liveOsv,
    compliance: compliance.length ? compliance : null,
    failed,
    failOn,
    indexBuiltAt: scan.indexBuiltAt
  };
  for (const w of scan.warnings) cmd("warning", `Install Guard: ${w}`);
  if (scan.liveOsv.status === "unavailable" || scan.liveOsv.status === "partial") {
    cmd("warning", `Install Guard: live OSV.dev lookup ${scan.liveOsv.status}${scan.liveOsv.error ? ` (${scan.liveOsv.error})` : ""}; results rely on the bundled OSV snapshot.`);
  }
  if (findings.length === 0) {
    console.log(`No findings. Scanned ${scan.dependencies.length} dependencies in ${scan.scannedFiles.length} manifest(s).`);
  } else {
    for (const f of findings) {
      console.log(`[${f.category === "malware" ? "MALWARE" : f.severity}] ${f.ruleId} ${f.sourceFile}${f.line ? ":" + f.line : ""} \u2014 ${f.message}`);
    }
  }
  for (const f of findings.slice(0, 50)) {
    const kind = f.category === "malware" || f.severity === "CRITICAL" ? "error" : f.severity === "HIGH" ? "warning" : "notice";
    cmd(kind, f.message, { file: f.sourceFile, line: f.line || 1, title: `Install Guard: ${f.ruleId}` });
  }
  const summaryMd = buildMarkdownReport(report, { marker: false });
  appendSummary(summaryMd);
  console.log(`Risk score: ${riskScore}/100 \xB7 findings: ${findings.length} (critical ${counts.critical}, high ${counts.high}, medium ${counts.medium}, low ${counts.low}) \xB7 ${failed ? "FAIL" : "PASS"} (fail-on: ${failOn})`);
  if (license.tier !== "pro") {
    console.log("Install Guard Pro ($12 lifetime) adds custom policy overrides and a compliance summary: https://vortex4844.gumroad.com/l/qpdija");
  }
  const eventName = process.env.GITHUB_EVENT_NAME || "";
  if (commentPr && (eventName === "pull_request" || eventName === "pull_request_target")) {
    const event = readEvent();
    const prNumber = event?.pull_request?.number || event?.number;
    const repo = process.env.GITHUB_REPOSITORY;
    if (!token) cmd("warning", "Install Guard: comment-pr is enabled but no github-token was provided; skipping PR comment.");
    else if (!prNumber || !repo) cmd("warning", "Install Guard: could not determine pull request number; skipping PR comment.");
    else {
      try {
        const res = await upsertPrComment({
          token,
          repo,
          prNumber,
          body: buildMarkdownReport(report, { marker: true }),
          apiUrl: process.env.GITHUB_API_URL
        });
        if (res.ok) console.log(`PR comment ${res.action}.`);
        else cmd("warning", `Install Guard: PR comment skipped (${res.reason}). Fork pull requests get a read-only token.`);
      } catch (err) {
        cmd("warning", `Install Guard: PR comment skipped (${err instanceof Error ? err.message : String(err)}).`);
      }
    }
  }
  setOutput("risk-score", riskScore);
  setOutput("findings-count", findings.length);
  setOutput("critical-count", counts.critical);
  setOutput("high-count", counts.high);
  setOutput("sarif-path", sarifPath);
  setOutput("medium-count", counts.medium);
  setOutput("malware-count", counts.malware);
  setOutput("tier", license.tier);
  setOutput("policy-applied", policyApplied ? "true" : "false");
  console.log(`Completed in ${((Date.now() - started) / 1e3).toFixed(2)}s`);
  if (failed) {
    cmd("error", `Install Guard: policy failed (fail-on: ${failOn}). Risk score ${riskScore}/100 with ${findings.length} finding(s).`);
    process.exitCode = 1;
  }
}
main().catch((err) => {
  cmd("error", `Install Guard failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  main
});
