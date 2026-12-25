import type { ParsedDependency } from "../types.js";
/**
 * Parses yarn.lock (both Yarn v1 Classic and Yarn v2+ Berry).
 * Optional packageJsonContent enables exact direct vs transitive classification.
 */
export declare function parseYarnLock(content: string, sourceFile?: string, packageJsonContent?: string): ParsedDependency[];
