/**
 * Production-grade Semver 2.0 parser, comparator, and OSV range matcher for npm.
 */
const SEMVER_RE = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;
export function parseSemver(raw) {
    const cleaned = raw.trim();
    const m = SEMVER_RE.exec(cleaned);
    if (!m)
        return null;
    const major = Number(m[1]);
    const minor = m[2] !== undefined ? Number(m[2]) : 0;
    const patch = m[3] !== undefined ? Number(m[3]) : 0;
    const prerelease = m[4]
        ? m[4].split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part))
        : [];
    return { major, minor, patch, prerelease };
}
export function compareSemver(aStr, bStr) {
    const a = parseSemver(aStr);
    const b = parseSemver(bStr);
    if (!a || !b)
        return aStr.localeCompare(bStr);
    if (a.major !== b.major)
        return a.major - b.major;
    if (a.minor !== b.minor)
        return a.minor - b.minor;
    if (a.patch !== b.patch)
        return a.patch - b.patch;
    // No prerelease > has prerelease (1.0.0 > 1.0.0-alpha)
    if (a.prerelease.length === 0 && b.prerelease.length === 0)
        return 0;
    if (a.prerelease.length === 0)
        return 1;
    if (b.prerelease.length === 0)
        return -1;
    const len = Math.max(a.prerelease.length, b.prerelease.length);
    for (let i = 0; i < len; i++) {
        const ai = a.prerelease[i];
        const bi = b.prerelease[i];
        if (ai === undefined)
            return -1;
        if (bi === undefined)
            return 1;
        if (ai === bi)
            continue;
        if (typeof ai === "number" && typeof bi === "number")
            return ai - bi;
        if (typeof ai === "number")
            return -1; // numeric < alphanumeric per Semver 2.0
        if (typeof bi === "number")
            return 1;
        return ai < bi ? -1 : 1;
    }
    return 0;
}
/**
 * Checks whether an installed npm version falls inside an OSV range tuple:
 * [introduced, fixed, last_affected]
 */
export function matchesSemverOsvRange(version, range) {
    const [introduced, fixed, lastAffected] = range;
    const parsed = parseSemver(version);
    if (!parsed) {
        // Fallback for non-semver version strings: only match universal "0" range
        return introduced === "0" && !fixed && !lastAffected;
    }
    if (introduced && introduced !== "0") {
        if (compareSemver(version, introduced) < 0)
            return false;
    }
    if (fixed) {
        if (compareSemver(version, fixed) >= 0)
            return false;
    }
    if (lastAffected) {
        if (compareSemver(version, lastAffected) > 0)
            return false;
    }
    return true;
}
/** Extracts a concrete version from a range specifier like "^1.2.3", "~2.0.0", ">=1.0.0" */
export function coerceSemverVersion(spec) {
    const s = spec.trim();
    if (!s || s === "*" || s === "latest" || s.startsWith("workspace:") || s.startsWith("file:") || s.startsWith("git+") || s.startsWith("http")) {
        return null;
    }
    // Exact version
    if (parseSemver(s))
        return s.replace(/^v/, "");
    // Strip common prefix operators (^, ~, =, >=, <=, >, <)
    const stripped = s.replace(/^[\^~>=<\s]+/, "").split(/[\s|]/)[0];
    if (stripped && parseSemver(stripped))
        return stripped.replace(/^v/, "");
    return null;
}
