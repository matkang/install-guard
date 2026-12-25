import { ACTION_VERSION } from "./scan.mjs";

export const LINKS = {
  pro: "https://vortex4844.gumroad.com/l/qpdija",
  rapidapi: "https://rapidapi.com/minjaenova/api/npm-and-pypi-supply-chain-security",
  zyla: "https://zylalabs.com/api-marketplace/other/npm+and+pypi+supply+chain+security+api/17445",
  mcp: "dev.workers.minjae-nova.install-guard-mcp/install-guard",
  repo: "https://github.com/matkang/install-guard",
};

const RULE_META = {
  "IG-TYPOSQUAT": { name: "PossibleTyposquatting", description: "Dependency name closely resembles a popular package" },
  "IG-SPEC-GIT": { name: "GitDependencySource", description: "Dependency installed directly from a git/VCS source" },
  "IG-SPEC-URL": { name: "UrlDependencySource", description: "Dependency installed directly from a URL" },
  "IG-SPEC-UNPINNED": { name: "UnpinnedDependency", description: "Dependency is not pinned to an exact version" },
  "IG-SPEC-LOCAL": { name: "LocalPathDependency", description: "Dependency installed from a local path" },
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

/** Builds a SARIF 2.1.0 log accepted by github/codeql-action/upload-sarif. */
export function buildSarif(findings, meta = {}) {
  const rules = new Map();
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
        fullDescription: { text: f.message.slice(0, 1000) },
        defaultConfiguration: { level: sarifLevel(f) },
        help: {
          text: `${f.message}\n\nInstall Guard: ${LINKS.repo}`,
          markdown: `${f.message}\n\n[Install Guard](${LINKS.repo}) · [Pro](${LINKS.pro})`,
        },
        properties: {
          tags: ["security", "supply-chain", f.ecosystem || "npm", f.category || "vulnerability"].filter(Boolean),
          "security-severity": securitySeverity(f),
          precision: f.category === "typosquatting" || f.category === "dependency-source" ? "medium" : "high",
        },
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
            region: { startLine: line },
          },
        },
      ],
      partialFingerprints: {
        installGuardV1: [f.ruleId, f.sourceFile, f.package || "", f.version || ""].join("|"),
      },
      properties: {
        severity: f.severity,
        category: f.category,
        ...(f.package ? { package: f.package } : {}),
        ...(f.version ? { version: f.version } : {}),
        ...(f.fixedVersion ? { fixedVersion: f.fixedVersion } : {}),
      },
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
            rules: Array.from(rules.values()),
          },
        },
        automationDetails: { id: "install-guard/" },
        originalUriBaseIds: meta.srcRoot ? { "%SRCROOT%": { uri: meta.srcRoot } } : undefined,
        invocations: [
          {
            executionSuccessful: true,
            endTimeUtc: meta.endTimeUtc || new Date().toISOString(),
          },
        ],
        results,
      },
    ],
  };
}

/** Structural validation of a SARIF 2.1.0 log (subset required by GitHub code scanning). */
export function validateSarif(log) {
  const errors = [];
  if (!log || typeof log !== "object") return ["log is not an object"];
  if (log.version !== "2.1.0") errors.push("version must be 2.1.0");
  if (!Array.isArray(log.runs) || log.runs.length === 0) errors.push("runs must be a non-empty array");
  for (const [i, run] of (log.runs || []).entries()) {
    const driver = run?.tool?.driver;
    if (!driver || typeof driver.name !== "string" || !driver.name) errors.push(`runs[${i}].tool.driver.name missing`);
    const rules = driver?.rules || [];
    const ids = new Set();
    rules.forEach((r, j) => {
      if (typeof r.id !== "string" || !r.id) errors.push(`rule[${j}] id missing`);
      if (ids.has(r.id)) errors.push(`duplicate rule id ${r.id}`);
      ids.add(r.id);
      const ss = r.properties?.["security-severity"];
      if (ss !== undefined && (typeof ss !== "string" || Number.isNaN(Number(ss)) || Number(ss) < 0 || Number(ss) > 10)) {
        errors.push(`rule ${r.id} security-severity invalid`);
      }
    });
    if (!Array.isArray(run.results)) errors.push(`runs[${i}].results missing`);
    for (const [k, res] of (run.results || []).entries()) {
      if (typeof res.ruleId !== "string" || !ids.has(res.ruleId)) errors.push(`result[${k}] ruleId not declared`);
      if (res.ruleIndex !== undefined && rules[res.ruleIndex]?.id !== res.ruleId) errors.push(`result[${k}] ruleIndex mismatch`);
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

export const COMMENT_MARKER = "<!-- install-guard-action -->";

export function buildMarkdownReport(report, opts = {}) {
  const { counts, riskScore, findings, scannedFiles, dependencies, tier, liveOsv, compliance } = report;
  const verdict = report.failed ? "❌ Policy failed" : findings.length ? "⚠️ Findings below failure threshold" : "✅ No blocking issues";
  const lines = [];
  if (opts.marker) lines.push(COMMENT_MARKER);
  lines.push(`## 🛡️ Install Guard — Supply-Chain Scan`);
  lines.push("");
  lines.push(`**${verdict}** · Risk score **${riskScore}/100** · ${findings.length} finding(s) · ${dependencies.length} dependencies across ${scannedFiles.length} manifest(s)`);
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
    if (findings.length > shown.length) lines.push(`\n_…and ${findings.length - shown.length} more finding(s). See the SARIF upload or job log._`);
    lines.push("");
  }
  if (compliance) {
    lines.push("### Pro compliance summary");
    lines.push("");
    for (const row of compliance) lines.push(`- ${row}`);
    lines.push("");
  }
  const liveText = liveOsv.status === "ok" ? "live OSV.dev query OK" : liveOsv.status === "disabled" ? "live OSV.dev disabled" : `live OSV.dev ${liveOsv.status} (bundled snapshot used)`;
  lines.push(`<sub>Tier: ${tier === "pro" ? "Pro" : "Free"} · ${liveText} · OSV snapshot ${(report.indexBuiltAt || "").slice(0, 10)} · fail-on: ${report.failOn}</sub>`);
  lines.push("");
  lines.push(`<sub>Install Guard ${ACTION_VERSION} · [Pro license ($12 lifetime)](${LINKS.pro}) · [RapidAPI](${LINKS.rapidapi}) · [Zyla API Hub](${LINKS.zyla}) · MCP: \`${LINKS.mcp}\`</sub>`);
  return lines.join("\n");
}
