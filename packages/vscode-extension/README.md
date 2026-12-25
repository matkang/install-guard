# Install Guard for VS Code

Real-time **developer supply-chain security** right inside VS Code. Detects active **OSV Malware (`MAL-*`)**, **Critical/High CVEs**, and **malicious `package.json` install scripts** across all 6 major npm & PyPI lockfiles — 100% offline with zero telemetry.

## Supported Files
- **npm**: `package-lock.json` (v1/v2/v3), `pnpm-lock.yaml`, `yarn.lock` (v1 & Berry), `package.json` (deps + lifecycle install-script audit)
- **Python**: `requirements.txt`, `poetry.lock`, `uv.lock`

## Commands
- **Install Guard: Scan Workspace** — Scans all lockfiles and `package.json` files in your workspace.
- **Install Guard: Enter Pro License Key** — Unlocks full transitive lockfile scanning and stores your Gumroad license key securely in VS Code SecretStorage.
- **Install Guard: Check Package** — Instantly checks any npm or PyPI package name/version against the bundled OSV index.
