import {
  auditPackageJsonScripts,
  checkSinglePackage,
  detectLockfileType,
  normalizePackageName,
  parseLockfile,
  scanDependencies,
  type AdvisoryIndex,
  type CompactAdvisory,
  type Ecosystem,
  type FeedItem,
  type IndexProvider,
} from "../../core/dist/index.js";
import openapiSpec from "../../../openapi_zyla.json";

export interface RestDeps {
  loadShard(key: string): Promise<AdvisoryIndex>;
  loadMeta(): Promise<Record<string, unknown>>;
  loadFeed(): Promise<{ generatedAt: string; npm: FeedItem[]; pypi: FeedItem[]; all: FeedItem[] }>;
  shardKeyFor(ecosystem: Ecosystem, normalizedName: string): string;
  json(data: unknown, status?: number, extraHeaders?: Record<string, string>): Response;
}

const MAX_SCAN_CHARS = 5_000_000;
const MAX_BODY_BYTES = 12_000_000;

function errorResponse(deps: RestDeps, status: number, code: string, message: string, extra: Record<string, string> = {}): Response {
  return deps.json({ error: { code, message } }, status, extra);
}

function methodNotAllowed(deps: RestDeps, allow: string): Response {
  return errorResponse(deps, 405, "method_not_allowed", `Method not allowed. Use ${allow}.`, { Allow: `${allow}, OPTIONS` });
}

async function readJsonBody(request: Request): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; status: number; code: string; message: string }> {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY_BYTES) {
    return { ok: false, status: 413, code: "payload_too_large", message: `Request body exceeds ${MAX_BODY_BYTES} bytes.` };
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    return { ok: false, status: 400, code: "invalid_json", message: "Request body could not be read." };
  }
  if (text.length > MAX_BODY_BYTES) {
    return { ok: false, status: 413, code: "payload_too_large", message: `Request body exceeds ${MAX_BODY_BYTES} bytes.` };
  }
  if (!text.trim()) {
    return { ok: false, status: 400, code: "invalid_json", message: "Request body must be a JSON object." };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, status: 400, code: "invalid_json", message: "Request body is not valid JSON." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, status: 400, code: "invalid_json", message: "Request body must be a JSON object." };
  }
  return { ok: true, value: parsed as Record<string, unknown> };
}

function normalizeEcosystem(raw: unknown): Ecosystem | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase();
  if (v === "npm") return "npm";
  if (v === "pypi" || v === "python") return "pypi";
  return null;
}

const PACKAGE_NAME_RE = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/i;

function validatePackageName(raw: unknown): { ok: true; name: string } | { ok: false; message: string } {
  if (typeof raw !== "string" || !raw.trim()) return { ok: false, message: "Parameter 'package' is required and must be a non-empty string." };
  const name = raw.trim();
  if (name.length > 214 || !PACKAGE_NAME_RE.test(name)) {
    return { ok: false, message: "Parameter 'package' is not a valid npm or PyPI package name." };
  }
  return { ok: true, name };
}

function validateVersion(raw: unknown): { ok: true; version?: string } | { ok: false; message: string } {
  if (raw === undefined || raw === null || raw === "") return { ok: true };
  if (typeof raw !== "string" && typeof raw !== "number") return { ok: false, message: "Parameter 'version' must be a string." };
  const version = String(raw).trim().replace(/^v(?=\d)/i, "");
  if (!version) return { ok: true };
  if (version.length > 100 || /\s/.test(version)) return { ok: false, message: "Parameter 'version' must be a single exact version such as 4.17.20." };
  return { ok: true, version };
}

async function runCheck(deps: RestDeps, input: { ecosystem: unknown; package: unknown; version: unknown }): Promise<Response> {
  const ecosystem = normalizeEcosystem(input.ecosystem);
  if (!ecosystem) {
    return errorResponse(deps, 400, "invalid_request", "Parameter 'ecosystem' is required and must be 'npm' or 'pypi'.");
  }
  const pkg = validatePackageName(input.package);
  if (!pkg.ok) return errorResponse(deps, 400, "invalid_request", pkg.message);
  const ver = validateVersion(input.version);
  if (!ver.ok) return errorResponse(deps, 400, "invalid_request", ver.message);

  const norm = normalizePackageName(ecosystem, pkg.name);
  const shard = await deps.loadShard(deps.shardKeyFor(ecosystem, norm));
  const provider: IndexProvider = { getAdvisories: (_e, n) => shard[n] };
  const findings = checkSinglePackage(provider, ecosystem, pkg.name, ver.version);
  const meta = await deps.loadMeta();
  const malwareCount = findings.filter((f) => f.type === "MALWARE").length;
  return deps.json(
    {
      ecosystem,
      package: pkg.name,
      version: ver.version || null,
      safe: findings.length === 0,
      verdict: malwareCount > 0 ? "malicious" : findings.length > 0 ? "vulnerable" : "safe",
      advisoryCount: findings.length,
      malwareCount,
      findings,
      indexBuiltAt: meta.builtAt || null,
    },
    200,
    { "Cache-Control": "public, max-age=300" }
  );
}

function textOrJson(value: unknown): string | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") return value;
  if (typeof value === "object") return JSON.stringify(value, null, 2);
  return null;
}

async function runScan(deps: RestDeps, request: Request): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body.ok) return errorResponse(deps, body.status, body.code, body.message);
  const b = body.value;

  const filename = typeof b.filename === "string" ? b.filename.trim() : "";
  if (!filename) return errorResponse(deps, 400, "invalid_request", "Field 'filename' is required, e.g. 'package-lock.json'.");
  const lockfileType = detectLockfileType(filename);
  if (!lockfileType) {
    return errorResponse(
      deps,
      400,
      "unsupported_lockfile",
      `Unsupported lockfile '${filename.slice(0, 120)}'. Supported: package-lock.json, pnpm-lock.yaml, yarn.lock, requirements.txt, poetry.lock, uv.lock, package.json.`
    );
  }

  const content = textOrJson(b.content);
  if (content === null) return errorResponse(deps, 400, "invalid_request", "Field 'content' must be the lockfile text (string).");
  if (content === undefined || !content.trim()) return errorResponse(deps, 400, "invalid_request", "Field 'content' is required and must contain the lockfile text.");
  if (content.length > MAX_SCAN_CHARS) {
    return errorResponse(deps, 413, "payload_too_large", `Field 'content' exceeds ${MAX_SCAN_CHARS} characters.`);
  }

  const pkgJsonRaw = textOrJson(b.packageJson ?? b.package_json ?? b.packageJsonContent ?? b.package_json_content);
  if (pkgJsonRaw === null) return errorResponse(deps, 400, "invalid_request", "Field 'packageJson' must be text or a JSON object.");
  const pyprojectRaw = textOrJson(b.pyprojectToml ?? b.pyproject_toml ?? b.pyprojectTomlContent ?? b.pyproject_toml_content);
  if (pyprojectRaw === null || (pyprojectRaw !== undefined && typeof (b.pyprojectToml ?? b.pyproject_toml ?? b.pyprojectTomlContent ?? b.pyproject_toml_content) === "object")) {
    return errorResponse(deps, 400, "invalid_request", "Field 'pyprojectToml' must be text.");
  }
  const pkgJson = pkgJsonRaw && pkgJsonRaw.trim() ? pkgJsonRaw : undefined;
  const pyproject = pyprojectRaw && pyprojectRaw.trim() ? pyprojectRaw : undefined;

  if (lockfileType === "package-lock.json" || lockfileType === "package.json") {
    try {
      const parsed = JSON.parse(content);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    } catch {
      return errorResponse(deps, 422, "unparsable_lockfile", `Field 'content' is not valid JSON for ${lockfileType}.`);
    }
  }
  if (pkgJson && (lockfileType === "yarn.lock" || lockfileType === "package-lock.json")) {
    try {
      JSON.parse(pkgJson);
    } catch {
      return errorResponse(deps, 422, "unparsable_package_json", "Field 'packageJson' is not valid JSON.");
    }
  }

  let dependencies;
  try {
    dependencies = parseLockfile(filename, content, { packageJson: pkgJson, pyprojectToml: pyproject });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return errorResponse(deps, 422, "unparsable_lockfile", `Could not parse ${lockfileType}: ${msg}`);
  }

  const scriptFindings =
    lockfileType === "package.json"
      ? auditPackageJsonScripts(content, filename)
      : pkgJson
      ? auditPackageJsonScripts(pkgJson, "package.json")
      : [];

  const neededShards = new Set<string>();
  for (const d of dependencies) neededShards.add(deps.shardKeyFor(d.ecosystem, d.normalizedName));
  const loaded = new Map<string, AdvisoryIndex>();
  await Promise.all(
    Array.from(neededShards).map(async (key) => {
      loaded.set(key, await deps.loadShard(key));
    })
  );
  const provider: IndexProvider = {
    getAdvisories(eco, norm): CompactAdvisory[] | undefined {
      const s = loaded.get(deps.shardKeyFor(eco, norm));
      return s ? s[norm] : undefined;
    },
  };

  const meta = await deps.loadMeta();
  // Commercial API subscribers receive the complete result: every direct and transitive finding.
  const result = scanDependencies(provider, dependencies, scriptFindings, {
    tier: "pro",
    indexBuiltAt: typeof meta.builtAt === "string" ? meta.builtAt : undefined,
  });

  const malware = result.summary.malwareCount;
  return deps.json({
    filename,
    lockfileType,
    safe: result.findings.length === 0 && scriptFindings.length === 0,
    verdict: malware > 0 ? "malicious" : result.findings.length > 0 ? "vulnerable" : scriptFindings.length > 0 ? "review" : "safe",
    summary: result.summary,
    findings: result.findings,
    scriptFindings: result.scriptFindings,
    indexBuiltAt: result.indexBuiltAt || null,
  });
}

async function runFeed(deps: RestDeps, url: URL): Promise<Response> {
  const ecoRaw = url.searchParams.get("ecosystem");
  const eco = (ecoRaw === null || ecoRaw.trim() === "" ? "all" : ecoRaw.trim().toLowerCase());
  if (eco !== "all" && eco !== "npm" && eco !== "pypi") {
    return errorResponse(deps, 400, "invalid_request", "Query parameter 'ecosystem' must be 'npm', 'pypi', or 'all'.");
  }
  const limitRaw = url.searchParams.get("limit");
  let limit = 20;
  if (limitRaw !== null && limitRaw.trim() !== "") {
    if (!/^\d+$/.test(limitRaw.trim())) {
      return errorResponse(deps, 400, "invalid_request", "Query parameter 'limit' must be an integer between 1 and 50.");
    }
    const n = Number(limitRaw.trim());
    if (n < 1) return errorResponse(deps, 400, "invalid_request", "Query parameter 'limit' must be an integer between 1 and 50.");
    limit = Math.min(50, n);
  }
  const feed = await deps.loadFeed();
  const list = eco === "npm" ? feed.npm : eco === "pypi" ? feed.pypi : feed.all;
  const items = list.slice(0, limit);
  return deps.json(
    { generatedAt: feed.generatedAt, ecosystem: eco, count: items.length, items },
    200,
    { "Cache-Control": "public, max-age=600" }
  );
}

/** Returns a Response for commercial REST routes, or null when the path is not a REST route. */
export async function handleRestRequest(request: Request, url: URL, deps: RestDeps): Promise<Response | null> {
  const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;

  if (pathname === "/v1/check") {
    if (request.method === "GET" || request.method === "HEAD") {
      const res = await runCheck(deps, {
        ecosystem: url.searchParams.get("ecosystem"),
        package: url.searchParams.get("package") ?? url.searchParams.get("name"),
        version: url.searchParams.get("version"),
      });
      return request.method === "HEAD" ? new Response(null, { status: res.status, headers: res.headers }) : res;
    }
    if (request.method === "POST") {
      const body = await readJsonBody(request);
      if (!body.ok) return errorResponse(deps, body.status, body.code, body.message);
      return runCheck(deps, {
        ecosystem: body.value.ecosystem,
        package: body.value.package ?? body.value.name,
        version: body.value.version,
      });
    }
    return methodNotAllowed(deps, "GET, POST");
  }

  if (pathname === "/v1/scan") {
    if (request.method !== "POST") return methodNotAllowed(deps, "POST");
    return runScan(deps, request);
  }

  if (pathname === "/v1/feed") {
    if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed(deps, "GET");
    const res = await runFeed(deps, url);
    return request.method === "HEAD" ? new Response(null, { status: res.status, headers: res.headers }) : res;
  }

  if (pathname === "/openapi.json") {
    if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed(deps, "GET");
    const res = deps.json(openapiSpec, 200, { "Cache-Control": "public, max-age=3600" });
    return request.method === "HEAD" ? new Response(null, { status: res.status, headers: res.headers }) : res;
  }

  return null;
}
