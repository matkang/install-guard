import type {
  AdvisoryIndex,
  CompactAdvisory,
  Ecosystem,
  InstallScriptFinding,
  ParsedDependency,
  ScanOptions,
  ScanResult,
  VulnerabilityFinding,
} from "./types.js";
import { matchesSemverOsvRange } from "./semver.js";
import { matchesPep440OsvRange, normalizePyPiName } from "./pep440.js";

export interface IndexProvider {
  getAdvisories(ecosystem: Ecosystem, normalizedPackageName: string): CompactAdvisory[] | undefined;
}

export function createMemoryIndexProvider(indexes: {
  npm?: AdvisoryIndex;
  pypi?: AdvisoryIndex;
}): IndexProvider {
  return {
    getAdvisories(ecosystem, normalizedPackageName) {
      const idx = ecosystem === "npm" ? indexes.npm : indexes.pypi;
      return idx ? idx[normalizedPackageName] : undefined;
    },
  };
}

export function normalizePackageName(ecosystem: Ecosystem, name: string): string {
  return ecosystem === "pypi" ? normalizePyPiName(name) : name.trim().toLowerCase();
}

export function advisoryMatchesVersion(
  ecosystem: Ecosystem,
  version: string | undefined,
  advisory: CompactAdvisory
): { matched: boolean; fixedVersion?: string } {
  // If no version specified (e.g. checking package name directly), match any malware or advisory
  if (!version) {
    const firstFix = advisory.r?.find((r) => Boolean(r[1]))?.[1];
    return { matched: true, fixedVersion: firstFix || undefined };
  }

  // Explicit version list match
  if (advisory.v && advisory.v.includes(version)) {
    const firstFix = advisory.r?.find((r) => Boolean(r[1]))?.[1];
    return { matched: true, fixedVersion: firstFix || undefined };
  }

  // Range match
  if (advisory.r && advisory.r.length > 0) {
    const matcher = ecosystem === "npm" ? matchesSemverOsvRange : matchesPep440OsvRange;
    for (const range of advisory.r) {
      if (matcher(version, range)) {
        return { matched: true, fixedVersion: range[1] || undefined };
      }
    }
    return { matched: false };
  }

  // Malware with neither explicit ranges nor explicit version list affects all versions
  if (advisory.t === "M" && (!advisory.v || advisory.v.length === 0)) {
    return { matched: true };
  }

  return { matched: false };
}

export function checkSinglePackage(
  provider: IndexProvider,
  ecosystem: Ecosystem,
  packageName: string,
  version?: string
): VulnerabilityFinding[] {
  const norm = normalizePackageName(ecosystem, packageName);
  const advisories = provider.getAdvisories(ecosystem, norm);
  if (!advisories || advisories.length === 0) return [];

  const matches: VulnerabilityFinding[] = [];
  for (const adv of advisories) {
    const { matched, fixedVersion } = advisoryMatchesVersion(ecosystem, version, adv);
    if (!matched) continue;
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
      sourceFile: "direct-check",
    });
  }

  return sortFindings(matches);
}

function sortFindings(list: VulnerabilityFinding[]): VulnerabilityFinding[] {
  return [...list].sort((a, b) => {
    // Malware first, then CRITICAL before HIGH, then direct before transitive
    if (a.type !== b.type) return a.type === "MALWARE" ? -1 : 1;
    if (a.severity !== b.severity) return a.severity === "CRITICAL" ? -1 : 1;
    if (a.direct !== b.direct) return a.direct ? -1 : 1;
    return a.package.localeCompare(b.package) || a.id.localeCompare(b.id);
  });
}

export function scanDependencies(
  provider: IndexProvider,
  dependencies: ParsedDependency[],
  scriptFindings: InstallScriptFinding[] = [],
  options: ScanOptions = {}
): ScanResult {
  const tier = options.tier ?? "free";
  const scannedFiles = Array.from(
    new Set([
      ...dependencies.map((d) => d.sourceFile),
      ...scriptFindings.map((s) => s.sourceFile),
    ])
  );

  const directDeps = dependencies.filter((d) => d.direct);
  const transitiveDeps = dependencies.filter((d) => !d.direct);

  const allFindings: VulnerabilityFinding[] = [];
  const seen = new Set<string>();

  for (const dep of dependencies) {
    const advisories = provider.getAdvisories(dep.ecosystem, dep.normalizedName);
    if (!advisories || advisories.length === 0) continue;

    for (const adv of advisories) {
      const { matched, fixedVersion } = advisoryMatchesVersion(dep.ecosystem, dep.version, adv);
      if (!matched) continue;
      const dedupeKey = `${adv.id}@${dep.normalizedName}@${dep.version}@${dep.sourceFile}`;
      if (seen.has(dedupeKey)) continue;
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
        line: dep.line,
      });
    }
  }

  const sortedAll = sortFindings(allFindings);
  let visibleFindings = sortedAll;
  let hiddenTransitiveFindings = 0;

  if (tier === "free") {
    const directFindings = sortedAll.filter((f) => f.direct);
    hiddenTransitiveFindings = sortedAll.length - directFindings.length;
    visibleFindings =
      options.maxFreeFindings !== undefined
        ? directFindings.slice(0, options.maxFreeFindings)
        : directFindings;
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
      tier,
    },
    findings: visibleFindings,
    scriptFindings,
    indexBuiltAt: options.indexBuiltAt,
  };
}
