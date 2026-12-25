import type { ParsedDependency } from "../types.js";
/**
 * Parses Python poetry.lock (TOML [[package]] blocks).
 * Distinguishes direct vs transitive using sibling pyproject.toml when available,
 * or via dependency graph root inference when only poetry.lock is provided.
 */
export declare function parsePoetryLock(content: string, sourceFile?: string, pyprojectContent?: string): ParsedDependency[];
