import { normalizePyPiName } from "../../core/dist/pep440.js";

const DEP_FIELDS = [
  ["dependencies", false],
  ["devDependencies", true],
  ["optionalDependencies", false],
  ["peerDependencies", false],
];

function lineOf(lines, needle, from = 0) {
  for (let i = from; i < lines.length; i++) {
    if (lines[i].includes(needle)) return i + 1;
  }
  return undefined;
}

function classifyNpmSpec(spec) {
  const s = spec.trim();
  if (!s) return { kind: "unpinned", detail: "empty version specifier" };
  const lower = s.toLowerCase();
  if (
    lower.startsWith("git+") ||
    lower.startsWith("git://") ||
    lower.startsWith("github:") ||
    lower.startsWith("gitlab:") ||
    lower.startsWith("bitbucket:") ||
    lower.startsWith("gist:") ||
    /^[\w.-]+\/[\w.-]+(#.*)?$/.test(s)
  ) {
    return { kind: "git", detail: s };
  }
  if (lower.startsWith("http://") || lower.startsWith("https://")) {
    return { kind: "url", detail: s };
  }
  if (lower.startsWith("file:") || lower.startsWith("link:") || lower.startsWith("portal:")) {
    return { kind: "local", detail: s };
  }
  if (lower.startsWith("workspace:")) return null;
  if (lower.startsWith("npm:")) {
    // alias: npm:other-package@spec — audit the aliased spec
    const inner = s.slice(4);
    const at = inner.startsWith("@") ? inner.indexOf("@", 1) : inner.indexOf("@");
    const innerSpec = at > 0 ? inner.slice(at + 1) : "";
    if (!innerSpec) return { kind: "unpinned", detail: s };
    return classifyNpmSpec(innerSpec);
  }
  if (s === "*" || lower === "latest" || lower === "x" || /^[x*]$/i.test(s) || s === ">=0.0.0" || s === ">0" || lower === "next") {
    return { kind: "unpinned", detail: s };
  }
  return null;
}

/**
 * Inspects package.json dependency specifiers for git, URL, local-path and unpinned sources.
 */
export function auditPackageJsonSpecs(content, sourceFile = "package.json") {
  let pkg;
  try {
    pkg = JSON.parse(content);
  } catch {
    return { findings: [], declared: [], parseError: true };
  }
  const lines = content.split(/\r?\n/);
  const findings = [];
  const declared = [];
  for (const [field, isDev] of DEP_FIELDS) {
    const map = pkg[field];
    if (!map || typeof map !== "object") continue;
    for (const [name, raw] of Object.entries(map)) {
      if (typeof raw !== "string") continue;
      const line = lineOf(lines, JSON.stringify(name));
      declared.push({ ecosystem: "npm", name, normalizedName: name.toLowerCase(), spec: raw, dev: isDev, sourceFile, line, direct: true });
      const c = classifyNpmSpec(raw);
      if (!c || c.kind === "local") {
        if (c && c.kind === "local") {
          findings.push(specFinding("IG-SPEC-LOCAL", "LOW", "npm", name, raw, line, sourceFile,
            "Dependency is installed from a local path; its contents are not verified by the registry"));
        }
        continue;
      }
      if (c.kind === "git") {
        findings.push(specFinding("IG-SPEC-GIT", "HIGH", "npm", name, raw, line, sourceFile,
          "Dependency is installed directly from a git source, bypassing registry provenance and integrity checks"));
      } else if (c.kind === "url") {
        findings.push(specFinding("IG-SPEC-URL", "HIGH", "npm", name, raw, line, sourceFile,
          "Dependency is installed from an arbitrary URL (tarball), bypassing registry provenance"));
      } else if (c.kind === "unpinned") {
        findings.push(specFinding("IG-SPEC-UNPINNED", "MEDIUM", "npm", name, raw, line, sourceFile,
          "Dependency is unpinned and will resolve to whatever version is published at install time"));
      }
    }
  }
  return { findings, declared, parseError: false, pkg };
}

function specFinding(ruleId, severity, ecosystem, pkg, spec, line, sourceFile, reason) {
  return { ruleId, severity, ecosystem, package: pkg, spec, reason, line, sourceFile, category: "dependency-source" };
}

const REQ_LINE = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]+\])?\s*(.*)$/;

/**
 * Inspects requirements.txt for unpinned requirements, direct URL / VCS installs, and editable installs.
 */
export function auditRequirementsSpecs(content, sourceFile = "requirements.txt") {
  const rawLines = content.split(/\r?\n/);
  const findings = [];
  const declared = [];
  for (let i = 0; i < rawLines.length; i++) {
    let line = rawLines[i];
    const startLine = i + 1;
    while (line.trimEnd().endsWith("\\") && i + 1 < rawLines.length) {
      line = line.trimEnd().slice(0, -1) + " " + rawLines[++i];
    }
    const hashIdx = line.indexOf(" #");
    if (hashIdx >= 0) line = line.slice(0, hashIdx);
    if (line.trim().startsWith("#")) continue;
    line = line.trim();
    if (!line) continue;
    if (/^(-e|--editable)\s+/.test(line)) line = line.replace(/^(-e|--editable)\s+/, "");
    else if (line.startsWith("-")) continue;

    // Direct references: name @ url, or bare VCS/URL
    const directRef = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]+\])?\s*@\s*(\S+)/.exec(line);
    const bareUrl = /^(git\+|hg\+|svn\+|bzr\+|https?:\/\/)/i.test(line);
    if (directRef || bareUrl) {
      const url = directRef ? directRef[2] : line;
      const name = directRef ? directRef[1] : (/(?:#|&)egg=([A-Za-z0-9._-]+)/.exec(line)?.[1] || url);
      const isGit = /^(git\+|hg\+|svn\+|bzr\+)/i.test(url) || /\.git(@|#|$)/i.test(url);
      findings.push(specFinding(isGit ? "IG-SPEC-GIT" : "IG-SPEC-URL", "HIGH", "pypi", name, url, startLine, sourceFile,
        isGit
          ? "Requirement is installed directly from a VCS source, bypassing PyPI provenance"
          : "Requirement is installed directly from a URL, bypassing PyPI provenance"));
      continue;
    }

    const noMarker = line.split(";")[0].split("--hash")[0].trim();
    const m = REQ_LINE.exec(noMarker);
    if (!m) continue;
    const name = m[1];
    const rest = (m[2] || "").trim();
    declared.push({ ecosystem: "pypi", name, normalizedName: normalizePyPiName(name), spec: rest, sourceFile, line: startLine, direct: true });
    const pinned = /^(===|==)\s*[^,*\s]+\s*$/.test(rest);
    if (!pinned) {
      findings.push(specFinding("IG-SPEC-UNPINNED", "MEDIUM", "pypi", name, rest || "(any version)", startLine, sourceFile,
        rest ? "Requirement is not pinned to an exact version (==)" : "Requirement has no version constraint and installs the latest release"));
    }
  }
  return { findings, declared };
}

/**
 * Minimal pyproject.toml reader for [project] dependencies, optional-dependencies,
 * dependency-groups, and [tool.poetry.dependencies] / group dependencies.
 * Returns requirements-style strings plus declared names for typosquat checks.
 */
export function parsePyprojectToml(content, sourceFile = "pyproject.toml") {
  const lines = content.split(/\r?\n/);
  const requirements = [];
  const findings = [];
  const declared = [];
  let section = "";
  let inArray = false;
  let arrayBuf = "";
  let arrayStart = 0;

  const addReq = (raw, line) => {
    const req = raw.trim();
    if (!req) return;
    requirements.push({ req, line });
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (!inArray) {
      const sec = /^\[([^\]]+)\]$/.exec(trimmed);
      if (sec) {
        section = sec[1].trim();
        continue;
      }
    }

    const isProjectDeps = section === "project" && /^dependencies\s*=/.test(trimmed);
    const isOptional = section === "project.optional-dependencies";
    const isGroups = section === "dependency-groups";
    const isPoetry = section === "tool.poetry.dependencies" || section === "tool.poetry.dev-dependencies" ||
      /^tool\.poetry\.group\.[^.]+\.dependencies$/.test(section);

    if (isPoetry && !inArray) {
      const kv = /^(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9._-]+))\s*=\s*(.+)$/.exec(trimmed);
      if (!kv) continue;
      const name = kv[1] || kv[2] || kv[3];
      if (name.toLowerCase() === "python") continue;
      const value = kv[4].trim();
      declared.push({ ecosystem: "pypi", name, normalizedName: normalizePyPiName(name), spec: value, sourceFile, line: i + 1, direct: true });
      if (/\bgit\s*=/.test(value)) {
        findings.push(specFinding("IG-SPEC-GIT", "HIGH", "pypi", name, value, i + 1, sourceFile,
          "Poetry dependency is installed directly from a git source, bypassing PyPI provenance"));
        continue;
      }
      if (/\burl\s*=/.test(value)) {
        findings.push(specFinding("IG-SPEC-URL", "HIGH", "pypi", name, value, i + 1, sourceFile,
          "Poetry dependency is installed directly from a URL, bypassing PyPI provenance"));
        continue;
      }
      if (/\bpath\s*=/.test(value)) continue;
      const vm = /^["']([^"']*)["']/.exec(value);
      const spec = vm ? vm[1].trim() : "";
      const pinned = /^(==)?\s*\d[^*]*$/.test(spec) && !/[*^~><|,]/.test(spec);
      if (!pinned) {
        findings.push(specFinding("IG-SPEC-UNPINNED", "MEDIUM", "pypi", name, spec || "*", i + 1, sourceFile,
          "Poetry dependency is not pinned to an exact version"));
      }
      continue;
    }

    if (!(isProjectDeps || ((isOptional || isGroups) && /=\s*\[/.test(trimmed) || ((isOptional || isGroups) && inArray))) && !inArray) continue;
    if (!inArray && !(isProjectDeps || isOptional || isGroups)) continue;

    if (!inArray) {
      const idx = trimmed.indexOf("[");
      if (idx < 0) continue;
      inArray = true;
      arrayStart = i;
      arrayBuf = "";
      const after = trimmed.slice(idx + 1);
      const close = findArrayClose(after);
      if (close >= 0) {
        collectStrings(after.slice(0, close), i + 1, addReq);
        inArray = false;
      } else {
        arrayBuf = after;
      }
      continue;
    }
    const close = findArrayClose(trimmed);
    if (close >= 0) {
      arrayBuf += "\n" + trimmed.slice(0, close);
      // attribute lines to their own line numbers
      const bufLines = arrayBuf.split("\n");
      bufLines.forEach((l, k) => collectStrings(l, arrayStart + 1 + k, addReq));
      inArray = false;
      arrayBuf = "";
    } else {
      arrayBuf += "\n" + trimmed;
    }
  }

  // Convert collected requirement strings through requirements audit
  for (const { req, line } of requirements) {
    const sub = auditRequirementsSpecs(req, sourceFile);
    for (const f of sub.findings) findings.push({ ...f, line });
    for (const d of sub.declared) declared.push({ ...d, line });
  }
  return { findings, declared, requirementCount: requirements.length };
}

function findArrayClose(s) {
  let quote = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "]") return i;
    else if (ch === "#") return -1;
  }
  return -1;
}

function collectStrings(s, line, add) {
  const re = /"([^"]*)"|'([^']*)'/g;
  let m;
  while ((m = re.exec(s))) add(m[1] ?? m[2] ?? "", line);
}
