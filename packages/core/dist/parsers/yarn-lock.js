/**
 * Extracts package name from Yarn v1 or Yarn Berry header line:
 *   lodash@^4.17.20:
 *   "@babel/core@^7.20.0", "@babel/core@^7.24.0":
 *   "@babel/core@npm:^7.24.0":
 */
function extractYarnPkgName(headerLine) {
    const firstEntry = headerLine.split(",")[0].trim().replace(/^['"]|['":]+$/g, "");
    if (!firstEntry || firstEntry.startsWith("__metadata"))
        return null;
    // Handle scoped packages: @scope/pkg@range
    const searchFrom = firstEntry.startsWith("@") ? 1 : 0;
    const atIdx = firstEntry.indexOf("@", searchFrom);
    if (atIdx <= 0)
        return null;
    return firstEntry.slice(0, atIdx);
}
/**
 * Parses yarn.lock (both Yarn v1 Classic and Yarn v2+ Berry).
 * Optional packageJsonContent enables exact direct vs transitive classification.
 */
export function parseYarnLock(content, sourceFile = "yarn.lock", packageJsonContent) {
    const directNames = new Set();
    if (packageJsonContent) {
        try {
            const pkg = JSON.parse(packageJsonContent);
            for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
                const map = pkg[field];
                if (map && typeof map === "object") {
                    for (const k of Object.keys(map))
                        directNames.add(k.toLowerCase());
                }
            }
        }
        catch {
            // ignore invalid sibling package.json
        }
    }
    const lines = content.split(/\r?\n/);
    const deps = [];
    const seen = new Set();
    let currentName = null;
    let currentLine = 1;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.trim() || line.trim().startsWith("#"))
            continue;
        // Top-level package header (no leading indentation, ends with ":")
        if (!line.startsWith(" ") && !line.startsWith("\t") && line.trim().endsWith(":")) {
            currentName = extractYarnPkgName(line);
            currentLine = i + 1;
            continue;
        }
        if (currentName) {
            // Yarn v1:   version "4.17.21"
            // Yarn Berry:   version: 4.17.21  or  version: "4.17.21"
            const m = /^\s+version:?\s+['"]?([^'"\s]+)['"]?/.exec(line);
            if (m) {
                const version = m[1];
                const norm = currentName.toLowerCase();
                const key = `${norm}@${version}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    deps.push({
                        ecosystem: "npm",
                        name: currentName,
                        normalizedName: norm,
                        version,
                        direct: directNames.size > 0 ? directNames.has(norm) : true,
                        line: currentLine,
                        sourceFile,
                    });
                }
                currentName = null;
            }
        }
    }
    return deps;
}
