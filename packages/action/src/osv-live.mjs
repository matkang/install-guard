// Live OSV.dev lookups (https://api.osv.dev). Used to catch advisories published
// after the bundled OSV snapshot was built. Network failures degrade gracefully
// to the bundled snapshot; they never fail the scan.

const OSV_API = "https://api.osv.dev";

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
  // Minimal CVSS v3.x base score computation.
  const m = {};
  for (const part of vector.split("/")) {
    const [k, v] = part.split(":");
    if (k && v) m[k] = v;
  }
  const AV = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 }[m.AV];
  const AC = { L: 0.77, H: 0.44 }[m.AC];
  const scopeChanged = m.S === "C";
  const PR = scopeChanged
    ? { N: 0.85, L: 0.68, H: 0.5 }[m.PR]
    : { N: 0.85, L: 0.62, H: 0.27 }[m.PR];
  const UI = { N: 0.85, R: 0.62 }[m.UI];
  const C = { H: 0.56, L: 0.22, N: 0 }[m.C];
  const I = { H: 0.56, L: 0.22, N: 0 }[m.I];
  const A = { H: 0.56, L: 0.22, N: 0 }[m.A];
  if ([AV, AC, PR, UI, C, I, A].some((x) => x === undefined)) return null;
  const iss = 1 - (1 - C) * (1 - I) * (1 - A);
  const impact = scopeChanged ? 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15) : 6.42 * iss;
  if (impact <= 0) return 0;
  const expl = 8.22 * AV * AC * PR * UI;
  let score = scopeChanged ? Math.min(1.08 * (impact + expl), 10) : Math.min(impact + expl, 10);
  score = Math.ceil(score * 10 - 1e-9) / 10;
  return score;
}

export function classifyOsvSeverity(vuln) {
  if (String(vuln.id || "").startsWith("MAL-")) return { severity: "CRITICAL", type: "MALWARE", score: 10 };
  const label = String(vuln.database_specific?.severity || "").toUpperCase();
  let score = null;
  for (const s of vuln.severity || []) {
    if (s.type === "CVSS_V3" && typeof s.score === "string") {
      const v = cvss3BaseScore(s.score);
      if (v !== null) score = Math.max(score ?? 0, v);
    } else if (s.type === "CVSS_V4" && typeof s.score === "string") {
      // CVSS v4 vector: fall back to label when present; otherwise treat as unknown.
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

/**
 * Queries OSV.dev for each dependency and returns advisories not already reported
 * from the bundled snapshot.
 * @returns {{ findings: object[], status: "ok"|"partial"|"unavailable"|"disabled", queried: number, error?: string }}
 */
export async function queryOsvLive(dependencies, options = {}) {
  const fetchImpl = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10000;
  const maxDetails = options.maxDetails ?? 150;
  const known = options.knownIds ?? new Set();

  const unique = new Map();
  for (const d of dependencies) {
    if (!d.version || !/^\d/.test(String(d.version).replace(/^v/, ""))) continue;
    const eco = d.ecosystem === "pypi" ? "PyPI" : "npm";
    const key = `${d.ecosystem}|${d.normalizedName}|${d.version}`;
    if (!unique.has(key)) unique.set(key, { dep: d, eco });
  }
  const entries = Array.from(unique.values());
  if (entries.length === 0) return { findings: [], status: "ok", queried: 0 };

  const hits = []; // { dep, id }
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
              package: { name: dep.ecosystem === "pypi" ? dep.normalizedName : dep.name, ecosystem: eco },
            })),
          }),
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

  // Only fetch details for advisories the snapshot did not already match for this package.
  const idsToFetch = Array.from(new Set(hits.filter((h) => !known.has(`${h.id}|${h.dep.normalizedName}`)).map((h) => h.id)));
  const details = new Map();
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
  const seen = new Set();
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
      origin: "osv.dev",
    });
  }
  const status = failures > 0 || detailFailures > 0 || idsToFetch.length > maxDetails ? "partial" : "ok";
  return { findings, status, queried: entries.length, error: lastError };
}
