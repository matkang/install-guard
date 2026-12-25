const LIFECYCLE_HOOKS = new Set([
    "preinstall",
    "install",
    "postinstall",
    "prepare",
    "prepublish",
    "prepublishOnly",
    "preuninstall",
    "postuninstall",
]);
const RULES = [
    {
        id: "IG-SCRIPT-001",
        severity: "CRITICAL",
        pattern: /(?:curl|wget|fetch)\b[^\n|]*\|\s*(?:sh|bash|zsh|dash|ksh|node|python3?|perl|ruby)\b/i,
        reason: "Pipes remote network output directly into a shell or interpreter (classic supply-chain dropper)",
    },
    {
        id: "IG-SCRIPT-002",
        severity: "CRITICAL",
        pattern: /powershell(?:\.exe)?\b[^\n]*(?:-enc(?:odedcommand)?|invoke-expression|\biex\b|downloadstring|bypass)/i,
        reason: "Invokes obfuscated or remote-download PowerShell payload during install",
    },
    {
        id: "IG-SCRIPT-003",
        severity: "CRITICAL",
        pattern: /(?:base64\s+(?:-d|--decode)[^\n]*\|\s*(?:sh|bash|node|python)|eval\s*\(\s*(?:atob|Buffer\.from)\b|Buffer\.from\([^)]+,\s*['"]base64['"]\))/i,
        reason: "Decodes and executes base64-obfuscated payload during package installation",
    },
    {
        id: "IG-SCRIPT-004",
        severity: "CRITICAL",
        pattern: /(?:process\.env|~\/\.ssh|~\/\.aws|~\/\.npmrc|\/etc\/passwd|id_rsa)[^\n]*(?:curl|wget|http|fetch|nc\b|dns|socket)|(?:curl|wget|http|fetch)[^\n]*(?:process\.env|\.ssh|\.aws|\.npmrc|env\b)/i,
        reason: "Potential credential or environment-secret exfiltration during install lifecycle",
    },
    {
        id: "IG-SCRIPT-005",
        severity: "CRITICAL",
        pattern: /(?:\/dev\/tcp\/|\bnc\s+-e\b|bash\s+-i\s+>&|python3?\s+-c\s+['"][^'"]*socket)/i,
        reason: "Reverse-shell or raw socket execution pattern detected in lifecycle hook",
    },
    {
        id: "IG-SCRIPT-006",
        severity: "HIGH",
        pattern: /(?:^|[;&|\s])(?:curl|wget)\s+[^\n]*https?:\/\//i,
        reason: "Downloads external remote content during package install lifecycle",
    },
    {
        id: "IG-SCRIPT-007",
        severity: "HIGH",
        pattern: /node\s+-e\s+['"][^'"]*(?:https?:\/\/|child_process|execSync|spawn\(|eval\()/i,
        reason: "Executes inline Node.js code with network, eval, or child_process spawning",
    },
    {
        id: "IG-SCRIPT-008",
        severity: "HIGH",
        pattern: /(?:chmod\s+\+x\s+[^\n]*(?:\/tmp\/|\.\/)|nohup\s+[^\n]+&)/i,
        reason: "Marks dropped binary executable or spawns detached background process",
    },
];
/**
 * Audits package.json install/lifecycle scripts for malicious or high-risk commands.
 */
export function auditPackageJsonScripts(content, sourceFile = "package.json") {
    let parsed;
    try {
        parsed = JSON.parse(content);
    }
    catch {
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
        const line = lineIdx >= 0 ? lineIdx + 1 : undefined;
        for (const rule of RULES) {
            if (rule.pattern.test(trimmed)) {
                findings.push({
                    ruleId: rule.id,
                    severity: rule.severity,
                    scriptName,
                    scriptCommand: trimmed,
                    reason: rule.reason,
                    sourceFile,
                    line,
                });
                // Report highest-severity matching rule per script hook to avoid duplicate noise
                break;
            }
        }
    }
    return findings;
}
