import type { ParsedDependency } from "../types.js";
/**
 * Parses npm package-lock.json (v1, v2, v3) with accurate direct vs transitive detection.
 */
export declare function parsePackageLock(content: string, sourceFile?: string): ParsedDependency[];
