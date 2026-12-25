import type { ParsedDependency } from "../types.js";
/**
 * Parses Python uv.lock (TOML [[package]] blocks).
 * Detects virtual/editable root workspace packages and marks their dependencies as direct.
 */
export declare function parseUvLock(content: string, sourceFile?: string): ParsedDependency[];
