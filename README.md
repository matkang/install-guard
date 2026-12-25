# Install Guard — Developer Supply-Chain Security Suite

**Install Guard** stops malicious npm and PyPI packages (OSV `MAL-*`) and high/critical CVEs before they run — via CLI, CI SARIF 2.1.0, a VS Code extension, and a hosted remote MCP server.

Backed by **241,964 indexed packages** from official OSV advisories (**238,357** active `MAL-*` malware advisories + **10,149** High/Critical CVEs), refreshed daily.

- **Install Guard Pro ($12, lifetime license):** [https://vortex4844.gumroad.com/l/qpdija](https://vortex4844.gumroad.com/l/qpdija)
- **Hosted Remote MCP:** [https://install-guard-mcp.minjae-nova.workers.dev/mcp](https://install-guard-mcp.minjae-nova.workers.dev/mcp)

## Coverage
- **Live OSV Index**: npm + PyPI, rebuilt from the official OSV GCS exports.
- **All 6 Major Lockfiles**: `package-lock.json` (v1/v2/v3), `pnpm-lock.yaml`, `yarn.lock` (v1 & Berry), `requirements.txt`, `poetry.lock`, `uv.lock`, plus `package.json` install-script risk audit (`curl|sh`, `wget`, base64, `eval`, PowerShell, external URLs).
- **Outputs**: colored terminal table, structured JSON, and GitHub Code Scanning **SARIF 2.1.0**.

## CLI Quickstart
```bash
npx install-guard scan .
npx install-guard scan . --format sarif --fail-on malware --license <PRO_KEY>
npx install-guard check npm lodash 4.17.20
npx install-guard feed --ecosystem all --limit 20
npx install-guard license verify <PRO_KEY>
```

Free tier scans **direct** dependencies. A Pro license unlocks full **transitive** lockfile findings, fix versions, and full CI SARIF.

## MCP Client Configuration (Claude Desktop / Cursor / Windsurf)
```json
{
  "mcpServers": {
    "install-guard": {
      "url": "https://install-guard-mcp.minjae-nova.workers.dev/mcp"
    }
  }
}
```

Tools:
- `scan_lockfile` — lockfile content + filename (+ optional `license_key`). Free: summary + top 3 direct findings. Pro: full transitive findings, fix versions, install-script audit.
- `check_package` — one npm or PyPI package, optional version.
- `daily_malware_feed` — latest `MAL-*` packages. Free: latest 5. Pro: latest 50 with full metadata.

## VS Code
Open a lockfile or `package.json` to get inline diagnostics (severity, MAL/CVE ID, fixed version). Command Palette:
- **Install Guard: Scan Workspace**
- **Install Guard: Enter Pro License Key**

## Free vs Pro
| Capability | Free | Pro |
| --- | --- | --- |
| Direct dependency `MAL-*` & CVE scan | Yes | Yes |
| Full transitive lockfile deep scan | Count only | Full details + fix versions |
| `package.json` install-script audit | CLI / VS Code | Full CLI + MCP + CI SARIF |
| GitHub Code Scanning SARIF 2.1.0 | Direct only | Full transitive CI SARIF |
| Daily Malware Feed (MCP) | Latest 5 | Latest 50 + full metadata |

Get Pro: [https://vortex4844.gumroad.com/l/qpdija](https://vortex4844.gumroad.com/l/qpdija)

## Daily index updates
`.github/workflows/update-osv-index.yml` rebuilds the OSV index every day at 06:00 UTC and can publish the compact shards to Cloudflare KV and GitHub Releases.
