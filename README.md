# Install Guard — Developer Supply-Chain Security Suite

**Install Guard** stops malicious npm and PyPI packages (OSV `MAL-*`) and high/critical CVEs before they run — via CLI, CI SARIF 2.1.0, a VS Code extension, and a hosted remote MCP server.

Backed by **241,964 indexed packages** from official OSV advisories (**238,357** active `MAL-*` malware advisories + **10,149** High/Critical CVEs), refreshed daily.

- **Install Guard Pro ($12, lifetime license):** [https://vortex4844.gumroad.com/l/qpdija](https://vortex4844.gumroad.com/l/qpdija)
- **Hosted Remote MCP:** [https://install-guard-mcp.minjae-nova.workers.dev/mcp](https://install-guard-mcp.minjae-nova.workers.dev/mcp)

## GitHub Action Quick Start

Add `.github/workflows/install-guard.yml` to your repository:

```yaml
name: Install Guard

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read
  pull-requests: write   # sticky PR comment

jobs:
  supply-chain:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: matkang/install-guard@v1
        with:
          fail-on: high        # critical | high | medium | low | any | none
          comment-pr: "true"   # sticky PR comment with findings
```

No `npm install` is needed: the Action ships as a self-contained bundle (`dist/action.cjs`, Node 24 runtime) with the OSV malware/CVE snapshot included.

### SARIF → GitHub Code Scanning

Upload the SARIF 2.1.0 report so findings appear in the repository **Security → Code scanning** tab:

```yaml
permissions:
  contents: read
  security-events: write
  pull-requests: write

steps:
  - uses: actions/checkout@v4
  - uses: matkang/install-guard@v1
    with:
      fail-on: high
      sarif-file: install-guard.sarif
  - uses: github/codeql-action/upload-sarif@v3
    if: always()
    with:
      sarif_file: install-guard.sarif
      category: install-guard
```

### Inputs

| Input | Default | Description |
| --- | --- | --- |
| `path` | `.` | Directory to scan for manifests and lockfiles. |
| `ecosystems` | `npm,pypi` | Comma-separated ecosystems to scan: `npm`, `pypi`. |
| `fail-on` | `high` | Fail the step at this severity: `critical`, `high`, `medium`, `low`, `any`, `none`. |
| `sarif-file` | `''` | Write a SARIF 2.1.0 report to this path. Empty disables SARIF output. |
| `comment-pr` | `true` | Post or update a sticky PR comment on `pull_request` events. |
| `license-key` | `''` | Optional Install Guard Pro license key; unlocks `.install-guard.json` policy overrides and the Pro compliance summary. |
| `github-token` | `${{ github.token }}` | Token for the sticky PR comment (`pull-requests: write`). |
| `live-osv` | `true` | Query OSV.dev live for advisories newer than the bundled snapshot (falls back to the snapshot when offline). |

### Outputs

| Output | Description |
| --- | --- |
| `risk-score` | Overall supply-chain risk score, 0 (clean) to 100. |
| `findings-count` | Total number of findings. |
| `critical-count` | Number of critical findings (includes malware). |
| `high-count` | Number of high findings. |
| `medium-count` | Number of medium findings. |
| `malware-count` | Number of malicious-package (`MAL-*`) findings. |
| `sarif-path` | Path of the generated SARIF file, or empty if `sarif-file` was not set. |
| `tier` | `free` or `pro`, depending on license verification. |

## Get Install Guard everywhere

- **Install Guard Pro — $12 lifetime license (Gumroad):** [https://vortex4844.gumroad.com/l/qpdija](https://vortex4844.gumroad.com/l/qpdija)
- **RapidAPI — npm and PyPI Supply Chain Security API:** [https://rapidapi.com/minjaenova/api/npm-and-pypi-supply-chain-security](https://rapidapi.com/minjaenova/api/npm-and-pypi-supply-chain-security)
- **Zyla API Hub — npm and PyPI Supply Chain Security API:** [https://zylalabs.com/api-marketplace/other/npm+and+pypi+supply+chain+security+api/17445](https://zylalabs.com/api-marketplace/other/npm+and+pypi+supply+chain+security+api/17445)
- **Official MCP Registry:** `dev.workers.minjae-nova.install-guard-mcp/install-guard`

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
