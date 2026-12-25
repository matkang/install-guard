/**
 * Production-grade Semver 2.0 parser, comparator, and OSV range matcher for npm.
 */
export interface SemverParsed {
    major: number;
    minor: number;
    patch: number;
    prerelease: Array<number | string>;
}
export declare function parseSemver(raw: string): SemverParsed | null;
export declare function compareSemver(aStr: string, bStr: string): number;
/**
 * Checks whether an installed npm version falls inside an OSV range tuple:
 * [introduced, fixed, last_affected]
 */
export declare function matchesSemverOsvRange(version: string, range: [string, string, string]): boolean;
/** Extracts a concrete version from a range specifier like "^1.2.3", "~2.0.0", ">=1.0.0" */
export declare function coerceSemverVersion(spec: string): string | null;
