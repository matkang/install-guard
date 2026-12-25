import type { ParsedDependency } from "../types.js";
/**
 * Parses Python requirements.txt:
 * - Supports ==, ===, >=, <=, ~=, !=, extras (pkg[extra]), env markers (; ...), hashes (--hash=...), comments (#), line continuations (\).
 */
export declare function parseRequirementsTxt(content: string, sourceFile?: string): ParsedDependency[];
