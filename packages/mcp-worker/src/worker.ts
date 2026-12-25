import {
  auditPackageJsonScripts,
  checkSinglePackage,
  detectLockfileType,
  normalizePackageName,
  parseLockfile,
  scanDependencies,
  verifyGumroadLicense,
  INSTALL_GUARD_GUMROAD_PRODUCT_ID,
  INSTALL_GUARD_GUMROAD_PRODUCT_PERMALINK,
  INSTALL_GUARD_CHECKOUT_URL,
  type AdvisoryIndex,
  type CompactAdvisory,
  type Ecosystem,
  type FeedItem,
  type IndexProvider,
  type LicenseVerificationResult,
} from "../../core/dist/index.js";
import { handleRestRequest } from "./rest.js";

interface KVNamespace {
  get(key: string, type?: "text"): Promise<string | null>;
  get(key: string, type: "arrayBuffer"): Promise<ArrayBuffer | null>;
  get<T = unknown>(key: string, type: "json"): Promise<T | null>;
}

interface Env {
  INSTALL_GUARD_KV: KVNamespace;
  GUMROAD_PRODUCT_ID?: string;
  GUMROAD_PRODUCT_PERMALINK?: string;
}

const SERVICE_NAME = "install-guard-mcp";
const SERVICE_VERSION = "1.1.0";

// Isolate-level caches so repeat lookups are sub-millisecond
const shardCache = new Map<string, AdvisoryIndex>();
const licenseCache = new Map<string, { expiresAt: number; value: LicenseVerificationResult }>();
let metaCache: Record<string, unknown> | null = null;
let feedCache: { generatedAt: string; npm: FeedItem[]; pypi: FeedItem[]; all: FeedItem[] } | null = null;

function shardKeyFor(ecosystem: Ecosystem, normalizedName: string): string {
  if (ecosystem === "pypi") return "pypi:all.gz";
  const ch = (normalizedName || "")[0] || "_";
  if (ch === "@") return "npm:@.gz";
  if (ch >= "a" && ch <= "z") return `npm:${ch}.gz`;
  return "npm:_.gz";
}

async function gunzipJson<T>(buf: ArrayBuffer): Promise<T> {
  const ds = new DecompressionStream("gzip");
  const stream = new Blob([buf]).stream().pipeThrough(ds);
  const text = await new Response(stream).text();
  return JSON.parse(text) as T;
}

async function loadShard(env: Env, key: string): Promise<AdvisoryIndex> {
  const cached = shardCache.get(key);
  if (cached) return cached;
  const raw = await env.INSTALL_GUARD_KV.get(key, "arrayBuffer");
  if (!raw) return {};
  const parsed = await gunzipJson<AdvisoryIndex>(raw);
  // Keep isolate memory bounded (evict oldest if > 10 shards cached)
  if (shardCache.size >= 10) {
    const oldest = shardCache.keys().next().value;
    if (oldest) shardCache.delete(oldest);
  }
  shardCache.set(key, parsed);
  return parsed;
}

async function loadMeta(env: Env): Promise<Record<string, unknown>> {
  if (metaCache) return metaCache;
  const meta = await env.INSTALL_GUARD_KV.get<Record<string, unknown>>("meta", "json");
  metaCache = meta || { status: "index-not-loaded" };
  return metaCache;
}

async function loadFeed(env: Env): Promise<{ generatedAt: string; npm: FeedItem[]; pypi: FeedItem[]; all: FeedItem[] }> {
  if (feedCache) return feedCache;
  const feed = await env.INSTALL_GUARD_KV.get<{ generatedAt: string; npm: FeedItem[]; pypi: FeedItem[]; all: FeedItem[] }>(
    "feed:latest",
    "json"
  );
  feedCache = feed || { generatedAt: new Date().toISOString(), npm: [], pypi: [], all: [] };
  return feedCache;
}

async function checkLicense(env: Env, licenseKey?: string): Promise<LicenseVerificationResult> {
  if (!licenseKey || !licenseKey.trim()) {
    return { valid: false, tier: "free", checkedAt: new Date().toISOString() };
  }
  return verifyGumroadLicense({
    licenseKey,
    productId: env.GUMROAD_PRODUCT_ID || INSTALL_GUARD_GUMROAD_PRODUCT_ID,
    productPermalink: env.GUMROAD_PRODUCT_PERMALINK || INSTALL_GUARD_GUMROAD_PRODUCT_PERMALINK,
    cache: {
      get(k) {
        const hit = licenseCache.get(k);
        if (!hit || Date.now() > hit.expiresAt) return null;
        return hit.value;
      },
      set(k, v, ttlSeconds) {
        licenseCache.set(k, { expiresAt: Date.now() + ttlSeconds * 1000, value: v });
      },
    },
  });
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id, Accept",
};

function jsonResponse(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

const MCP_TOOLS = [
  {
    name: "scan_lockfile",
    description:
      "Scans an npm or PyPI lockfile (package-lock.json, pnpm-lock.yaml, yarn.lock, requirements.txt, poetry.lock, uv.lock, or package.json) against the live OSV MAL-* malware & Critical/High CVE index. Free tier returns summary + top 3 direct findings; Pro license unlocks full transitive lockfile findings, fix versions, and install-script audit.",
    inputSchema: {
      type: "object",
      properties: {
        filename: {
          type: "string",
          description: "Lockfile filename, e.g. package-lock.json, pnpm-lock.yaml, yarn.lock, requirements.txt, poetry.lock, uv.lock, or package.json",
        },
        content: {
          type: "string",
          description: "Raw text content of the lockfile or package.json",
        },
        package_json_content: {
          type: "string",
          description: "Optional package.json content for install-script audit and exact direct-dep classification with yarn.lock",
        },
        pyproject_toml_content: {
          type: "string",
          description: "Optional pyproject.toml content for exact direct-dep classification with poetry.lock",
        },
        license_key: {
          type: "string",
          description: "Optional Install Guard Pro Gumroad license key",
        },
      },
      required: ["filename", "content"],
    },
  },
  {
    name: "check_package",
    description:
      "Checks a single npm or PyPI package (with optional exact version) against the live OSV MAL-* malware & Critical/High CVE index.",
    inputSchema: {
      type: "object",
      properties: {
        ecosystem: {
          type: "string",
          enum: ["npm", "pypi"],
          description: "Package ecosystem: npm or pypi",
        },
        package: {
          type: "string",
          description: "Package name, e.g. lodash or requests",
        },
        version: {
          type: "string",
          description: "Optional installed version to check against affected ranges",
        },
      },
      required: ["ecosystem", "package"],
    },
  },
  {
    name: "daily_malware_feed",
    description:
      "Returns the latest confirmed malicious packages (OSV MAL-*) for npm and PyPI. Free tier returns latest 5; Pro license returns up to 50 with full metadata.",
    inputSchema: {
      type: "object",
      properties: {
        ecosystem: {
          type: "string",
          enum: ["npm", "pypi", "all"],
          description: "Filter by ecosystem (default: all)",
        },
        limit: {
          type: "number",
          description: "Max items to return (Free max: 5, Pro max: 50)",
        },
        license_key: {
          type: "string",
          description: "Optional Install Guard Pro Gumroad license key",
        },
      },
    },
  },
];

async function handleToolCall(env: Env, name: string, args: Record<string, unknown>) {
  if (name === "check_package") {
    const ecoRaw = String(args.ecosystem || "").toLowerCase();
    const pkg = String(args.package || "").trim();
    const version = args.version ? String(args.version).trim() : undefined;
    if ((ecoRaw !== "npm" && ecoRaw !== "pypi") || !pkg) {
      throw new Error("Invalid arguments: 'ecosystem' (npm|pypi) and 'package' are required.");
    }
    const ecosystem = ecoRaw as Ecosystem;
    const norm = normalizePackageName(ecosystem, pkg);
    const shard = await loadShard(env, shardKeyFor(ecosystem, norm));
    const provider: IndexProvider = {
      getAdvisories: (_e, n) => shard[n],
    };
    const findings = checkSinglePackage(provider, ecosystem, pkg, version);
    const meta = await loadMeta(env);
    return {
      ecosystem,
      package: pkg,
      version: version || null,
      safe: findings.length === 0,
      advisoryCount: findings.length,
      findings,
      indexBuiltAt: meta.builtAt || null,
    };
  }

  if (name === "daily_malware_feed") {
    const eco = String(args.ecosystem || "all").toLowerCase();
    const suppliedKey = typeof args.license_key === "string" ? args.license_key.trim() : "";
    const lic = await checkLicense(env, suppliedKey || undefined);
    const maxLimit = lic.valid ? 50 : 5;
    const reqLimit = Number(args.limit) || maxLimit;
    const limit = Math.min(maxLimit, Math.max(1, reqLimit));
    const feed = await loadFeed(env);
    const list = eco === "npm" ? feed.npm : eco === "pypi" ? feed.pypi : feed.all;
    const items = list.slice(0, limit).map((item) =>
      lic.valid
        ? item
        : { id: item.id, ecosystem: item.ecosystem, package: item.package, published: item.published, url: item.url }
    );
    return {
      tier: lic.tier,
      ecosystem: eco,
      generatedAt: feed.generatedAt,
      count: items.length,
      maxAllowedForTier: maxLimit,
      items,
      ...(suppliedKey && !lic.valid
        ? { license: { valid: false, tier: "free", reason: lic.reason || "Invalid license key" } }
        : {}),
      ...(lic.valid ? {} : { upgradeNote: "Upgrade to Install Guard Pro for up to 50 daily MAL-* entries with full summaries and metadata.", upgradeUrl: INSTALL_GUARD_CHECKOUT_URL }),
    };
  }

  if (name === "scan_lockfile") {
    const filename = String(args.filename || "").trim();
    const content = String(args.content || "");
    if (!filename || !content) {
      throw new Error("Invalid arguments: 'filename' and 'content' are required.");
    }
    if (!detectLockfileType(filename)) {
      throw new Error(`Unsupported lockfile '${filename}'. Supported: package-lock.json, pnpm-lock.yaml, yarn.lock, requirements.txt, poetry.lock, uv.lock, package.json`);
    }
    const suppliedKey = typeof args.license_key === "string" ? args.license_key.trim() : "";
    const lic = await checkLicense(env, suppliedKey || undefined);
    const pkgJson = typeof args.package_json_content === "string" ? args.package_json_content : undefined;
    const pyproject = typeof args.pyproject_toml_content === "string" ? args.pyproject_toml_content : undefined;

    const deps = parseLockfile(filename, content, { packageJson: pkgJson, pyprojectToml: pyproject });
    const scriptFindings =
      filename.toLowerCase().endsWith("package.json")
        ? auditPackageJsonScripts(content, filename)
        : pkgJson
        ? auditPackageJsonScripts(pkgJson, "package.json")
        : [];

    // Preload only the exact shards needed for dependencies in this lockfile
    const neededShards = new Set<string>();
    for (const d of deps) {
      neededShards.add(shardKeyFor(d.ecosystem, d.normalizedName));
    }
    const loaded = new Map<string, AdvisoryIndex>();
    await Promise.all(
      Array.from(neededShards).map(async (key) => {
        loaded.set(key, await loadShard(env, key));
      })
    );

    const provider: IndexProvider = {
      getAdvisories(eco, norm): CompactAdvisory[] | undefined {
        const s = loaded.get(shardKeyFor(eco, norm));
        return s ? s[norm] : undefined;
      },
    };

    const meta = await loadMeta(env);
    const result = scanDependencies(provider, deps, lic.valid ? scriptFindings : [], {
      tier: lic.tier,
      indexBuiltAt: typeof meta.builtAt === "string" ? meta.builtAt : undefined,
      maxFreeFindings: lic.valid ? undefined : 3,
    });

    if (!lic.valid) {
      return {
        ...result,
        gatedScriptRisks: scriptFindings.length,
        upgradeNote:
          "Free tier returns summary + top 3 direct findings. Pass a Pro license_key to unlock full transitive lockfile findings, fix versions, and install-script audit.",
        upgradeUrl: INSTALL_GUARD_CHECKOUT_URL,
        ...(suppliedKey
          ? { license: { valid: false, tier: "free", reason: lic.reason || "Invalid license key" } }
          : {}),
      };
    }
    return result;
  }

  throw new Error(`Unknown tool: ${name}`);
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

async function handleMcpRequest(request: Request, env: Env): Promise<Response> {
  let body: JsonRpcRequest;
  try {
    body = (await request.json()) as JsonRpcRequest;
  } catch {
    return jsonResponse(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: invalid JSON" } },
      400
    );
  }

  const id = body.id ?? null;
  const method = body.method || "";

  // Notifications have no id and expect 202 Accepted
  if (method.startsWith("notifications/")) {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  if (method === "initialize") {
    const clientProto = typeof body.params?.protocolVersion === "string" ? body.params.protocolVersion : "2025-03-26";
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: clientProto,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVICE_NAME, version: SERVICE_VERSION },
      },
    });
  }

  if (method === "ping") {
    return jsonResponse({ jsonrpc: "2.0", id, result: {} });
  }

  if (method === "tools/list") {
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    });
  }

  if (method === "tools/call") {
    const params = body.params || {};
    const toolName = String(params.name || "");
    const toolArgs = (params.arguments && typeof params.arguments === "object"
      ? params.arguments
      : {}) as Record<string, unknown>;
    try {
      const output = await handleToolCall(env, toolName, toolArgs);
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
          structuredContent: output,
          isError: false,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: msg }],
          isError: true,
        },
      });
    }
  }

  return jsonResponse({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  });
}

const MCP_REGISTRY_AUTH_RECORD = "v=MCPv1; k=ed25519; p=8d/RRhzCNnBCcQCTHkc9OGlrx4t2WPIIEPxlRbUJRYM=\n";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === "/.well-known/mcp-registry-auth") {
      // Public key proof record for Official MCP Registry HTTP authentication (public key only).
      return new Response(MCP_REGISTRY_AUTH_RECORD, {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          ...CORS_HEADERS,
        },
      });
    }

    if (pathname === "/health") {
      const meta = await loadMeta(env);
      return jsonResponse({
        ok: true,
        service: SERVICE_NAME,
        version: SERVICE_VERSION,
        index: meta.totals || null,
        builtAt: meta.builtAt || null,
      });
    }

    const restResponse = await handleRestRequest(request, url, {
      loadShard: (key) => loadShard(env, key),
      loadMeta: () => loadMeta(env),
      loadFeed: () => loadFeed(env),
      shardKeyFor,
      json: jsonResponse,
    });
    if (restResponse) return restResponse;

    if (pathname === "/mcp") {
      if (request.method === "POST") {
        return handleMcpRequest(request, env);
      }
      return jsonResponse(
        {
          service: SERVICE_NAME,
          transport: "streamable-http",
          message: "Send JSON-RPC 2.0 POST requests to /mcp (methods: initialize, tools/list, tools/call).",
        },
        405,
        { Allow: "POST, OPTIONS" }
      );
    }

    if (pathname === "/" || pathname === "") {
      const meta = await loadMeta(env);
      return jsonResponse({
        name: "Install Guard — Supply-Chain Security MCP Server",
        version: SERVICE_VERSION,
        endpoints: {
          mcp: "/mcp",
          health: "/health",
          feed: "/v1/feed",
          check: "/v1/check",
          scan: "/v1/scan",
          openapi: "/openapi.json",
        },
        tools: MCP_TOOLS.map((t) => t.name),
        proCheckoutUrl: INSTALL_GUARD_CHECKOUT_URL,
        index: meta.totals || null,
        builtAt: meta.builtAt || null,
      });
    }

    return jsonResponse({ error: "Not found" }, 404);
  },
};
