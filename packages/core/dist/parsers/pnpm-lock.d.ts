import type { ParsedDependency } from "../types.js";
/**
 * Parses pnpm-lock.yaml (v5, v6, v9) without external YAML dependencies.
 */
export declare function parsePnpmLock(content: string, sourceFile?: string): ParsedDependency[];
