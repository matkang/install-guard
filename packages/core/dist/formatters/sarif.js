/**
 * Formats scan results as valid GitHub Code Scanning SARIF 2.1.0 JSON.
 */
export function formatSarif(result, toolVersion = "1.0.0") {
    const rulesMap = new Map();
    const results = [];
    for (const f of result.findings) {
        if (!rulesMap.has(f.id)) {
            rulesMap.set(f.id, {
                id: f.id,
                name: f.type === "MALWARE" ? "MaliciousPackage" : "VulnerableDependency",
                shortDescription: {
                    text: f.type === "MALWARE" ? `Malicious ${f.ecosystem} package: ${f.package}` : `${f.severity} vulnerability in ${f.package}`,
                },
                fullDescription: { text: f.summary },
                helpUri: f.url,
                properties: {
                    tags: ["security", "supply-chain", f.ecosystem, f.type.toLowerCase()],
                    "security-severity": f.type === "MALWARE" ? "10.0" : f.severity === "CRITICAL" ? "9.5" : "7.5",
                },
            });
        }
        results.push({
            ruleId: f.id,
            level: f.type === "MALWARE" || f.severity === "CRITICAL" ? "error" : "warning",
            message: {
                text: `${f.type === "MALWARE" ? "MALWARE" : f.severity}: ${f.package}@${f.installedVersion} (${f.ecosystem}, ${f.direct ? "direct" : "transitive"}) — ${f.summary}` +
                    (f.fixedVersion ? ` Upgrade to >= ${f.fixedVersion}.` : ""),
            },
            locations: [
                {
                    physicalLocation: {
                        artifactLocation: { uri: f.sourceFile },
                        region: { startLine: f.line ?? 1 },
                    },
                },
            ],
        });
    }
    for (const sf of result.scriptFindings) {
        if (!rulesMap.has(sf.ruleId)) {
            rulesMap.set(sf.ruleId, {
                id: sf.ruleId,
                name: "SuspiciousInstallScript",
                shortDescription: { text: sf.reason },
                properties: {
                    tags: ["security", "supply-chain", "npm-scripts"],
                    "security-severity": sf.severity === "CRITICAL" ? "9.5" : "7.5",
                },
            });
        }
        results.push({
            ruleId: sf.ruleId,
            level: sf.severity === "CRITICAL" ? "error" : "warning",
            message: {
                text: `Risky ${sf.scriptName} script: ${sf.reason} (${sf.scriptCommand})`,
            },
            locations: [
                {
                    physicalLocation: {
                        artifactLocation: { uri: sf.sourceFile },
                        region: { startLine: sf.line ?? 1 },
                    },
                },
            ],
        });
    }
    const sarif = {
        $schema: "https://json.schemastore.org/sarif-2.1.0.json",
        version: "2.1.0",
        runs: [
            {
                tool: {
                    driver: {
                        name: "Install Guard",
                        version: toolVersion,
                        informationUri: "https://install-guard-mcp.minjae-nova.workers.dev",
                        rules: Array.from(rulesMap.values()),
                    },
                },
                results,
            },
        ],
    };
    return JSON.stringify(sarif, null, 2);
}
