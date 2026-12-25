import { INSTALL_GUARD_CHECKOUT_URL } from "../license.js";
const ANSI = {
    reset: "\x1b[0m",
    bold: "\x1b[1m",
    dim: "\x1b[2m",
    red: "\x1b[31m",
    green: "\x1b[32m",
    yellow: "\x1b[33m",
    cyan: "\x1b[36m",
    bgRed: "\x1b[41m",
    white: "\x1b[37m",
};
export function formatTable(result, color = true) {
    const c = (code, text) => (color ? `${code}${text}${ANSI.reset}` : text);
    const out = [];
    const s = result.summary;
    out.push("");
    out.push(c(ANSI.bold + ANSI.cyan, "Install Guard — Supply-Chain Security Report"));
    out.push(c(ANSI.dim, `Tier: ${s.tier.toUpperCase()} | Files: ${s.scannedFiles.length} | Deps: ${s.totalDependencies} (${s.directDependencies} direct, ${s.transitiveDependencies} transitive)` +
        (result.indexBuiltAt ? ` | Index: ${result.indexBuiltAt.slice(0, 10)}` : "")));
    out.push("");
    if (result.findings.length === 0 && result.scriptFindings.length === 0) {
        out.push(c(ANSI.green + ANSI.bold, "✓ No known malicious packages, critical/high CVEs, or risky install scripts found."));
    }
    else {
        if (result.findings.length > 0) {
            out.push(c(ANSI.bold, `Package Findings (${result.findings.length}):`));
            for (const f of result.findings) {
                const badge = f.type === "MALWARE"
                    ? c(ANSI.bgRed + ANSI.white + ANSI.bold, " MALWARE ")
                    : f.severity === "CRITICAL"
                        ? c(ANSI.red + ANSI.bold, "[CRITICAL]")
                        : c(ANSI.yellow + ANSI.bold, "[HIGH]    ");
                const scope = f.direct ? "direct" : "transitive";
                const fix = f.fixedVersion ? ` -> fix: ${c(ANSI.green, f.fixedVersion)}` : "";
                const alias = f.alias ? ` (${f.alias})` : "";
                out.push(`  ${badge} ${c(ANSI.bold, `${f.package}@${f.installedVersion}`)} [${f.ecosystem}, ${scope}] — ${f.id}${alias}${fix}`);
                out.push(`    ${c(ANSI.dim, f.summary)}`);
                out.push(`    ${c(ANSI.dim, `${f.sourceFile}${f.line ? `:${f.line}` : ""} | ${f.url}`)}`);
            }
            out.push("");
        }
        if (result.scriptFindings.length > 0) {
            out.push(c(ANSI.bold, `Install-Script Risks (${result.scriptFindings.length}):`));
            for (const sf of result.scriptFindings) {
                const badge = sf.severity === "CRITICAL"
                    ? c(ANSI.red + ANSI.bold, "[CRITICAL]")
                    : c(ANSI.yellow + ANSI.bold, "[HIGH]    ");
                out.push(`  ${badge} ${sf.ruleId} in ${sf.sourceFile}${sf.line ? `:${sf.line}` : ""} (${c(ANSI.bold, sf.scriptName)})`);
                out.push(`    Reason:  ${sf.reason}`);
                out.push(`    Command: ${c(ANSI.dim, sf.scriptCommand)}`);
            }
            out.push("");
        }
    }
    if (s.hiddenTransitiveFindings > 0) {
        out.push(c(ANSI.yellow + ANSI.bold, `⚠ ${s.hiddenTransitiveFindings} additional transitive lockfile finding(s) detected in sub-dependencies.`));
        out.push(c(ANSI.dim, `  Unlock full transitive lockfile scanning, CI SARIF export & fix versions with Install Guard Pro (--license <key>): ${INSTALL_GUARD_CHECKOUT_URL}`));
    }
    out.push("");
    out.push(`Summary: ${s.malwareCount} malware, ${s.criticalCount} critical, ${s.highCount} high, ${s.installScriptRisks} install-script risk(s).`);
    return out.join("\n");
}
