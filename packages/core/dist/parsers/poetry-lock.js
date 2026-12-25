import { normalizePyPiName } from "../pep440.js";
/**
 * Extracts direct dependency names from pyproject.toml ([tool.poetry.dependencies] / [project.dependencies]).
 */
function parsePyprojectDirectDeps(pyprojectContent) {
    const direct = new Set();
    const lines = pyprojectContent.split(/\r?\n/);
    let section = "";
    let inProjectDepsArray = false;
    for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith("#"))
            continue;
        if (line.startsWith("[") && line.endsWith("]")) {
            section = line.slice(1, -1).trim();
            inProjectDepsArray = false;
            continue;
        }
        if (section.startsWith("tool.poetry") && section.endsWith("dependencies")) {
            const m = /^([A-Za-z0-9._-]+)\s*=/.exec(line);
            if (m && m[1].toLowerCase() !== "python") {
                direct.add(normalizePyPiName(m[1]));
            }
        }
        else if (section === "project") {
            if (/^dependencies\s*=\s*\[/.test(line)) {
                inProjectDepsArray = !line.includes("]");
                for (const match of line.matchAll(/["']([A-Za-z0-9._-]+)/g)) {
                    direct.add(normalizePyPiName(match[1]));
                }
            }
            else if (inProjectDepsArray) {
                for (const match of line.matchAll(/["']([A-Za-z0-9._-]+)/g)) {
                    direct.add(normalizePyPiName(match[1]));
                }
                if (line.includes("]"))
                    inProjectDepsArray = false;
            }
        }
    }
    return direct;
}
/**
 * Parses Python poetry.lock (TOML [[package]] blocks).
 * Distinguishes direct vs transitive using sibling pyproject.toml when available,
 * or via dependency graph root inference when only poetry.lock is provided.
 */
export function parsePoetryLock(content, sourceFile = "poetry.lock", pyprojectContent) {
    const lines = content.split(/\r?\n/);
    const packages = [];
    let current = null;
    let inPkgDeps = false;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || line.startsWith("#"))
            continue;
        if (line === "[[package]]") {
            if (current && current.name && current.version)
                packages.push(current);
            current = { name: "", norm: "", version: "", line: i + 1, deps: [] };
            inPkgDeps = false;
            continue;
        }
        if (line.startsWith("[")) {
            inPkgDeps = line === "[package.dependencies]";
            continue;
        }
        if (!current)
            continue;
        if (inPkgDeps) {
            const dm = /^([A-Za-z0-9._-]+)\s*=/.exec(line);
            if (dm)
                current.deps.push(normalizePyPiName(dm[1]));
        }
        else {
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
        }
    }
    if (current && current.name && current.version)
        packages.push(current);
    let directSet = pyprojectContent ? parsePyprojectDirectDeps(pyprojectContent) : new Set();
    if (directSet.size === 0) {
        // Graph root inference: packages not depended on by any other package are top-level direct deps
        const referenced = new Set();
        for (const p of packages) {
            for (const d of p.deps)
                referenced.add(d);
        }
        for (const p of packages) {
            if (!referenced.has(p.norm))
                directSet.add(p.norm);
        }
    }
    return packages.map((p) => ({
        ecosystem: "pypi",
        name: p.name,
        normalizedName: p.norm,
        version: p.version,
        direct: directSet.has(p.norm),
        line: p.line,
        sourceFile,
    }));
}
