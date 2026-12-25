export type Ecosystem = "npm" | "pypi";
export type LockfileType = "package-lock.json" | "pnpm-lock.yaml" | "yarn.lock" | "requirements.txt" | "poetry.lock" | "uv.lock" | "package.json";
export type Severity = "CRITICAL" | "HIGH";
export type AdvisoryType = "MALWARE" | "CVE";
/** Compact record stored in npm-index.json / pypi-index.json */
export interface CompactAdvisory {
    id: string;
    /** "M" = Malware (MAL-*), "V" = Vulnerability (CVE/GHSA) */
    t: "M" | "V";
    /** "C" = CRITICAL, "H" = HIGH */
    s: "C" | "H";
    /** Short summary */
    d: string;
    /** Published YYYY-MM-DD */
    p: string;
    /** Modified YYYY-MM-DD (optional) */
    m?: string;
    /** Primary CVE alias (optional) */
    a?: string;
    /** Affected ranges: [introduced, fixed, last_affected] */
    r?: Array<[string, string, string]>;
    /** Explicit affected versions (optional) */
    v?: string[];
}
export type AdvisoryIndex = Record<string, CompactAdvisory[]>;
export interface ParsedDependency {
    ecosystem: Ecosystem;
    name: string;
    normalizedName: string;
    version: string;
    direct: boolean;
    dev?: boolean;
    line?: number;
    sourceFile: string;
}
export interface VulnerabilityFinding {
    id: string;
    alias?: string;
    type: AdvisoryType;
    severity: Severity;
    ecosystem: Ecosystem;
    package: string;
    installedVersion: string;
    fixedVersion?: string;
    direct: boolean;
    summary: string;
    published: string;
    url: string;
    sourceFile: string;
    line?: number;
}
export interface InstallScriptFinding {
    ruleId: string;
    severity: Severity;
    scriptName: string;
    scriptCommand: string;
    reason: string;
    sourceFile: string;
    line?: number;
}
export interface ScanSummary {
    scannedFiles: string[];
    totalDependencies: number;
    directDependencies: number;
    transitiveDependencies: number;
    totalFindings: number;
    malwareCount: number;
    criticalCount: number;
    highCount: number;
    installScriptRisks: number;
    hiddenTransitiveFindings: number;
    tier: "free" | "pro";
}
export interface ScanResult {
    summary: ScanSummary;
    findings: VulnerabilityFinding[];
    scriptFindings: InstallScriptFinding[];
    indexBuiltAt?: string;
}
export interface ScanOptions {
    tier?: "free" | "pro";
    indexBuiltAt?: string;
    maxFreeFindings?: number;
}
export interface FeedItem {
    id: string;
    ecosystem: Ecosystem;
    package: string;
    summary: string;
    published: string;
    modified?: string;
    url: string;
}
export interface LicenseVerificationResult {
    valid: boolean;
    tier: "free" | "pro";
    reason?: string;
    email?: string;
    productId?: string;
    cached?: boolean;
    checkedAt: string;
}
