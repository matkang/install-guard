# Install Guard — Supply Chain Security

**Catch malicious, vulnerable, typosquatted and risky dependencies while you edit** — right inside VS Code, Cursor, Windsurf, VSCodium, Gitpod and Eclipse Theia.

Install Guard underlines risky entries in `package.json`, `package-lock.json`, `requirements.txt`, `pyproject.toml` and other npm/PyPI lockfiles with inline squiggles, explains *why* each one is risky on hover, and tells you exactly how to fix it. Analysis runs **100% locally** against a bundled snapshot of the [OSV](https://osv.dev) database (malware `MAL-*` advisories plus Critical/High CVEs). No telemetry, no account required.

## Features

- **Real-time inline diagnostics** as you type (debounced), on open, and on save.
- **OSV malware & vulnerabilities** — known malicious packages and Critical/High CVEs, matched to the exact version you declared or locked, with the CVE/GHSA/OSV ID and fixed version.
- **Typosquatting detection** — flags look-alike names of popular packages (`expresss` → `express`, `reqeusts` → `requests`, `colourama` → `colorama`), including separator and homoglyph tricks.
- **Suspicious install scripts** — `preinstall` / `install` / `postinstall` hooks that pipe remote content into a shell, run obfuscated PowerShell, decode base64 payloads, exfiltrate credentials, or open reverse shells.
- **Risky dependency sources** — unpinned specifiers (`*`, `latest`, missing `==`), git dependencies, direct URL/tarball installs and local paths.
- **Hover details** — severity, advisory or rule ID (linked to OSV), the reason, and a concrete remediation.
- **Status bar risk badge** — `$(shield) Install Guard: Clean` or a live count such as `2 critical, 5 warnings`. Click it for quick actions.
- **Quick fixes** — jump straight to the advisory page.
- **Works offline** — the advisory index ships inside the extension.

## Supported files

| Ecosystem | Files |
|---|---|
| npm | `package.json`, `package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `yarn.lock` |
| PyPI | `requirements.txt`, `requirements-*.txt`, `pyproject.toml` (PEP 621 & Poetry), `poetry.lock`, `uv.lock` |

## Commands

| Command | What it does |
|---|---|
| **Install Guard: Scan Workspace** | Scans every supported manifest and lockfile in the workspace and summarizes the results. |
| **Install Guard: Activate Pro License** | Verifies your Gumroad license key and stores it securely in the editor's SecretStorage (OS keychain). |
| **Install Guard: Upgrade to Pro** | Opens the Install Guard Pro checkout on Gumroad. |
| **Install Guard: Check Package** | Checks any npm or PyPI package (optionally `@version`) against the bundled OSV index. |
| **Install Guard: Show Status** | Opens the status menu from the status bar badge. |
| **Install Guard: Remove Pro License** | Removes the stored Pro license from this editor. |

## Settings

| Setting | Default | Description |
|---|---|---|
| `installGuard.enabled` | `true` | Enable Install Guard diagnostics. |
| `installGuard.scanOnType` | `true` | Re-analyze manifests while typing (debounced). |
| `installGuard.reportUnpinnedDependencies` | `true` | Report unpinned dependency specifiers as informational diagnostics. |

## Free vs Pro

| | Free | Pro |
|---|---|---|
| Direct dependencies in manifests (`package.json`, `requirements.txt`, `pyproject.toml`) | ✅ | ✅ |
| Typosquatting, install-script and dependency-source checks | ✅ | ✅ |
| Direct dependencies in lockfiles | ✅ | ✅ |
| **Transitive** dependencies in lockfiles (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `poetry.lock`, `uv.lock`) | — | ✅ |

**Install Guard Pro** is a one-time **$12 lifetime** license: [vortex4844.gumroad.com/l/qpdija](https://vortex4844.gumroad.com/l/qpdija). After purchase, copy the license key from your Gumroad receipt and run **Install Guard: Activate Pro License**.

## Use Install Guard everywhere

- **GitHub Action** — fail pull requests on supply-chain risks with SARIF 2.1.0 code scanning and PR comments: [Install Guard — Supply Chain Security on GitHub Marketplace](https://github.com/marketplace/actions/install-guard-supply-chain-security) (`uses: matkang/install-guard@v1`)
- **MCP server** — let AI coding agents check packages before installing: `dev.workers.minjae-nova.install-guard-mcp/install-guard` in the Official MCP Registry
- **Source & issues** — [github.com/matkang/install-guard](https://github.com/matkang/install-guard)

## Privacy

Install Guard analyzes files locally. The only network request it ever makes is license verification against `api.gumroad.com`, and only when you activate or restore a Pro license.

## License

MIT © Install Guard
