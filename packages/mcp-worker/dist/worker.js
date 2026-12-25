// ../core/dist/semver.js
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

// ../core/dist/pep440.js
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

// ../core/dist/parsers/package-lock.js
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

// ../core/dist/parsers/pnpm-lock.js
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

// ../core/dist/parsers/yarn-lock.js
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

// ../core/dist/parsers/requirements.js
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

// ../core/dist/parsers/poetry-lock.js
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

// ../core/dist/parsers/uv-lock.js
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

// ../core/dist/parsers/index.js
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

// ../core/dist/scripts-audit.js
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
  for (const [scriptName, cmd] of Object.entries(scripts)) {
    if (!LIFECYCLE_HOOKS.has(scriptName) || typeof cmd !== "string")
      continue;
    const trimmed = cmd.trim();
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

// ../core/dist/matcher.js
function normalizePackageName(ecosystem, name) {
  return ecosystem === "pypi" ? normalizePyPiName(name) : name.trim().toLowerCase();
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
function checkSinglePackage(provider, ecosystem, packageName, version) {
  const norm = normalizePackageName(ecosystem, packageName);
  const advisories = provider.getAdvisories(ecosystem, norm);
  if (!advisories || advisories.length === 0)
    return [];
  const matches = [];
  for (const adv of advisories) {
    const { matched, fixedVersion } = advisoryMatchesVersion(ecosystem, version, adv);
    if (!matched)
      continue;
    matches.push({
      id: adv.id,
      alias: adv.a,
      type: adv.t === "M" ? "MALWARE" : "CVE",
      severity: adv.s === "C" ? "CRITICAL" : "HIGH",
      ecosystem,
      package: packageName,
      installedVersion: version || "*",
      fixedVersion,
      direct: true,
      summary: adv.d,
      published: adv.p,
      url: `https://osv.dev/vulnerability/${adv.id}`,
      sourceFile: "direct-check"
    });
  }
  return sortFindings(matches);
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

// ../core/dist/license.js
var INSTALL_GUARD_GUMROAD_PRODUCT_ID = "qWVsAhziDBqQoAi2-Fudmw==";
var INSTALL_GUARD_GUMROAD_PRODUCT_PERMALINK = "qpdija";
var INSTALL_GUARD_CHECKOUT_URL = "https://vortex4844.gumroad.com/l/qpdija";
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

// src/worker.ts
var SERVICE_NAME = "install-guard-mcp";
var SERVICE_VERSION = "1.0.0";
var shardCache = /* @__PURE__ */ new Map();
var licenseCache = /* @__PURE__ */ new Map();
var metaCache = null;
var feedCache = null;
function shardKeyFor(ecosystem, normalizedName) {
  if (ecosystem === "pypi") return "pypi:all.gz";
  const ch = (normalizedName || "")[0] || "_";
  if (ch === "@") return "npm:@.gz";
  if (ch >= "a" && ch <= "z") return `npm:${ch}.gz`;
  return "npm:_.gz";
}
async function gunzipJson(buf) {
  const ds = new DecompressionStream("gzip");
  const stream = new Blob([buf]).stream().pipeThrough(ds);
  const text = await new Response(stream).text();
  return JSON.parse(text);
}
async function loadShard(env, key) {
  const cached = shardCache.get(key);
  if (cached) return cached;
  const raw = await env.INSTALL_GUARD_KV.get(key, "arrayBuffer");
  if (!raw) return {};
  const parsed = await gunzipJson(raw);
  if (shardCache.size >= 10) {
    const oldest = shardCache.keys().next().value;
    if (oldest) shardCache.delete(oldest);
  }
  shardCache.set(key, parsed);
  return parsed;
}
async function loadMeta(env) {
  if (metaCache) return metaCache;
  const meta = await env.INSTALL_GUARD_KV.get("meta", "json");
  metaCache = meta || { status: "index-not-loaded" };
  return metaCache;
}
async function loadFeed(env) {
  if (feedCache) return feedCache;
  const feed = await env.INSTALL_GUARD_KV.get(
    "feed:latest",
    "json"
  );
  feedCache = feed || { generatedAt: (/* @__PURE__ */ new Date()).toISOString(), npm: [], pypi: [], all: [] };
  return feedCache;
}
async function checkLicense(env, licenseKey) {
  if (!licenseKey || !licenseKey.trim()) {
    return { valid: false, tier: "free", checkedAt: (/* @__PURE__ */ new Date()).toISOString() };
  }
  return verifyGumroadLicense({
    licenseKey,
    productId: env.GUMROAD_PRODUCT_ID || INSTALL_GUARD_GUMROAD_PRODUCT_ID,
    productPermalink: env.GUMROAD_PRODUCT_PERMALINK || INSTALL_GUARD_GUMROAD_PRODUCT_PERMALINK,
    cache: {
      get(k) {
        const hit = licenseCache.get(k);
        if (!hit || Date.now() > hit.expiresAt) return null;
        return hit.value;
      },
      set(k, v, ttlSeconds) {
        licenseCache.set(k, { expiresAt: Date.now() + ttlSeconds * 1e3, value: v });
      }
    }
  });
}
var CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id, Accept"
};
function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}
var MCP_TOOLS = [
  {
    name: "scan_lockfile",
    description: "Scans an npm or PyPI lockfile (package-lock.json, pnpm-lock.yaml, yarn.lock, requirements.txt, poetry.lock, uv.lock, or package.json) against the live OSV MAL-* malware & Critical/High CVE index. Free tier returns summary + top 3 direct findings; Pro license unlocks full transitive lockfile findings, fix versions, and install-script audit.",
    inputSchema: {
      type: "object",
      properties: {
        filename: {
          type: "string",
          description: "Lockfile filename, e.g. package-lock.json, pnpm-lock.yaml, yarn.lock, requirements.txt, poetry.lock, uv.lock, or package.json"
        },
        content: {
          type: "string",
          description: "Raw text content of the lockfile or package.json"
        },
        package_json_content: {
          type: "string",
          description: "Optional package.json content for install-script audit and exact direct-dep classification with yarn.lock"
        },
        pyproject_toml_content: {
          type: "string",
          description: "Optional pyproject.toml content for exact direct-dep classification with poetry.lock"
        },
        license_key: {
          type: "string",
          description: "Optional Install Guard Pro Gumroad license key"
        }
      },
      required: ["filename", "content"]
    }
  },
  {
    name: "check_package",
    description: "Checks a single npm or PyPI package (with optional exact version) against the live OSV MAL-* malware & Critical/High CVE index.",
    inputSchema: {
      type: "object",
      properties: {
        ecosystem: {
          type: "string",
          enum: ["npm", "pypi"],
          description: "Package ecosystem: npm or pypi"
        },
        package: {
          type: "string",
          description: "Package name, e.g. lodash or requests"
        },
        version: {
          type: "string",
          description: "Optional installed version to check against affected ranges"
        }
      },
      required: ["ecosystem", "package"]
    }
  },
  {
    name: "daily_malware_feed",
    description: "Returns the latest confirmed malicious packages (OSV MAL-*) for npm and PyPI. Free tier returns latest 5; Pro license returns up to 50 with full metadata.",
    inputSchema: {
      type: "object",
      properties: {
        ecosystem: {
          type: "string",
          enum: ["npm", "pypi", "all"],
          description: "Filter by ecosystem (default: all)"
        },
        limit: {
          type: "number",
          description: "Max items to return (Free max: 5, Pro max: 50)"
        },
        license_key: {
          type: "string",
          description: "Optional Install Guard Pro Gumroad license key"
        }
      }
    }
  }
];
async function handleToolCall(env, name, args) {
  if (name === "check_package") {
    const ecoRaw = String(args.ecosystem || "").toLowerCase();
    const pkg = String(args.package || "").trim();
    const version = args.version ? String(args.version).trim() : void 0;
    if (ecoRaw !== "npm" && ecoRaw !== "pypi" || !pkg) {
      throw new Error("Invalid arguments: 'ecosystem' (npm|pypi) and 'package' are required.");
    }
    const ecosystem = ecoRaw;
    const norm = normalizePackageName(ecosystem, pkg);
    const shard = await loadShard(env, shardKeyFor(ecosystem, norm));
    const provider = {
      getAdvisories: (_e, n) => shard[n]
    };
    const findings = checkSinglePackage(provider, ecosystem, pkg, version);
    const meta = await loadMeta(env);
    return {
      ecosystem,
      package: pkg,
      version: version || null,
      safe: findings.length === 0,
      advisoryCount: findings.length,
      findings,
      indexBuiltAt: meta.builtAt || null
    };
  }
  if (name === "daily_malware_feed") {
    const eco = String(args.ecosystem || "all").toLowerCase();
    const suppliedKey = typeof args.license_key === "string" ? args.license_key.trim() : "";
    const lic = await checkLicense(env, suppliedKey || void 0);
    const maxLimit = lic.valid ? 50 : 5;
    const reqLimit = Number(args.limit) || maxLimit;
    const limit = Math.min(maxLimit, Math.max(1, reqLimit));
    const feed = await loadFeed(env);
    const list = eco === "npm" ? feed.npm : eco === "pypi" ? feed.pypi : feed.all;
    const items = list.slice(0, limit).map(
      (item) => lic.valid ? item : { id: item.id, ecosystem: item.ecosystem, package: item.package, published: item.published, url: item.url }
    );
    return {
      tier: lic.tier,
      ecosystem: eco,
      generatedAt: feed.generatedAt,
      count: items.length,
      maxAllowedForTier: maxLimit,
      items,
      ...suppliedKey && !lic.valid ? { license: { valid: false, tier: "free", reason: lic.reason || "Invalid license key" } } : {},
      ...lic.valid ? {} : { upgradeNote: "Upgrade to Install Guard Pro for up to 50 daily MAL-* entries with full summaries and metadata.", upgradeUrl: INSTALL_GUARD_CHECKOUT_URL }
    };
  }
  if (name === "scan_lockfile") {
    const filename = String(args.filename || "").trim();
    const content = String(args.content || "");
    if (!filename || !content) {
      throw new Error("Invalid arguments: 'filename' and 'content' are required.");
    }
    if (!detectLockfileType(filename)) {
      throw new Error(`Unsupported lockfile '${filename}'. Supported: package-lock.json, pnpm-lock.yaml, yarn.lock, requirements.txt, poetry.lock, uv.lock, package.json`);
    }
    const suppliedKey = typeof args.license_key === "string" ? args.license_key.trim() : "";
    const lic = await checkLicense(env, suppliedKey || void 0);
    const pkgJson = typeof args.package_json_content === "string" ? args.package_json_content : void 0;
    const pyproject = typeof args.pyproject_toml_content === "string" ? args.pyproject_toml_content : void 0;
    const deps = parseLockfile(filename, content, { packageJson: pkgJson, pyprojectToml: pyproject });
    const scriptFindings = filename.toLowerCase().endsWith("package.json") ? auditPackageJsonScripts(content, filename) : pkgJson ? auditPackageJsonScripts(pkgJson, "package.json") : [];
    const neededShards = /* @__PURE__ */ new Set();
    for (const d of deps) {
      neededShards.add(shardKeyFor(d.ecosystem, d.normalizedName));
    }
    const loaded = /* @__PURE__ */ new Map();
    await Promise.all(
      Array.from(neededShards).map(async (key) => {
        loaded.set(key, await loadShard(env, key));
      })
    );
    const provider = {
      getAdvisories(eco, norm) {
        const s = loaded.get(shardKeyFor(eco, norm));
        return s ? s[norm] : void 0;
      }
    };
    const meta = await loadMeta(env);
    const result = scanDependencies(provider, deps, lic.valid ? scriptFindings : [], {
      tier: lic.tier,
      indexBuiltAt: typeof meta.builtAt === "string" ? meta.builtAt : void 0,
      maxFreeFindings: lic.valid ? void 0 : 3
    });
    if (!lic.valid) {
      return {
        ...result,
        gatedScriptRisks: scriptFindings.length,
        upgradeNote: "Free tier returns summary + top 3 direct findings. Pass a Pro license_key to unlock full transitive lockfile findings, fix versions, and install-script audit.",
        upgradeUrl: INSTALL_GUARD_CHECKOUT_URL,
        ...suppliedKey ? { license: { valid: false, tier: "free", reason: lic.reason || "Invalid license key" } } : {}
      };
    }
    return result;
  }
  throw new Error(`Unknown tool: ${name}`);
}
async function handleMcpRequest(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: invalid JSON" } },
      400
    );
  }
  const id = body.id ?? null;
  const method = body.method || "";
  if (method.startsWith("notifications/")) {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }
  if (method === "initialize") {
    const clientProto = typeof body.params?.protocolVersion === "string" ? body.params.protocolVersion : "2025-03-26";
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: clientProto,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVICE_NAME, version: SERVICE_VERSION }
      }
    });
  }
  if (method === "ping") {
    return jsonResponse({ jsonrpc: "2.0", id, result: {} });
  }
  if (method === "tools/list") {
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS }
    });
  }
  if (method === "tools/call") {
    const params = body.params || {};
    const toolName = String(params.name || "");
    const toolArgs = params.arguments && typeof params.arguments === "object" ? params.arguments : {};
    try {
      const output = await handleToolCall(env, toolName, toolArgs);
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
          structuredContent: output,
          isError: false
        }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: msg }],
          isError: true
        }
      });
    }
  }
  return jsonResponse({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` }
  });
}
var worker_default = {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const url = new URL(request.url);
    const pathname = url.pathname;
    if (pathname === "/health") {
      const meta = await loadMeta(env);
      return jsonResponse({
        ok: true,
        service: SERVICE_NAME,
        version: SERVICE_VERSION,
        index: meta.totals || null,
        builtAt: meta.builtAt || null
      });
    }
    if (pathname === "/v1/feed" && request.method === "GET") {
      const eco = (url.searchParams.get("ecosystem") || "all").toLowerCase();
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") || 20) || 20));
      const feed = await loadFeed(env);
      const items = eco === "npm" ? feed.npm.slice(0, limit) : eco === "pypi" ? feed.pypi.slice(0, limit) : feed.all.slice(0, limit);
      return jsonResponse({ generatedAt: feed.generatedAt, ecosystem: eco, count: items.length, items });
    }
    if (pathname === "/mcp") {
      if (request.method === "POST") {
        return handleMcpRequest(request, env);
      }
      return jsonResponse(
        {
          service: SERVICE_NAME,
          transport: "streamable-http",
          message: "Send JSON-RPC 2.0 POST requests to /mcp (methods: initialize, tools/list, tools/call)."
        },
        405,
        { Allow: "POST, OPTIONS" }
      );
    }
    if (pathname === "/" || pathname === "") {
      const meta = await loadMeta(env);
      return jsonResponse({
        name: "Install Guard \u2014 Supply-Chain Security MCP Server",
        version: SERVICE_VERSION,
        endpoints: {
          mcp: "/mcp",
          health: "/health",
          feed: "/v1/feed"
        },
        tools: MCP_TOOLS.map((t) => t.name),
        proCheckoutUrl: INSTALL_GUARD_CHECKOUT_URL,
        index: meta.totals || null,
        builtAt: meta.builtAt || null
      });
    }
    return jsonResponse({ error: "Not found" }, 404);
  }
};
export {
  worker_default as default
};
