import type { InstallScriptFinding } from "./types.js";
/**
 * Audits package.json install/lifecycle scripts for malicious or high-risk commands.
 */
export declare function auditPackageJsonScripts(content: string, sourceFile?: string): InstallScriptFinding[];
