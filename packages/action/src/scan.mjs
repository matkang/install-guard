import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {
  auditPackageJsonScripts,
  createMemoryIndexProvider,
  detectLockfileType,
  parseLockfile,
  scanDependencies,
} from "../../core/dist/index.js";
import { auditPackageJsonSpecs, auditRequirementsSpecs, parsePyprojectToml } from "./specs.mjs";
import { detectTyposquat } from "./typosquat.mjs";
import { queryOsvLive } from "./osv-live.mjs";

export const ACTION_VERSION = "1.1.0";

const SKIP_DIRS = new Set([
  "node_modules", ".git", ".hg", ".svn", "dist", "build", "out", "coverage", ".venv", "venv", "env",
  ".tox", ".nox", "__pycache__", "site-packages", ".next", ".nuxt", ".cache", "vendor", "bower_components",
  ".yarn", ".pnpm-store", "target",
]);

const LOCKFILE_NAMES = new Set(["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "poetry.lock", "uv.lock"]);

export function discoverManifests(rootDir, options = {}) {
  const maxFiles = options.maxFiles ?? 500;
  const found = [];
  const stack = [rootDir];
  while (stack.length && found.length < maxFiles) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        if (e.isSymbolicLink()) continue;
        stack.push(full);
        continue;
      }
      if (!e.isFile()) continue;
      const lower = e.name.toLowerCase();
      if (
        lower === "package.json" ||
        LOCKFILE_NAMES.has(lower) ||
        lower === "pyproject.toml" ||
        lower === "requirements.txt" ||
        /^requirements[-_.a-z0-9]*\.txt$/.test(lower) ||
        /^[a-z0-9_-]*requirements\.txt$/.test(lower)
      ) {
        found.push(full);
      }
    }
  }
  return found.sort();
}

function loadIndex(dataDir, eco) {
  const gz = path.join(dataDir, `${eco}-index.json.gz`);
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(gz)).toString("utf8"));
}

export function resolveDataDir(actionRoot) {
  const candidates = [
    process.env.INSTALL_GUARD_DATA_DIR || "",
    path.join(actionRoot, "data"),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "npm-index.json.gz"))) return dir;
  }
  throw new Error("Install Guard OSV index not found (expected data/npm-index.json.gz in the action repository).");
}

const exactPinCache = new Map();
function hasExactPin(dep) {
  // True when the requirements line for this dependency pins an exact version (e.g. pkg==0.0.0).
  const key = dep.sourceFile;
  if (!exactPinCache.has(key)) {
    try {
      exactPinCache.set(key, fs.readFileSync(path.resolve(process.env.GITHUB_WORKSPACE || process.cwd(), key), "utf8"));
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
  const rel = path.relative(workspace, file).split(path.sep).join("/");
  return rel.startsWith("..") ? file.split(path.sep).join("/") : rel;
}

const SEVERITY_RANK = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };

/**
 * Runs the full Install Guard scan over a directory.
 */
export async function runScan(options) {
  const workspace = options.workspace;
  const scanRoot = path.resolve(workspace, options.path || ".");
  if (!fs.existsSync(scanRoot)) throw new Error(`Scan path does not exist: ${options.path}`);
  const ecosystems = new Set(options.ecosystems?.length ? options.ecosystems : ["npm", "pypi"]);
  const dataDir = resolveDataDir(options.actionRoot);

  const files = discoverManifests(scanRoot);
  const byDir = new Map();
  for (const f of files) {
    const d = path.dirname(f);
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
    const names = new Map(dirFiles.map((f) => [path.basename(f).toLowerCase(), f]));
    const npmLock = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock"].map((n) => names.get(n)).filter(Boolean);
    const pyLock = ["poetry.lock", "uv.lock"].map((n) => names.get(n)).filter(Boolean);
    const pkgJson = names.get("package.json");
    const pyproject = names.get("pyproject.toml");

    const read = (f) => fs.readFileSync(f, "utf8");
    const companion = {
      packageJson: pkgJson ? read(pkgJson) : undefined,
      pyprojectToml: pyproject ? read(pyproject) : undefined,
    };

    if (ecosystems.has("npm")) {
      if (pkgJson) {
        const content = companion.packageJson;
        const rel = relPath(workspace, pkgJson);
        scannedFiles.push(rel);
        for (const s of auditPackageJsonScripts(content, rel)) {
          scriptFindings.push({ ...s, category: "install-script", ecosystem: "npm", package: path.basename(dir) });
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
          for (const d of parseLockfile(path.basename(lf), read(lf), companion)) dependencies.push({ ...d, sourceFile: rel });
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
          for (const d of parseLockfile(path.basename(lf), read(lf), companion)) dependencies.push({ ...d, sourceFile: rel });
        } catch (err) {
          warnings.push(`Could not parse ${rel}: ${err.message}`);
        }
      }
      for (const f of dirFiles) {
        const base = path.basename(f).toLowerCase();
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
          // No lockfile: scan declared pinned versions from pyproject against OSV.
          for (const d of parsed.declared) {
            const m = /^(?:==)?\s*v?(\d[A-Za-z0-9.!+_-]*)\s*$/.exec(String(d.spec).replace(/^["']|["']$/g, "").trim());
            dependencies.push({
              ecosystem: "pypi",
              name: d.name,
              normalizedName: d.normalizedName,
              version: m ? m[1] : "",
              direct: true,
              line: d.line,
              sourceFile: rel,
            });
          }
        }
      }
    }
  }

  // De-duplicate dependencies
  const depSeen = new Set();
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
    indexBuiltAt = JSON.parse(fs.readFileSync(path.join(dataDir, "index-meta.json"), "utf8")).builtAt;
  } catch {}

  // The Action reports full transitive findings on the free tier: CI users need the complete picture.
  // requirements.txt records an unconstrained requirement as version "0.0.0"; that is a placeholder,
  // not an installed version, so it must not be matched against advisories (it is reported as unpinned instead).
  const versioned = deps.filter((d) => d.version && !(d.ecosystem === "pypi" && d.version === "0.0.0" && d.sourceFile.endsWith(".txt") && !hasExactPin(d)));
  const snapshot = scanDependencies(provider, versioned, scriptFindings, { tier: "pro", indexBuiltAt });
  let vulnFindings = snapshot.findings.map((f) => ({ ...f, origin: "osv-snapshot", category: f.type === "MALWARE" ? "malware" : "vulnerability" }));

  let live = { findings: [], status: "disabled", queried: 0 };
  if (options.liveOsv !== false) {
    const known = new Set(vulnFindings.map((f) => `${f.id}|${f.ecosystem === "pypi" ? f.package.toLowerCase().replace(/[-_.]+/g, "-") : f.package.toLowerCase()}`));
    // Also treat alias matches as known.
    for (const f of vulnFindings) if (f.alias) known.add(`${f.alias}|${f.package.toLowerCase()}`);
    live = await queryOsvLive(versioned, { knownIds: known, fetchFn: options.fetchFn, timeoutMs: options.osvTimeoutMs });
    for (const f of live.findings) {
      // Skip if an alias is already reported for the same package+version.
      const dup = vulnFindings.some((g) => g.package.toLowerCase() === f.package.toLowerCase() && g.installedVersion === f.installedVersion && (g.id === f.id || g.alias === f.id || (f.alias && g.alias === f.alias) || g.id === f.alias));
      if (dup) continue;
      vulnFindings.push({ ...f, category: f.type === "MALWARE" ? "malware" : "vulnerability" });
    }
  }

  // Collapse duplicate records of the same vulnerability (e.g. GHSA-* and its PYSEC-* alias)
  // for the same package version in the same file. Records are merged when they share an id/alias
  // or an identical summary; the GHSA record is kept, with the most severe classification.
  {
    const rank = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
    const groups = [];
    for (const f of vulnFindings) {
      const scope = f.ecosystem + "|" + String(f.package).toLowerCase() + "|" + f.installedVersion + "|" + f.sourceFile;
      const keys = new Set([f.id, f.alias].filter(Boolean));
      const summaryKey = String(f.summary || "").trim().toLowerCase();
      const group = groups.find((g) => g.scope === scope && ([...keys].some((k) => g.keys.has(k)) || (summaryKey && g.summaries.has(summaryKey))));
      const g = group || { scope, keys: new Set(), summaries: new Set(), items: [] };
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

  // Typosquatting: check direct declarations and resolved dependency names.
  const typoFindings = [];
  const typoSeen = new Set();
  const typoCandidates = [
    ...declared,
    ...deps.filter((d) => d.direct).map((d) => ({ ...d, spec: d.version })),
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
      category: "typosquatting",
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
      message: `${f.type === "MALWARE" ? "MALWARE" : f.severity}: ${f.package}@${f.installedVersion} (${f.ecosystem}, ${f.direct ? "direct" : "transitive"}) — ${f.summary}${f.fixedVersion ? ` Upgrade to >= ${f.fixedVersion}.` : ""}`,
      url: f.url,
      alias: f.alias,
      sourceFile: f.sourceFile,
      line: f.line,
      origin: f.origin,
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
      direct: true,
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
      direct: true,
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
      direct: true,
    });
  }

  findings.sort((a, b) =>
    (SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]) ||
    String(a.sourceFile).localeCompare(String(b.sourceFile)) ||
    ((a.line || 0) - (b.line || 0)) ||
    String(a.ruleId).localeCompare(String(b.ruleId))
  );

  return {
    scannedFiles: Array.from(new Set(scannedFiles)).sort(),
    dependencies: deps,
    findings,
    warnings,
    liveOsv: { status: live.status, queried: live.queried, error: live.error },
    indexBuiltAt,
  };
}

export function computeRiskScore(findings) {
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

export const FAIL_LEVELS = ["none", "critical", "high", "medium", "low", "any"];

export function shouldFail(findings, failOn) {
  const level = String(failOn || "high").toLowerCase();
  if (level === "none") return false;
  const threshold = { critical: 4, high: 3, medium: 2, low: 1, any: 1 }[level];
  if (!threshold) throw new Error(`Invalid fail-on value "${failOn}". Use one of: ${FAIL_LEVELS.join(", ")}`);
  return findings.some((f) => {
    if (level === "critical" && f.category === "malware") return true;
    return (SEVERITY_RANK[f.severity] || 0) >= threshold;
  });
}

export function countBySeverity(findings) {
  const counts = { critical: 0, high: 0, medium: 0, low: 0, malware: 0 };
  for (const f of findings) {
    counts[String(f.severity).toLowerCase()] = (counts[String(f.severity).toLowerCase()] || 0) + 1;
    if (f.category === "malware") counts.malware++;
  }
  return counts;
}
