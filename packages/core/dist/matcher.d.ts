import type { AdvisoryIndex, CompactAdvisory, Ecosystem, InstallScriptFinding, ParsedDependency, ScanOptions, ScanResult, VulnerabilityFinding } from "./types.js";
export interface IndexProvider {
    getAdvisories(ecosystem: Ecosystem, normalizedPackageName: string): CompactAdvisory[] | undefined;
}
export declare function createMemoryIndexProvider(indexes: {
    npm?: AdvisoryIndex;
    pypi?: AdvisoryIndex;
}): IndexProvider;
export declare function normalizePackageName(ecosystem: Ecosystem, name: string): string;
export declare function advisoryMatchesVersion(ecosystem: Ecosystem, version: string | undefined, advisory: CompactAdvisory): {
    matched: boolean;
    fixedVersion?: string;
};
export declare function checkSinglePackage(provider: IndexProvider, ecosystem: Ecosystem, packageName: string, version?: string): VulnerabilityFinding[];
export declare function scanDependencies(provider: IndexProvider, dependencies: ParsedDependency[], scriptFindings?: InstallScriptFinding[], options?: ScanOptions): ScanResult;
