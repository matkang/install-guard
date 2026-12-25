import { normalizePyPiName } from "../pep440.js";
/**
 * Parses Python uv.lock (TOML [[package]] blocks).
 * Detects virtual/editable root workspace packages and marks their dependencies as direct.
 */
export function parseUvLock(content, sourceFile = "uv.lock") {
    const lines = content.split(/\r?\n/);
    const packages = [];
    let current = null;
    let inDepsArray = false;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || line.startsWith("#"))
            continue;
        if (line === "[[package]]") {
            if (current && current.name)
                packages.push(current);
            current = { name: "", norm: "", version: "", line: i + 1, isRoot: false, deps: [] };
            inDepsArray = false;
            continue;
        }
        if (line.startsWith("[")) {
            // Handle [[package.dependencies]] or [package.dev-dependencies]
            inDepsArray = line.includes("dependencies");
            continue;
        }
        if (!current)
            continue;
        if (/^dependencies\s*=\s*\[/.test(line)) {
            inDepsArray = !line.includes("]");
            for (const m of line.matchAll(/name\s*=\s*["']([^"']+)["']/g)) {
                current.deps.push(normalizePyPiName(m[1]));
            }
            continue;
        }
        if (inDepsArray) {
            for (const m of line.matchAll(/name\s*=\s*["']([^"']+)["']/g)) {
                current.deps.push(normalizePyPiName(m[1]));
            }
            if (line.includes("]"))
                inDepsArray = false;
            continue;
        }
        const nm = /^name\s*=\s*["']([^"']+)["']/.exec(line);
        if (nm) {
            current.name = nm[1];
            current.norm = normalizePyPiName(nm[1]);
            continue;
        }
        const vm = /^version\s*=\s*["']([^"']+)["']/.exec(line);
        if (vm) {
            current.version = vm[1];
            continue;
        }
        if (/^source\s*=\s*\{\s*(virtual|editable)\s*=/.test(line)) {
            current.isRoot = true;
        }
    }
    if (current && current.name)
        packages.push(current);
    const directNames = new Set();
    for (const p of packages) {
        if (p.isRoot) {
            for (const d of p.deps)
                directNames.add(d);
        }
    }
    // Fallback if no virtual/editable root exists in lockfile
    if (directNames.size === 0) {
        const referenced = new Set();
        for (const p of packages) {
            for (const d of p.deps)
                referenced.add(d);
        }
        for (const p of packages) {
            if (!referenced.has(p.norm))
                directNames.add(p.norm);
        }
    }
    return packages
        .filter((p) => !p.isRoot && Boolean(p.version))
        .map((p) => ({
        ecosystem: "pypi",
        name: p.name,
        normalizedName: p.norm,
        version: p.version,
        direct: directNames.has(p.norm),
        line: p.line,
        sourceFile,
    }));
}
