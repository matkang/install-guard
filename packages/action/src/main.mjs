import fs from "node:fs";
import path from "node:path";
import { verifyGumroadLicense, INSTALL_GUARD_GUMROAD_PRODUCT_ID } from "../../core/dist/license.js";
import { runScan, computeRiskScore, shouldFail, countBySeverity, FAIL_LEVELS, ACTION_VERSION } from "./scan.mjs";
import { upsertPrComment } from "./comment.mjs";
import { buildSarif, validateSarif, buildMarkdownReport, COMMENT_MARKER } from "./report.mjs";

// Bundled as CommonJS: __dirname is the dist/ directory provided by the CJS wrapper.
const moduleDir = typeof __dirname !== "undefined" ? __dirname : process.cwd();

function getInput(name, fallback = "") {
  const key = `INPUT_${name.replace(/ /g, "_").toUpperCase()}`;
  // GitHub sets INPUT_<NAME> keeping hyphens; also accept the underscore form.
  const v = process.env[key] ?? process.env[key.replace(/-/g, "_")];
  return v === undefined || v.trim() === "" ? fallback : v.trim();
}

function isTrue(v) {
  return /^(true|1|yes|on)$/i.test(String(v).trim());
}

function cmd(kind, message, props = {}) {
  const p = Object.entries(props)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}=${String(v).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A").replace(/:/g, "%3A").replace(/,/g, "%2C")}`)
    .join(",");
  const msg = String(message).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  process.stdout.write(`::${kind}${p ? " " + p : ""}::${msg}\n`);
}

function setOutput(name, value) {
  const file = process.env.GITHUB_OUTPUT;
  if (file) fs.appendFileSync(file, `${name}=${String(value)}\n`);
}

function appendSummary(markdown) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) fs.appendFileSync(file, markdown + "\n");
}

function parseEcosystems(raw) {
  const v = String(raw || "npm,pypi").toLowerCase();
  if (v === "all" || v === "both") return ["npm", "pypi"];
  const out = new Set();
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
  const fetchFn = endpoint
    ? (url, init) => fetch(endpoint, init)
    : undefined;
  const result = await verifyGumroadLicense({
    licenseKey,
    productId: INSTALL_GUARD_GUMROAD_PRODUCT_ID,
    incrementUsesCount: false,
    fetchFn,
  });
  if (result.valid) return { tier: "pro", note: "Pro license verified" };
  return { tier: "free", note: `License key not accepted (${result.reason || "invalid"}); continuing with the Free tier`, invalid: true };
}

/**
 * Pro policy file: .install-guard.json at the scan root or repository root.
 * { "failOn": "critical", "ignore": { "ids": [], "packages": [], "rules": [], "paths": [] }, "minimumSeverity": "medium" }
 */
function loadPolicy(workspace, scanPath) {
  const candidates = [
    path.resolve(workspace, scanPath || ".", ".install-guard.json"),
    path.resolve(workspace, ".install-guard.json"),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      const policy = JSON.parse(fs.readFileSync(file, "utf8"));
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
    const drop =
      ids.has(f.ruleId) ||
      (f.alias && ids.has(f.alias)) ||
      rules.has(f.ruleId) ||
      (f.package && packages.has(String(f.package).toLowerCase())) ||
      paths.some((p) => String(f.sourceFile || "").startsWith(p)) ||
      ((rank[f.severity] || 0) < minRank && f.category !== "malware");
    if (drop) ignored++;
    else kept.push(f);
  }
  return { findings: kept, ignored };
}

async function githubRequest(method, url, token, body) {
  const res = await fetch(url, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "user-agent": "install-guard-action",
      "x-github-api-version": "2022-11-28",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { ok: res.ok, status: res.status, json };
}

function readEvent() {
  const p = process.env.GITHUB_EVENT_PATH;
  if (!p || !fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; }
}

export async function main() {
  const started = Date.now();
  const workspace = process.env.GITHUB_WORKSPACE || process.cwd();
  const actionRoot = process.env.GITHUB_ACTION_PATH || path.resolve(moduleDir, "..");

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

  console.log(`Install Guard Action v${ACTION_VERSION} — scanning "${scanPath}" (${ecosystems.join(", ")})`);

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
        if (!FAIL_LEVELS.includes(pf)) throw new Error(`Invalid failOn in ${path.basename(policyHit.file)}: ${pf}`);
        failOn = pf;
      }
      policyApplied = true;
      compliance.push(`Policy file \`${path.relative(workspace, policyHit.file) || ".install-guard.json"}\` applied; ${applied.ignored} finding(s) ignored by policy.`);
    } else {
      cmd("warning", `Install Guard: ${path.basename(policyHit.file)} found but custom policy overrides require an Install Guard Pro license; using default policy.`);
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
    compliance.push(`Effective fail-on threshold: ${failOn} → ${failed ? "FAIL" : "PASS"}`);
  }

  let sarifPath = "";
  if (sarifFile) {
    const abs = path.resolve(workspace, sarifFile);
    const repoUrl = process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_SHA
      ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/blob/${process.env.GITHUB_SHA}/`
      : undefined;
    const log = buildSarif(findings, { srcRoot: repoUrl });
    const errors = validateSarif(log);
    if (errors.length) throw new Error(`Generated SARIF failed validation: ${errors.join("; ")}`);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, JSON.stringify(log, null, 2) + "\n");
    sarifPath = sarifFile;
    console.log(`SARIF 2.1.0 written to ${sarifFile} (${findings.length} result(s))`);
  }

  const report = {
    counts, riskScore, findings, scannedFiles: scan.scannedFiles, dependencies: scan.dependencies,
    tier: license.tier, liveOsv: scan.liveOsv, compliance: compliance.length ? compliance : null,
    failed, failOn, indexBuiltAt: scan.indexBuiltAt,
  };

  for (const w of scan.warnings) cmd("warning", `Install Guard: ${w}`);
  if (scan.liveOsv.status === "unavailable" || scan.liveOsv.status === "partial") {
    cmd("warning", `Install Guard: live OSV.dev lookup ${scan.liveOsv.status}${scan.liveOsv.error ? ` (${scan.liveOsv.error})` : ""}; results rely on the bundled OSV snapshot.`);
  }

  // Log table
  if (findings.length === 0) {
    console.log(`No findings. Scanned ${scan.dependencies.length} dependencies in ${scan.scannedFiles.length} manifest(s).`);
  } else {
    for (const f of findings) {
      console.log(`[${f.category === "malware" ? "MALWARE" : f.severity}] ${f.ruleId} ${f.sourceFile}${f.line ? ":" + f.line : ""} — ${f.message}`);
    }
  }
  for (const f of findings.slice(0, 50)) {
    const kind = f.category === "malware" || f.severity === "CRITICAL" ? "error" : f.severity === "HIGH" ? "warning" : "notice";
    cmd(kind, f.message, { file: f.sourceFile, line: f.line || 1, title: `Install Guard: ${f.ruleId}` });
  }

  const summaryMd = buildMarkdownReport(report, { marker: false });
  appendSummary(summaryMd);
  console.log(`Risk score: ${riskScore}/100 · findings: ${findings.length} (critical ${counts.critical}, high ${counts.high}, medium ${counts.medium}, low ${counts.low}) · ${failed ? "FAIL" : "PASS"} (fail-on: ${failOn})`);
  if (license.tier !== "pro") {
    console.log("Install Guard Pro ($12 lifetime) adds custom policy overrides and a compliance summary: https://vortex4844.gumroad.com/l/qpdija");
  }

  // Sticky PR comment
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
          token, repo, prNumber,
          body: buildMarkdownReport(report, { marker: true }),
          apiUrl: process.env.GITHUB_API_URL,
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

  console.log(`Completed in ${((Date.now() - started) / 1000).toFixed(2)}s`);
  if (failed) {
    cmd("error", `Install Guard: policy failed (fail-on: ${failOn}). Risk score ${riskScore}/100 with ${findings.length} finding(s).`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  cmd("error", `Install Guard failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
