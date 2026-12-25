import * as vscode from "vscode";
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";
import {
  auditPackageJsonScripts,
  checkSinglePackage,
  createMemoryIndexProvider,
  detectLockfileType,
  parseLockfile,
  scanDependencies,
  verifyGumroadLicense,
  INSTALL_GUARD_GUMROAD_PRODUCT_ID,
  INSTALL_GUARD_GUMROAD_PRODUCT_PERMALINK,
  INSTALL_GUARD_CHECKOUT_URL,
  type AdvisoryIndex,
  type Ecosystem,
  type IndexProvider,
} from "../../core/dist/index.js";

const SECRET_LICENSE_KEY = "installGuard.proLicenseKey";

let npmIndex: AdvisoryIndex | undefined;
let pypiIndex: AdvisoryIndex | undefined;
let currentTier: "free" | "pro" = "free";
let diagnostics: vscode.DiagnosticCollection;
let statusBar: vscode.StatusBarItem;

function loadBundledIndex(context: vscode.ExtensionContext, eco: Ecosystem): AdvisoryIndex {
  if (eco === "npm" && npmIndex) return npmIndex;
  if (eco === "pypi" && pypiIndex) return pypiIndex;
  const gzPath = path.join(context.extensionPath, "data", `${eco}-index.json.gz`);
  if (!fs.existsSync(gzPath)) return {};
  const parsed = JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString("utf8")) as AdvisoryIndex;
  if (eco === "npm") npmIndex = parsed;
  else pypiIndex = parsed;
  return parsed;
}

function getProvider(context: vscode.ExtensionContext, needNpm: boolean, needPypi: boolean): IndexProvider {
  return createMemoryIndexProvider({
    npm: needNpm ? loadBundledIndex(context, "npm") : undefined,
    pypi: needPypi ? loadBundledIndex(context, "pypi") : undefined,
  });
}

function updateStatusBar() {
  let totalErrors = 0;
  let totalWarnings = 0;
  diagnostics.forEach((_uri, list) => {
    for (const d of list) {
      if (d.severity === vscode.DiagnosticSeverity.Error) totalErrors++;
      else totalWarnings++;
    }
  });
  const total = totalErrors + totalWarnings;
  const tierTag = currentTier === "pro" ? "Pro" : "Free";
  if (total === 0) {
    statusBar.text = `$(shield) Install Guard (${tierTag}): Clean`;
    statusBar.backgroundColor = undefined;
  } else {
    statusBar.text = `$(warning) Install Guard (${tierTag}): ${total} issue${total === 1 ? "" : "s"}`;
    statusBar.backgroundColor =
      totalErrors > 0
        ? new vscode.ThemeColor("statusBarItem.errorBackground")
        : new vscode.ThemeColor("statusBarItem.warningBackground");
  }
  statusBar.show();
}

function scanDocument(context: vscode.ExtensionContext, doc: vscode.TextDocument) {
  const filePath = doc.uri.fsPath;
  const kind = detectLockfileType(filePath);
  if (!kind) return;

  const content = doc.getText();
  const dir = path.dirname(filePath);
  const companion: { packageJson?: string; pyprojectToml?: string } = {};

  if (kind === "yarn.lock") {
    const pj = path.join(dir, "package.json");
    if (fs.existsSync(pj)) companion.packageJson = fs.readFileSync(pj, "utf8");
  } else if (kind === "poetry.lock") {
    const pp = path.join(dir, "pyproject.toml");
    if (fs.existsSync(pp)) companion.pyprojectToml = fs.readFileSync(pp, "utf8");
  }

  let deps = [];
  try {
    deps = parseLockfile(filePath, content, companion);
  } catch {
    return;
  }

  const scriptFindings = kind === "package.json" ? auditPackageJsonScripts(content, filePath) : [];
  const needNpm = deps.some((d) => d.ecosystem === "npm");
  const needPypi = deps.some((d) => d.ecosystem === "pypi");
  const provider = getProvider(context, needNpm, needPypi);

  const result = scanDependencies(provider, deps, scriptFindings, { tier: currentTier });
  const items: vscode.Diagnostic[] = [];

  for (const f of result.findings) {
    const lineNum = Math.max(0, (f.line ?? 1) - 1);
    const lineObj = lineNum < doc.lineCount ? doc.lineAt(lineNum) : doc.lineAt(0);
    const fixNote = f.fixedVersion ? ` — Fix: upgrade to >= ${f.fixedVersion}` : "";
    const msg = `[${f.type}/${f.severity}] ${f.id}: ${f.package}@${f.installedVersion} (${f.direct ? "direct" : "transitive"}) — ${f.summary}${fixNote}`;
    const diag = new vscode.Diagnostic(
      lineObj.range,
      msg,
      f.type === "MALWARE" || f.severity === "CRITICAL"
        ? vscode.DiagnosticSeverity.Error
        : vscode.DiagnosticSeverity.Warning
    );
    diag.source = "Install Guard";
    diag.code = { value: f.id, target: vscode.Uri.parse(f.url) };
    items.push(diag);
  }

  for (const sf of result.scriptFindings) {
    const lineNum = Math.max(0, (sf.line ?? 1) - 1);
    const lineObj = lineNum < doc.lineCount ? doc.lineAt(lineNum) : doc.lineAt(0);
    const diag = new vscode.Diagnostic(
      lineObj.range,
      `[INSTALL SCRIPT/${sf.severity}] ${sf.ruleId} (${sf.scriptName}): ${sf.reason}`,
      sf.severity === "CRITICAL" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning
    );
    diag.source = "Install Guard";
    diag.code = sf.ruleId;
    items.push(diag);
  }

  diagnostics.set(doc.uri, items);
  updateStatusBar();
}

async function scanWorkspace(context: vscode.ExtensionContext) {
  const uris = await vscode.workspace.findFiles(
    "**/{package-lock.json,pnpm-lock.yaml,yarn.lock,requirements.txt,requirements-*.txt,poetry.lock,uv.lock,package.json}",
    "**/{node_modules,.git,dist,build,.venv,venv}/**",
    50
  );
  for (const uri of uris) {
    try {
      const doc = await vscode.workspace.openTextDocument(uri);
      scanDocument(context, doc);
    } catch {
      // skip unreadable file
    }
  }
  updateStatusBar();
  vscode.window.showInformationMessage(`Install Guard scanned ${uris.length} manifest/lockfile(s).`);
}

async function refreshLicense(context: vscode.ExtensionContext, key?: string): Promise<boolean> {
  const stored = key ?? (await context.secrets.get(SECRET_LICENSE_KEY));
  if (!stored) {
    currentTier = "free";
    updateStatusBar();
    return false;
  }
  const cfg = vscode.workspace.getConfiguration("installGuard");
  const res = await verifyGumroadLicense({
    licenseKey: stored,
    productId: cfg.get<string>("gumroadProductId") || INSTALL_GUARD_GUMROAD_PRODUCT_ID,
    productPermalink: cfg.get<string>("gumroadProductPermalink") || INSTALL_GUARD_GUMROAD_PRODUCT_PERMALINK,
  });
  currentTier = res.valid ? "pro" : "free";
  updateStatusBar();
  return res.valid;
}

export async function activate(context: vscode.ExtensionContext) {
  diagnostics = vscode.languages.createDiagnosticCollection("install-guard");
  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = "installGuard.scanWorkspace";
  statusBar.tooltip = "Click to run Install Guard supply-chain scan";

  context.subscriptions.push(diagnostics, statusBar);
  await refreshLicense(context);

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((doc) => scanDocument(context, doc)),
    vscode.workspace.onDidSaveTextDocument((doc) => scanDocument(context, doc)),
    vscode.commands.registerCommand("installGuard.scanWorkspace", () => scanWorkspace(context)),
    vscode.commands.registerCommand("installGuard.enterLicenseKey", async () => {
      const key = await vscode.window.showInputBox({
        prompt: "Enter your Install Guard Pro Gumroad license key",
        password: true,
        ignoreFocusOut: true,
      });
      if (!key) return;
      const valid = await refreshLicense(context, key.trim());
      if (valid) {
        await context.secrets.store(SECRET_LICENSE_KEY, key.trim());
        vscode.window.showInformationMessage("Install Guard Pro activated! Full transitive lockfile scanning unlocked.");
        await scanWorkspace(context);
      } else {
        const buy = "Get Install Guard Pro";
        const choice = await vscode.window.showErrorMessage(
          "Install Guard license key could not be verified (invalid, refunded, or cancelled).",
          buy
        );
        if (choice === buy) {
          await vscode.env.openExternal(vscode.Uri.parse(INSTALL_GUARD_CHECKOUT_URL));
        }
      }
    }),
    vscode.commands.registerCommand("installGuard.checkPackage", async () => {
      const eco = await vscode.window.showQuickPick(["npm", "pypi"], { placeHolder: "Select ecosystem" });
      if (!eco) return;
      const input = await vscode.window.showInputBox({
        prompt: `Enter ${eco} package (optional @version, e.g. lodash@4.17.20)`,
      });
      if (!input) return;
      const lastAt = input.lastIndexOf("@");
      const hasVer = lastAt > 0;
      const pkg = hasVer ? input.slice(0, lastAt) : input.trim();
      const ver = hasVer ? input.slice(lastAt + 1).trim() : undefined;
      const provider = getProvider(context, eco === "npm", eco === "pypi");
      const findings = checkSinglePackage(provider, eco as Ecosystem, pkg, ver);
      if (findings.length === 0) {
        vscode.window.showInformationMessage(`Install Guard: ${eco}:${input} is clean.`);
      } else {
        const first = findings[0];
        vscode.window.showWarningMessage(
          `Install Guard: ${findings.length} finding(s) for ${eco}:${input} — [${first.type}] ${first.id}: ${first.summary}`
        );
      }
    })
  );

  // Scan already-open documents on activation
  for (const doc of vscode.workspace.textDocuments) {
    scanDocument(context, doc);
  }
  updateStatusBar();
}

export function deactivate() {
  diagnostics?.dispose();
  statusBar?.dispose();
}
