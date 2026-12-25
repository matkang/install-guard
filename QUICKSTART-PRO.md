# Install Guard Pro — Quickstart Guide

Thank you for purchasing **Install Guard Pro** ([https://vortex4844.gumroad.com/l/qpdija](https://vortex4844.gumroad.com/l/qpdija))! This bundle contains everything you need to run Install Guard offline in your terminal, inside VS Code, in GitHub Actions CI, and via our hosted MCP Server.

## Included Files
1. `install-guard-1.0.0.tgz` — Standalone offline npm CLI (bundled with 241,964-package OSV index)
2. `install-guard-vscode-1.0.0.vsix` — Offline VS Code Extension with real-time inline diagnostics

## 1. Install the CLI
```bash
npm install -g ./install-guard-1.0.0.tgz
export INSTALL_GUARD_LICENSE_KEY="YOUR-GUMROAD-LICENSE-KEY"
install-guard scan . --fail-on high
```

## 2. Install the VS Code Extension
```bash
code --install-extension ./install-guard-vscode-1.0.0.vsix
```
Then open the Command Palette (`Cmd/Ctrl+Shift+P`) -> **Install Guard: Enter Pro License Key** and paste your Gumroad license key.

## 3. Connect the Hosted MCP Server
Endpoint: `https://install-guard-mcp.minjae-nova.workers.dev/mcp`
Pass your `license_key` parameter in `scan_lockfile` or `daily_malware_feed` to unlock full transitive findings, fix versions, install-script audit, and 50 daily malware records.

## 4. GitHub Actions CI (SARIF 2.1.0)
```yaml
- name: Run Install Guard Supply-Chain Scan
  env:
    INSTALL_GUARD_LICENSE_KEY: ${{ secrets.INSTALL_GUARD_LICENSE_KEY }}
  run: install-guard scan . --format sarif --fail-on critical > install-guard.sarif
- name: Upload SARIF to GitHub Code Scanning
  uses: github/codeql-action/upload-sarif@v3
  if: always()
  with:
    sarif_file: install-guard.sarif
```
