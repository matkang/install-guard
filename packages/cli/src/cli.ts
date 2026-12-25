import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import {
  auditPackageJsonScripts,
  checkSinglePackage,
  createMemoryIndexProvider,
  detectLockfileType,
  formatJson,
  formatSarif,
  formatTable,
  parseLockfile,
  scanDependencies,
  verifyGumroadLicense,
  INSTALL_GUARD_GUMROAD_PRODUCT_ID,
  INSTALL_GUARD_GUMROAD_PRODUCT_PERMALINK,
  INSTALL_GUARD_CHECKOUT_URL,
  type AdvisoryIndex,
  type Ecosystem,
  type FeedItem,
  type InstallScriptFinding,
  type LicenseVerificationResult,
  type ParsedDependency,
  type ScanResult,
} from "../../core/dist/index.js";

const VERSION = "1.0.0";
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Live Gumroad product: Install Guard Pro ($12) — https://vortex4844.gumroad.com/l/qpdija
const DEFAULT_GUMROAD_PRODUCT_ID =
  process.env.INSTALL_GUARD_GUMROAD_PRODUCT_ID || INSTALL_GUARD_GUMROAD_PRODUCT_ID;
const DEFAULT_GUMROAD_PERMALINK =
  process.env.INSTALL_GUARD_GUMROAD_PERMALINK || INSTALL_GUARD_GUMROAD_PRODUCT_PERMALINK;

const CONFIG_DIR = path.join(os.homedir(), ".install-guard");
const CACHE_FILE = path.join(CONFIG_DIR, "license-cache.json");

function resolveDataDir(): string {
  const candidates = [
    process.env.INSTALL_GUARD_DATA_DIR || "",
    path.resolve(__dirname, "../data"),
    path.resolve(__dirname, "../../../data"),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "index-meta.json"))) return dir;
  }
  throw new Error("Install Guard OSV index data directory not found. Run 'npm run build:index' first.");
}

function loadIndexFile(dataDir: string, eco: Ecosystem): AdvisoryIndex {
  const gzPath = path.join(dataDir, `${eco}-index.json.gz`);
  if (fs.existsSync(gzPath)) {
    const raw = zlib.gunzipSync(fs.readFileSync(gzPath));
    return JSON.parse(raw.toString("utf8")) as AdvisoryIndex;
  }
  const jsonPath = path.join(dataDir, `${eco}-index.json`);
  if (fs.existsSync(jsonPath)) {
    return JSON.parse(fs.readFileSync(jsonPath, "utf8")) as AdvisoryIndex;
  }
  return {};
}

function loadMeta(dataDir: string): { builtAt?: string; totals?: Record<string, number> } {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, "index-meta.json"), "utf8"));
  } catch {
    return {};
  }
}

function createDiskLicenseCache() {
  return {
    get(key: string): LicenseVerificationResult | null {
      try {
        if (!fs.existsSync(CACHE_FILE)) return null;
        const store = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8")) as Record<
          string,
          { expiresAt: number; value: LicenseVerificationResult }
        >;
        const entry = store[key];
        if (!entry || Date.now() > entry.expiresAt) return null;
        return entry.value;
      } catch {
        return null;
      }
    },
    set(key: string, value: LicenseVerificationResult, ttlSeconds: number): void {
      try {
        fs.mkdirSync(CONFIG_DIR, { recursive: true });
        let store: Record<string, { expiresAt: number; value: LicenseVerificationResult }> = {};
        if (fs.existsSync(CACHE_FILE)) {
          store = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8"));
        }
        store[key] = { expiresAt: Date.now() + ttlSeconds * 1000, value };
        fs.writeFileSync(CACHE_FILE, JSON.stringify(store, null, 2), { mode: 0o600 });
      } catch {
        // non-fatal if home dir is read-only
      }
    },
  };
}

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".venv", "venv", "__pycache__", ".next"]);

function discoverTargetFiles(targetPath: string): string[] {
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Target path not found: ${targetPath}`);
  }
  const stat = fs.statSync(resolved);
  if (stat.isFile()) return [resolved];

  const found: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 3) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        if (detectLockfileType(entry.name)) {
          found.push(path.join(dir, entry.name));
        }
      }
    }
  };
  walk(resolved, 0);
  return found;
}

function shouldFail(result: ScanResult, failOn: string): boolean {
  const mode = failOn.toLowerCase();
  if (mode === "none" || mode === "never") return false;
  if (mode === "malware") {
    return result.summary.malwareCount > 0;
  }
  if (mode === "critical") {
    return (
      result.summary.malwareCount > 0 ||
      result.summary.criticalCount > 0 ||
      result.scriptFindings.some((s) => s.severity === "CRITICAL")
    );
  }
  if (mode === "high") {
    return result.summary.totalFindings > 0 || result.scriptFindings.length > 0;
  }
  return false;
}

function parseFlags(argv: string[]): { positional: string[]; flags: Record<string, string | boolean> } {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx > 0) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith("--")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (arg === "-v") {
      flags.version = true;
    } else if (arg === "-h") {
      flags.help = true;
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function printHelp() {
  console.log(`Install Guard v${VERSION} — Developer Supply-Chain Security Suite (npm & PyPI)

Usage:
  install-guard scan [dir|file] [options]
  install-guard check <npm|pypi> <package> [version] [--format table|json]
  install-guard feed [--ecosystem npm|pypi|all] [--limit 20] [--format table|json]
  install-guard license verify <key>

Scan Options:
  --format <table|json|sarif>       Output format (default: table)
  --fail-on <malware|critical|high|none>
                                    Exit code 1 threshold (default: high)
  --license <key>                   Install Guard Pro license key (or INSTALL_GUARD_LICENSE_KEY env)
  --no-color                        Disable ANSI colors

Pro license: ${INSTALL_GUARD_CHECKOUT_URL}
`);
}

async function resolveTier(licenseKey?: string): Promise<{ tier: "free" | "pro"; licenseNote?: string }> {
  const key = (licenseKey || process.env.INSTALL_GUARD_LICENSE_KEY || "").trim();
  if (!key) return { tier: "free" };

  const res = await verifyGumroadLicense({
    licenseKey: key,
    productId: DEFAULT_GUMROAD_PRODUCT_ID || undefined,
    productPermalink: DEFAULT_GUMROAD_PERMALINK,
    cache: createDiskLicenseCache(),
  });
  if (res.valid) return { tier: "pro" };
  return { tier: "free", licenseNote: `License invalid (${res.reason || "rejected"}); running in Free tier. Get Pro: ${INSTALL_GUARD_CHECKOUT_URL}` };
}

async function cmdScan(positional: string[], flags: Record<string, string | boolean>) {
  const target = positional[0] || ".";
  const format = String(flags.format || "table").toLowerCase();
  const failOn = String(flags["fail-on"] || "high").toLowerCase();
  const color = !flags["no-color"] && process.stdout.isTTY !== false;
  const licenseKey = typeof flags.license === "string" ? flags.license : undefined;

  const { tier, licenseNote } = await resolveTier(licenseKey);
  if (licenseNote) console.error(`[install-guard] ${licenseNote}`);

  const files = discoverTargetFiles(target);
  if (files.length === 0) {
    console.error(`[install-guard] No supported lockfiles or package.json found in ${target}`);
    process.exit(0);
  }

  const dataDir = resolveDataDir();
  const meta = loadMeta(dataDir);

  // If a directory has both a lockfile (package-lock/pnpm/yarn) and package.json,
  // still audit package.json scripts, and only parse package.json deps if no JS lockfile exists in same dir.
  const dirsWithJsLockfile = new Set<string>();
  for (const f of files) {
    const kind = detectLockfileType(f);
    if (kind === "package-lock.json" || kind === "pnpm-lock.yaml" || kind === "yarn.lock") {
      dirsWithJsLockfile.add(path.dirname(f));
    }
  }

  const allDeps: ParsedDependency[] = [];
  const allScripts: InstallScriptFinding[] = [];
  let needsNpm = false;
  let needsPypi = false;

  for (const file of files) {
    const rel = path.relative(process.cwd(), file) || path.basename(file);
    const kind = detectLockfileType(file);
    if (!kind) continue;
    const content = fs.readFileSync(file, "utf8");

    if (kind === "package.json") {
      allScripts.push(...auditPackageJsonScripts(content, rel));
      if (!dirsWithJsLockfile.has(path.dirname(file))) {
        const deps = parseLockfile(rel, content);
        if (deps.length > 0) needsNpm = true;
        allDeps.push(...deps);
      }
      continue;
    }

    const dir = path.dirname(file);
    const companion: { packageJson?: string; pyprojectToml?: string } = {};
    if (kind === "yarn.lock") {
      const pj = path.join(dir, "package.json");
      if (fs.existsSync(pj)) companion.packageJson = fs.readFileSync(pj, "utf8");
    } else if (kind === "poetry.lock") {
      const pp = path.join(dir, "pyproject.toml");
      if (fs.existsSync(pp)) companion.pyprojectToml = fs.readFileSync(pp, "utf8");
    }

    const deps = parseLockfile(rel, content, companion);
    for (const d of deps) {
      if (d.ecosystem === "npm") needsNpm = true;
      else needsPypi = true;
    }
    allDeps.push(...deps);
  }

  const provider = createMemoryIndexProvider({
    npm: needsNpm ? loadIndexFile(dataDir, "npm") : undefined,
    pypi: needsPypi ? loadIndexFile(dataDir, "pypi") : undefined,
  });

  const result = scanDependencies(provider, allDeps, allScripts, {
    tier,
    indexBuiltAt: meta.builtAt,
  });

  if (format === "json") {
    console.log(formatJson(result));
  } else if (format === "sarif") {
    if (tier !== "pro" && result.summary.hiddenTransitiveFindings > 0) {
      console.error(
        `[install-guard] Note: Free tier SARIF includes direct dependencies only (${result.summary.hiddenTransitiveFindings} transitive findings gated). Pass --license <key> for full CI SARIF.`
      );
    }
    console.log(formatSarif(result, VERSION));
  } else {
    console.log(formatTable(result, color));
  }

  if (shouldFail(result, failOn)) {
    process.exit(1);
  }
}

async function cmdCheck(positional: string[], flags: Record<string, string | boolean>) {
  const ecoRaw = (positional[0] || "").toLowerCase();
  const pkg = positional[1];
  const version = positional[2];
  if ((ecoRaw !== "npm" && ecoRaw !== "pypi") || !pkg) {
    console.error("Usage: install-guard check <npm|pypi> <package> [version]");
    process.exit(2);
  }
  const ecosystem = ecoRaw as Ecosystem;
  const dataDir = resolveDataDir();
  const idx = loadIndexFile(dataDir, ecosystem);
  const provider = createMemoryIndexProvider(ecosystem === "npm" ? { npm: idx } : { pypi: idx });
  const findings = checkSinglePackage(provider, ecosystem, pkg, version);
  const format = String(flags.format || "table").toLowerCase();

  if (format === "json") {
    console.log(JSON.stringify({ ecosystem, package: pkg, version: version || null, safe: findings.length === 0, findings }, null, 2));
  } else if (findings.length === 0) {
    console.log(`✓ ${ecosystem}:${pkg}${version ? `@${version}` : ""} — No known MAL-* malware or Critical/High CVEs in OSV index.`);
  } else {
    console.log(`✗ Found ${findings.length} advisory(ies) for ${ecosystem}:${pkg}${version ? `@${version}` : ""}:`);
    for (const f of findings) {
      const fix = f.fixedVersion ? ` | fix: ${f.fixedVersion}` : "";
      console.log(`  [${f.type}/${f.severity}] ${f.id}${f.alias ? ` (${f.alias})` : ""}${fix}`);
      console.log(`    ${f.summary}`);
      console.log(`    ${f.url}`);
    }
  }
  if (findings.length > 0) process.exit(1);
}

async function cmdFeed(flags: Record<string, string | boolean>) {
  const eco = String(flags.ecosystem || "all").toLowerCase();
  const limit = Math.min(100, Math.max(1, Number(flags.limit || 20) || 20));
  const format = String(flags.format || "table").toLowerCase();
  const dataDir = resolveDataDir();
  const feedData = JSON.parse(fs.readFileSync(path.join(dataDir, "feed-latest.json"), "utf8")) as {
    generatedAt: string;
    npm: FeedItem[];
    pypi: FeedItem[];
    all: FeedItem[];
  };
  const items: FeedItem[] =
    eco === "npm" ? feedData.npm.slice(0, limit) : eco === "pypi" ? feedData.pypi.slice(0, limit) : feedData.all.slice(0, limit);

  if (format === "json") {
    console.log(JSON.stringify({ generatedAt: feedData.generatedAt, ecosystem: eco, count: items.length, items }, null, 2));
    return;
  }

  console.log(`Install Guard — Latest OSV Malware Feed (${eco}, showing ${items.length}, updated ${feedData.generatedAt.slice(0, 10)})`);
  for (const item of items) {
    console.log(`  ${item.published}  [${item.ecosystem.padEnd(4)}]  ${item.id}  ${item.package} — ${item.summary}`);
  }
}

async function cmdLicense(positional: string[]) {
  const sub = positional[0];
  const key = positional[1];
  if (sub !== "verify" || !key) {
    console.error("Usage: install-guard license verify <key>");
    process.exit(2);
  }
  const res = await verifyGumroadLicense({
    licenseKey: key,
    productId: DEFAULT_GUMROAD_PRODUCT_ID || undefined,
    productPermalink: DEFAULT_GUMROAD_PERMALINK,
    cache: createDiskLicenseCache(),
  });
  console.log(JSON.stringify(res, null, 2));
  if (!res.valid) process.exit(1);
}

async function main() {
  const { positional, flags } = parseFlags(process.argv.slice(2));
  if (flags.version) {
    console.log(VERSION);
    return;
  }
  const cmd = positional[0];
  if (!cmd || flags.help || cmd === "help") {
    printHelp();
    return;
  }

  switch (cmd) {
    case "scan":
      await cmdScan(positional.slice(1), flags);
      break;
    case "check":
      await cmdCheck(positional.slice(1), flags);
      break;
    case "feed":
      await cmdFeed(flags);
      break;
    case "license":
      await cmdLicense(positional.slice(1));
      break;
    default:
      console.error(`Unknown command: ${cmd}`);
      printHelp();
      process.exit(2);
  }
}

main().catch((err) => {
  console.error(`[install-guard] Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(2);
});
