import type { LockfileType, ParsedDependency } from "../types.js";
import { parsePackageLock } from "./package-lock.js";
import { parsePnpmLock } from "./pnpm-lock.js";
import { parseYarnLock } from "./yarn-lock.js";
import { parseRequirementsTxt } from "./requirements.js";
import { parsePoetryLock } from "./poetry-lock.js";
import { parseUvLock } from "./uv-lock.js";
export { parsePackageLock, parsePnpmLock, parseYarnLock, parseRequirementsTxt, parsePoetryLock, parseUvLock, };
export declare function detectLockfileType(filename: string): LockfileType | null;
export declare function parsePackageJsonDeps(content: string, sourceFile?: string): ParsedDependency[];
export declare function parseLockfile(filename: string, content: string, companion?: {
    packageJson?: string;
    pyprojectToml?: string;
}): ParsedDependency[];
