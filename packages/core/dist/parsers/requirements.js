import { normalizePyPiName } from "../pep440.js";
/**
 * Parses Python requirements.txt:
 * - Supports ==, ===, >=, <=, ~=, !=, extras (pkg[extra]), env markers (; ...), hashes (--hash=...), comments (#), line continuations (\).
 */
export function parseRequirementsTxt(content, sourceFile = "requirements.txt") {
    const rawLines = content.split(/\r?\n/);
    const deps = [];
    const seen = new Set();
    for (let i = 0; i < rawLines.length; i++) {
        let line = rawLines[i];
        const startLine = i + 1;
        // Handle backslash line continuations
        while (line.trimEnd().endsWith("\\") && i + 1 < rawLines.length) {
            line = line.trimEnd().slice(0, -1) + " " + rawLines[++i];
        }
        // Strip inline comments
        const hashIdx = line.indexOf("#");
        if (hashIdx >= 0)
            line = line.slice(0, hashIdx);
        line = line.trim();
        if (!line)
            continue;
        // Skip pip options (-r, -c, -e, --index-url, --extra-index-url, etc.) and VCS URLs
        if (line.startsWith("-") || line.startsWith("git+") || line.startsWith("http://") || line.startsWith("https://")) {
            continue;
        }
        // Strip environment markers (; python_version < "3.11") and --hash flags
        line = line.split(";")[0].split("--hash")[0].trim();
        if (!line)
            continue;
        // Match package name (with optional [extras]) and version specifier
        const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]+\])?\s*(?:(===|==|~=|>=|<=|!=|>|<)\s*([^,\s]+))?/.exec(line);
        if (!m)
            continue;
        const name = m[1];
        const version = m[3] ? m[3].trim() : "0.0.0";
        const norm = normalizePyPiName(name);
        const key = `${norm}@${version}`;
        if (seen.has(key))
            continue;
        seen.add(key);
        deps.push({
            ecosystem: "pypi",
            name,
            normalizedName: norm,
            version,
            direct: true,
            line: startLine,
            sourceFile,
        });
    }
    return deps;
}
