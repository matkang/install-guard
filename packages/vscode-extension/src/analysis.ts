/**
 * Editor-agnostic analysis engine for the Install Guard VS Code / Cursor / Windsurf extension.
 *
 * Produces line-anchored issues for dependency manifests and lockfiles:
 *  - OSV malware (MAL-*) and Critical/High vulnerabilities (bundled offline OSV snapshot)
 *  - Typosquatting / dependency-confusion look-alike names
 *  - Suspicious lifecycle / install scripts in package.json
 *  - Unpinned, git, URL and local-path dependency specifiers
 *
 * No `vscode` import here so the logic is unit-testable in plain Node.
 */
import * as path from "node:path";
import {
  auditPackageJsonScripts,
  createMemoryIndexProvider,
  detectLockfileType,
  parseLockfile,
  parsePackageJsonDeps,
  scanDependencies,
  normalizePackageName,
  type AdvisoryIndex,
  type Ecosystem,
  type ParsedDependency,
} from "../../core/dist/index.js";
// Reuse the battle-tested heuristics shipped with the Install Guard GitHub Action.
// @ts-ignore -- plain ESM modules without type declarations
import { auditPackageJsonSpecs, auditRequirementsSpecs, parsePyprojectToml } from "../../action/src/specs.mjs";
// @ts-ignore -- plain ESM modules without type declarations
import { detectTyposquat } from "../../action/src/typosquat.mjs";

export type IssueSeverity = "critical" | "high" | "medium" | "low";
export type IssueCategory = "malware" | "vulnerability" | "typosquat" | "install-script" | "dependency-source";

export interface EditorIssue {
  /** 1-based line number */
  line: number;
  /** Token on the line to underline (package name / script hook). Empty = whole trimmed line. */
  token?: string;
  severity: IssueSeverity;
  category: IssueCategory;
  /** OSV ID, CVE alias, or rule ID */
  id: string;
  alias?: string;
  ruleId?: string;
  ecosystem?: Ecosystem;
  package?: string;
  version?: string;
  direct?: boolean;
  title: string;
  reason: string;
  remediation: string;
  url?: string;
}

export interface AnalysisResult {
  supported: boolean;
  kind: string | null;
  issues: EditorIssue[];
  dependencyCount: number;
  hiddenTransitiveFindings: number;
  parseError?: string;
}

export interface AnalysisOptions {
  tier: "free" | "pro";
  indexes: { npm?: AdvisoryIndex; pypi?: AdvisoryIndex };
  /** Companion file contents (same directory) */
  companion?: { packageJson?: string; pyprojectToml?: string };
  /** Report unpinned dependency specifiers (default true) */
  reportUnpinned?: boolean;
}

export type ManifestKind =
  | "package.json"
  | "package-lock.json"
  | "pnpm-lock.yaml"
  | "yarn.lock"
  | "requirements.txt"
  | "pyproject.toml"
  | "poetry.lock"
  | "uv.lock";

export function detectManifestKind(filePath: string): ManifestKind | null {
  const base = path.basename(filePath).toLowerCase();
  if (base === "pyproject.toml") return "pyproject.toml";
  return (detectLockfileType(base) as ManifestKind | null) ?? null;
}

interface SpecFinding {
  ruleId: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  ecosystem: Ecosystem;
  package: string;
  spec: string;
  reason: string;
  line?: number;
}

interface DeclaredDep {
  ecosystem: Ecosystem;
  name: string;
  normalizedName: string;
  spec: string;
  line?: number;
}

const SEV_MAP: Record<string, IssueSeverity> = { CRITICAL: "critical", HIGH: "high", MEDIUM: "medium", LOW: "low" };

function specRemediation(ruleId: string, ecosystem: Ecosystem | undefined, pkg: string | undefined): string {
  const name = pkg ?? "the dependency";
  switch (ruleId) {
    case "IG-SPEC-GIT":
      return `Prefer the registry release of \`${name}\` pinned to an exact version, or pin the git dependency to an immutable commit SHA you have reviewed.`;
    case "IG-SPEC-URL":
      return `Replace the URL dependency with the official registry release of \`${name}\` and commit a lockfile with integrity hashes.`;
    case "IG-SPEC-LOCAL":
      return `Confirm \`${name}\` is an intentional local/workspace package; local paths are not covered by registry provenance.`;
    case "IG-SPEC-UNPINNED":
      return ecosystem === "pypi"
        ? `Pin \`${name}\` to an exact version (e.g. \`${name}==1.2.3\`) or commit a lockfile (uv.lock / poetry.lock) with hashes.`
        : `Replace the floating specifier with an exact version (e.g. \`"1.2.3"\`) and commit package-lock.json.`;
    default:
      return "Review this dependency source before installing.";
  }
}

function toSpecIssue(f: SpecFinding): EditorIssue {
  const sev = SEV_MAP[f.severity] ?? "medium";
  const label =
    f.ruleId === "IG-SPEC-GIT" ? "Git dependency" :
    f.ruleId === "IG-SPEC-URL" ? "URL dependency" :
    f.ruleId === "IG-SPEC-LOCAL" ? "Local path dependency" :
    "Unpinned dependency";
  return {
    line: f.line ?? 1,
    token: f.package,
    severity: sev,
    category: "dependency-source",
    id: f.ruleId,
    ruleId: f.ruleId,
    ecosystem: f.ecosystem,
    package: f.package,
    title: `${label}: ${f.package}${f.spec ? ` (${f.spec})` : ""}`,
    reason: f.reason,
    remediation: specRemediation(f.ruleId, f.ecosystem, f.package),
  };
}

function typosquatIssues(declared: Array<{ ecosystem: Ecosystem; name: string; line?: number }>): EditorIssue[] {
  const out: EditorIssue[] = [];
  const seen = new Set<string>();
  for (const d of declared) {
    const key = `${d.ecosystem}|${d.name.toLowerCase()}|${d.line ?? 0}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const hit = detectTyposquat(d.ecosystem, d.name) as { target: string; distance: number; reason: string } | null;
    if (!hit) continue;
    out.push({
      line: d.line ?? 1,
      token: d.name,
      severity: "high",
      category: "typosquat",
      id: "IG-TYPO-001",
      ruleId: "IG-TYPO-001",
      ecosystem: d.ecosystem,
      package: d.name,
      title: `Possible typosquat: ${d.name} resembles ${hit.target}`,
      reason: `\`${d.name}\` is not a well-known package and is a ${hit.reason} away from the popular ${d.ecosystem} package \`${hit.target}\`. Typosquatted packages are a common malware delivery vector.`,
      remediation: `Verify the spelling. If you meant \`${hit.target}\`, replace \`${d.name}\` with \`${hit.target}\`; otherwise confirm the publisher and repository before installing.`,
      url: d.ecosystem === "npm" ? `https://www.npmjs.com/package/${hit.target}` : `https://pypi.org/project/${hit.target}/`,
    });
  }
  return out;
}

function isPlaceholderPyVersion(d: ParsedDependency): boolean {
  return d.ecosystem === "pypi" && d.version === "0.0.0";
}

function osvIssues(
  deps: ParsedDependency[],
  options: AnalysisOptions
): { issues: EditorIssue[]; hidden: number } {
  const versioned = deps.filter((d) => d.version && !isPlaceholderPyVersion(d) && !/^(git\+|https?:|file:)/i.test(d.version));
  if (versioned.length === 0) return { issues: [], hidden: 0 };
  const needNpm = versioned.some((d) => d.ecosystem === "npm");
  const needPypi = versioned.some((d) => d.ecosystem === "pypi");
  const provider = createMemoryIndexProvider({
    npm: needNpm ? options.indexes.npm : undefined,
    pypi: needPypi ? options.indexes.pypi : undefined,
  });
  const result = scanDependencies(provider, versioned, [], { tier: options.tier });
  const issues = result.findings.map<EditorIssue>((f) => {
    const malware = f.type === "MALWARE";
    const idLabel = f.alias ? `${f.alias} (${f.id})` : f.id;
    return {
      line: f.line ?? 1,
      token: f.package,
      severity: malware || f.severity === "CRITICAL" ? "critical" : "high",
      category: malware ? "malware" : "vulnerability",
      id: f.id,
      alias: f.alias,
      ecosystem: f.ecosystem,
      package: f.package,
      version: f.installedVersion,
      direct: f.direct,
      title: `${malware ? "Malicious package" : `${f.severity} vulnerability`}: ${f.package}@${f.installedVersion}`,
      reason: `${idLabel}: ${f.summary}`,
      remediation: malware
        ? `Remove \`${f.package}\` immediately, delete lockfile entries and node_modules/.venv, rotate any credentials that were present during install, and audit install scripts.`
        : f.fixedVersion
          ? `Upgrade \`${f.package}\` to \`${f.fixedVersion}\` or later${f.direct ? "" : " (transitive dependency — upgrade the direct parent or add an override/resolution)"}.`
          : `No fixed version is published. Remove \`${f.package}\` or replace it with a maintained alternative.`,
      url: f.url,
    };
  });
  // Collapse duplicate records of the same CVE published under different databases
  // (e.g. GHSA + PYSEC sharing one CVE alias) so each line shows one squiggle per vulnerability.
  const deduped: EditorIssue[] = [];
  const byKey = new Map<string, EditorIssue>();
  for (const i of issues) {
    const cve = i.alias ?? (i.id.startsWith("CVE-") ? i.id : undefined);
    if (!cve) {
      deduped.push(i);
      continue;
    }
    const key = `${i.line}|${i.package}|${i.version}|${cve}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, i);
      deduped.push(i);
    } else if (prev.severity !== "critical" && i.severity === "critical") {
      prev.severity = "critical";
      prev.title = prev.title.replace(/^HIGH/, "CRITICAL");
    }
  }
  return { issues: deduped, hidden: result.summary.hiddenTransitiveFindings };
}

function declaredFromDeps(deps: ParsedDependency[]): Array<{ ecosystem: Ecosystem; name: string; line?: number }> {
  return deps.filter((d) => d.direct).map((d) => ({ ecosystem: d.ecosystem, name: d.name, line: d.line }));
}

/** Analyze one manifest/lockfile. Never throws: parse errors return an empty issue list. */
export function analyzeManifest(filePath: string, content: string, options: AnalysisOptions): AnalysisResult {
  const kind = detectManifestKind(filePath);
  const empty: AnalysisResult = { supported: false, kind, issues: [], dependencyCount: 0, hiddenTransitiveFindings: 0 };
  if (!kind) return empty;
  const reportUnpinned = options.reportUnpinned !== false;
  const issues: EditorIssue[] = [];
  let deps: ParsedDependency[] = [];
  let hidden = 0;

  try {
    if (kind === "package.json") {
      let pkg: Record<string, unknown>;
      try {
        pkg = JSON.parse(content) as Record<string, unknown>;
      } catch (err) {
        // Mid-edit JSON is often invalid; keep quiet rather than showing stale noise.
        return { ...empty, supported: true, parseError: err instanceof Error ? err.message : String(err) };
      }
      void pkg;
      deps = parsePackageJsonDeps(content, filePath);
      const spec = auditPackageJsonSpecs(content, filePath) as { findings: SpecFinding[]; declared: DeclaredDep[] };
      for (const f of spec.findings) {
        if (!reportUnpinned && f.ruleId === "IG-SPEC-UNPINNED") continue;
        issues.push(toSpecIssue(f));
      }
      issues.push(...typosquatIssues(spec.declared));
      for (const sf of auditPackageJsonScripts(content, filePath)) {
        issues.push({
          line: sf.line ?? 1,
          token: `"${sf.scriptName}"`,
          severity: sf.severity === "CRITICAL" ? "critical" : "high",
          category: "install-script",
          id: sf.ruleId,
          ruleId: sf.ruleId,
          ecosystem: "npm",
          title: `Suspicious ${sf.scriptName} script (${sf.severity})`,
          reason: `${sf.reason}. Command: \`${sf.scriptCommand.length > 160 ? sf.scriptCommand.slice(0, 157) + "..." : sf.scriptCommand}\``,
          remediation: `Review the \`${sf.scriptName}\` hook. Remove it if it is not required, or run installs with \`npm ci --ignore-scripts\` in CI until it is verified.`,
        });
      }
    } else if (kind === "requirements.txt") {
      deps = parseLockfile(filePath, content);
      const audit = auditRequirementsSpecs(content, filePath) as { findings: SpecFinding[]; declared: DeclaredDep[] };
      for (const f of audit.findings) {
        if (!reportUnpinned && f.ruleId === "IG-SPEC-UNPINNED") continue;
        issues.push(toSpecIssue(f));
      }
      issues.push(...typosquatIssues(audit.declared));
    } else if (kind === "pyproject.toml") {
      const parsed = parsePyprojectToml(content, filePath) as { findings: SpecFinding[]; declared: DeclaredDep[] };
      for (const f of parsed.findings) {
        if (!reportUnpinned && f.ruleId === "IG-SPEC-UNPINNED") continue;
        issues.push(toSpecIssue(f));
      }
      issues.push(...typosquatIssues(parsed.declared));
      deps = parsed.declared.map((d) => {
        const raw = String(d.spec ?? "").replace(/^["']|["']$/g, "").trim();
        const m = /^(?:==)?\s*v?(\d[A-Za-z0-9.!+_-]*)\s*$/.exec(raw);
        const inline = /version\s*=\s*["']=?=?([^"']+)["']/.exec(String(d.spec ?? ""));
        return {
          ecosystem: "pypi" as const,
          name: d.name,
          normalizedName: d.normalizedName || normalizePackageName("pypi", d.name),
          version: m ? m[1] : inline ? inline[1].trim() : "",
          direct: true,
          line: d.line,
          sourceFile: filePath,
        };
      });
    } else {
      deps = parseLockfile(filePath, content, options.companion ?? {});
      issues.push(...typosquatIssues(declaredFromDeps(deps)));
    }
  } catch (err) {
    return { ...empty, supported: true, parseError: err instanceof Error ? err.message : String(err) };
  }

  const osv = osvIssues(deps, options);
  issues.push(...osv.issues);
  hidden = osv.hidden;

  const order: Record<IssueSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  issues.sort((a, b) => a.line - b.line || order[a.severity] - order[b.severity] || a.id.localeCompare(b.id));
  return { supported: true, kind, issues, dependencyCount: deps.length, hiddenTransitiveFindings: hidden };
}

/** Convert a 1-based issue line + token into a 0-based character range within the document lines. */
export function issueRange(
  lines: string[],
  issue: Pick<EditorIssue, "line" | "token">
): { startLine: number; startChar: number; endLine: number; endChar: number } {
  const idx = Math.min(Math.max(0, issue.line - 1), Math.max(0, lines.length - 1));
  const text = lines[idx] ?? "";
  if (issue.token) {
    const at = text.indexOf(issue.token);
    if (at >= 0) return { startLine: idx, startChar: at, endLine: idx, endChar: at + issue.token.length };
    // Scoped / quoted variants
    const bare = issue.token.replace(/^"|"$/g, "");
    const at2 = text.indexOf(bare);
    if (bare && at2 >= 0) return { startLine: idx, startChar: at2, endLine: idx, endChar: at2 + bare.length };
  }
  const first = text.search(/\S/);
  const start = first >= 0 ? first : 0;
  const end = Math.max(start + 1, text.trimEnd().length);
  return { startLine: idx, startChar: start, endLine: idx, endChar: end };
}
