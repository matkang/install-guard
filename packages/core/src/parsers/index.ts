import type { LockfileType, ParsedDependency } from "../types.js";
import { coerceSemverVersion } from "../semver.js";
import { parsePackageLock } from "./package-lock.js";
import { parsePnpmLock } from "./pnpm-lock.js";
import { parseYarnLock } from "./yarn-lock.js";
import { parseRequirementsTxt } from "./requirements.js";
import { parsePoetryLock } from "./poetry-lock.js";
import { parseUvLock } from "./uv-lock.js";

export {
  parsePackageLock,
  parsePnpmLock,
  parseYarnLock,
  parseRequirementsTxt,
  parsePoetryLock,
  parseUvLock,
};

export function detectLockfileType(filename: string): LockfileType | null {
  const base = filename.split(/[\\/]/).pop()?.toLowerCase() || "";
  if (base === "package-lock.json" || base === "npm-shrinkwrap.json") return "package-lock.json";
  if (base === "pnpm-lock.yaml") return "pnpm-lock.yaml";
  if (base === "yarn.lock") return "yarn.lock";
  if (base === "poetry.lock") return "poetry.lock";
  if (base === "uv.lock") return "uv.lock";
  if (base === "package.json") return "package.json";
  if (base === "requirements.txt" || /^requirements[-_a-z0-9]*\.txt$/.test(base)) return "requirements.txt";
  return null;
}

export function parsePackageJsonDeps(content: string, sourceFile = "package.json"): ParsedDependency[] {
  const pkg = JSON.parse(content) as Record<string, unknown>;
  const lines = content.split(/\r?\n/);
  const deps: ParsedDependency[] = [];
  const fields: Array<[string, boolean]> = [
    ["dependencies", false],
    ["devDependencies", true],
    ["optionalDependencies", false],
  ];

  for (const [field, isDev] of fields) {
    const map = pkg[field] as Record<string, unknown> | undefined;
    if (!map || typeof map !== "object") continue;
    for (const [name, rawSpec] of Object.entries(map)) {
      if (typeof rawSpec !== "string") continue;
      const version = coerceSemverVersion(rawSpec) || rawSpec;
      const lineIdx = lines.findIndex((l) => l.includes(`"${name}"`));
      deps.push({
        ecosystem: "npm",
        name,
        normalizedName: name.toLowerCase(),
        version,
        direct: true,
        dev: isDev,
        line: lineIdx >= 0 ? lineIdx + 1 : undefined,
        sourceFile,
      });
    }
  }
  return deps;
}

export function parseLockfile(
  filename: string,
  content: string,
  companion?: { packageJson?: string; pyprojectToml?: string }
): ParsedDependency[] {
  const kind = detectLockfileType(filename);
  if (!kind) {
    throw new Error(`Unsupported lockfile type: ${filename}`);
  }
  switch (kind) {
    case "package-lock.json":
      return parsePackageLock(content, filename);
    case "pnpm-lock.yaml":
      return parsePnpmLock(content, filename);
    case "yarn.lock":
      return parseYarnLock(content, filename, companion?.packageJson);
    case "requirements.txt":
      return parseRequirementsTxt(content, filename);
    case "poetry.lock":
      return parsePoetryLock(content, filename, companion?.pyprojectToml);
    case "uv.lock":
      return parseUvLock(content, filename);
    case "package.json":
      return parsePackageJsonDeps(content, filename);
  }
}
