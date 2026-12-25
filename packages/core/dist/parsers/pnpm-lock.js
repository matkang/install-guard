/**
 * Extracts package name and concrete version from pnpm lockfile package keys:
 *   "/lodash@4.17.20"
 *   "/@babel/core@7.24.0(peer@1.0.0)"
 *   "lodash@4.17.20"
 *   "@scope/pkg@1.2.3_peer@2.0.0"
 */
function parsePnpmPkgKey(rawKey) {
    let k = rawKey.trim().replace(/:$/, "").replace(/^['"]|['"]$/g, "");
    if (k.startsWith("/"))
        k = k.slice(1);
    // Strip peer dependency suffix in parens or underscore
    const parenIdx = k.indexOf("(");
    if (parenIdx > 0)
        k = k.slice(0, parenIdx);
    const underIdx = k.indexOf("_");
    if (underIdx > 0)
        k = k.slice(0, underIdx);
    // Scoped package: @scope/name@version or @scope/name/version
    const atIdx = k.startsWith("@") ? k.indexOf("@", 1) : k.indexOf("@");
    if (atIdx > 0) {
        const name = k.slice(0, atIdx);
        const version = k.slice(atIdx + 1);
        if (name && version)
            return { name, version };
    }
    // pnpm v5 slash style: name/1.2.3 or @scope/name/1.2.3
    const slashParts = k.split("/");
    if (k.startsWith("@") && slashParts.length >= 3) {
        return { name: `${slashParts[0]}/${slashParts[1]}`, version: slashParts[2] };
    }
    if (!k.startsWith("@") && slashParts.length >= 2) {
        return { name: slashParts[0], version: slashParts[1] };
    }
    return null;
}
/**
 * Parses pnpm-lock.yaml (v5, v6, v9) without external YAML dependencies.
 */
export function parsePnpmLock(content, sourceFile = "pnpm-lock.yaml") {
    const lines = content.split(/\r?\n/);
    const directNames = new Set();
    const deps = [];
    const seen = new Set();
    let topSection = "";
    let inDirectBlock = false;
    let directBlockIndent = -1;
    // Pass 1: collect direct dependency names from dependencies/devDependencies/optionalDependencies/importers
    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        if (!raw.trim() || raw.trim().startsWith("#"))
            continue;
        const indent = raw.search(/\S/);
        const trimmed = raw.trim();
        if (indent === 0) {
            topSection = trimmed.replace(/:.*$/, "");
            inDirectBlock = ["dependencies", "devDependencies", "optionalDependencies"].includes(topSection);
            directBlockIndent = inDirectBlock ? 0 : -1;
            continue;
        }
        if (topSection === "importers") {
            if (/^(dependencies|devDependencies|optionalDependencies):$/.test(trimmed)) {
                inDirectBlock = true;
                directBlockIndent = indent;
                continue;
            }
            if (inDirectBlock && indent <= directBlockIndent) {
                inDirectBlock = false;
            }
        }
        if (inDirectBlock && indent === directBlockIndent + 2) {
            const keyMatch = /^['"]?(@?[a-zA-Z0-9._\/-]+)['"]?:/.exec(trimmed);
            if (keyMatch) {
                directNames.add(keyMatch[1].toLowerCase());
            }
        }
    }
    // Pass 2: collect concrete resolved packages from "packages:" (or "snapshots:" if packages absent)
    topSection = "";
    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        if (!raw.trim() || raw.trim().startsWith("#"))
            continue;
        const indent = raw.search(/\S/);
        const trimmed = raw.trim();
        if (indent === 0) {
            topSection = trimmed.replace(/:.*$/, "");
            continue;
        }
        if ((topSection === "packages" || topSection === "snapshots") && indent === 2 && trimmed.endsWith(":")) {
            const parsed = parsePnpmPkgKey(trimmed);
            if (!parsed)
                continue;
            const norm = parsed.name.toLowerCase();
            const key = `${norm}@${parsed.version}`;
            if (seen.has(key))
                continue;
            seen.add(key);
            deps.push({
                ecosystem: "npm",
                name: parsed.name,
                normalizedName: norm,
                version: parsed.version,
                direct: directNames.has(norm),
                line: i + 1,
                sourceFile,
            });
        }
    }
    return deps;
}
