function findLine(lines, needle, startAt = 0) {
    for (let i = startAt; i < lines.length; i++) {
        if (lines[i].includes(needle))
            return i + 1;
    }
    return undefined;
}
/**
 * Parses npm package-lock.json (v1, v2, v3) with accurate direct vs transitive detection.
 */
export function parsePackageLock(content, sourceFile = "package-lock.json") {
    const data = JSON.parse(content);
    const lines = content.split(/\r?\n/);
    const deps = [];
    const seen = new Set();
    const pushDep = (name, version, direct, dev, keyHint) => {
        if (!name || !version)
            return;
        const norm = name.trim().toLowerCase();
        const dedupeKey = `${norm}@${version}@${direct ? 1 : 0}`;
        if (seen.has(dedupeKey))
            return;
        seen.add(dedupeKey);
        const line = keyHint ? findLine(lines, `"${keyHint}"`) : findLine(lines, `"${name}"`);
        deps.push({
            ecosystem: "npm",
            name,
            normalizedName: norm,
            version,
            direct,
            dev,
            line,
            sourceFile,
        });
    };
    // Lockfile v2 / v3: uses "packages" map
    if (data.packages && typeof data.packages === "object") {
        const packages = data.packages;
        const rootPkg = packages[""] || {};
        const directNames = new Set();
        for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
            const map = rootPkg[field];
            if (map && typeof map === "object") {
                for (const k of Object.keys(map))
                    directNames.add(k.toLowerCase());
            }
        }
        for (const [pkgPath, meta] of Object.entries(packages)) {
            if (!pkgPath || !meta || typeof meta !== "object")
                continue;
            if (meta.link === true)
                continue;
            const version = typeof meta.version === "string" ? meta.version : "";
            if (!version)
                continue;
            // Extract package name from path like "node_modules/@scope/pkg" or "node_modules/a/node_modules/b"
            const parts = pkgPath.split("node_modules/");
            const rawName = parts[parts.length - 1];
            if (!rawName)
                continue;
            const name = typeof meta.name === "string" ? meta.name : rawName;
            const isTopLevel = parts.length === 2 && parts[0] === "";
            const direct = isTopLevel && directNames.has(name.toLowerCase());
            pushDep(name, version, direct, Boolean(meta.dev), pkgPath);
        }
        return deps;
    }
    // Lockfile v1: nested "dependencies" tree
    const walkV1 = (obj, depth) => {
        for (const [name, meta] of Object.entries(obj)) {
            if (!meta || typeof meta !== "object")
                continue;
            const version = typeof meta.version === "string" ? meta.version : "";
            if (version) {
                pushDep(name, version, depth === 0, Boolean(meta.dev));
            }
            if (meta.dependencies && typeof meta.dependencies === "object") {
                walkV1(meta.dependencies, depth + 1);
            }
        }
    };
    if (data.dependencies && typeof data.dependencies === "object") {
        walkV1(data.dependencies, 0);
    }
    return deps;
}
