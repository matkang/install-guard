import * as vscode from "vscode";
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";
import {
  checkSinglePackage,
  createMemoryIndexProvider,
  INSTALL_GUARD_CHECKOUT_URL,
  type AdvisoryIndex,
  type Ecosystem,
} from "../../core/dist/index.js";
import {
  analyzeManifest,
  detectManifestKind,
  issueRange,
  type AnalysisResult,
  type EditorIssue,
  type IssueSeverity,
} from "./analysis";
import { activateLicense, deactivateLicense, restoreLicense, type LicenseState } from "./license";

const SOURCE = "Install Guard";
const SCAN_GLOB =
  "**/{package.json,package-lock.json,npm-shrinkwrap.json,pnpm-lock.yaml,yarn.lock,requirements.txt,requirements-*.txt,requirements_*.txt,pyproject.toml,poetry.lock,uv.lock}";
const EXCLUDE_GLOB = "**/{node_modules,.git,dist,build,out,.venv,venv,env,site-packages,.tox,.next,.yarn}/**";
const DEBOUNCE_MS = 300;

const GITHUB_ACTION_URL = "https://github.com/marketplace/actions/install-guard-supply-chain-security";
const REPO_URL = "https://github.com/matkang/install-guard";

let diagnostics: vscode.DiagnosticCollection;
let statusBar: vscode.StatusBarItem;
let output: vscode.OutputChannel;
let license: LicenseState = { tier: "free", status: "none" };
let extensionContext: vscode.ExtensionContext;

const indexes: { npm?: AdvisoryIndex; pypi?: AdvisoryIndex } = {};
const results = new Map<string, AnalysisResult>();
const issueByDiagnostic = new WeakMap<vscode.Diagnostic, EditorIssue>();
const timers = new Map<string, NodeJS.Timeout>();

function log(msg: string) {
  output?.appendLine(`[${new Date().toISOString()}] ${msg}`);
}

function loadIndex(eco: Ecosystem): AdvisoryIndex {
  if (indexes[eco]) return indexes[eco]!;
  const gzPath = path.join(extensionContext.extensionPath, "data", `${eco}-index.json.gz`);
  try {
    const parsed = JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString("utf8")) as AdvisoryIndex;
    indexes[eco] = parsed;
    return parsed;
  } catch (err) {
    log(`Failed to load ${eco} index: ${err instanceof Error ? err.message : String(err)}`);
    indexes[eco] = {};
    return {};
  }
}

function readCompanion(filePath: string, name: string): string | undefined {
  try {
    const p = path.join(path.dirname(filePath), name);
    return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : undefined;
  } catch {
    return undefined;
  }
}

function config() {
  const cfg = vscode.workspace.getConfiguration("installGuard");
  return {
    enabled: cfg.get<boolean>("enabled", true),
    scanOnType: cfg.get<boolean>("scanOnType", true),
    reportUnpinned: cfg.get<boolean>("reportUnpinnedDependencies", true),
  };
}

function diagSeverity(s: IssueSeverity): vscode.DiagnosticSeverity {
  switch (s) {
    case "critical":
      return vscode.DiagnosticSeverity.Error;
    case "high":
      return vscode.DiagnosticSeverity.Warning;
    default:
      return vscode.DiagnosticSeverity.Information;
  }
}

function shortMessage(issue: EditorIssue): string {
  const sev = issue.severity.toUpperCase();
  switch (issue.category) {
    case "malware":
      return `[MALWARE/${sev}] ${issue.package}@${issue.version}: ${issue.reason}`;
    case "vulnerability":
      return `[${sev}] ${issue.package}@${issue.version}: ${issue.reason}`;
    case "typosquat":
      return `[TYPOSQUAT/${sev}] ${issue.title.replace(/^Possible typosquat: /, "")}`;
    case "install-script":
      return `[INSTALL SCRIPT/${sev}] ${issue.ruleId}: ${issue.reason}`;
    default:
      return `[${issue.ruleId}/${sev}] ${issue.reason}`;
  }
}

function analyzeDocument(doc: vscode.TextDocument): AnalysisResult | undefined {
  if (doc.uri.scheme !== "file" && doc.uri.scheme !== "untitled" && doc.uri.scheme !== "vscode-vfs") return undefined;
  const kind = detectManifestKind(doc.uri.fsPath || doc.fileName);
  if (!kind) return undefined;
  const key = doc.uri.toString();
  if (!config().enabled) {
    diagnostics.delete(doc.uri);
    results.delete(key);
    return undefined;
  }
  const filePath = doc.uri.fsPath || doc.fileName;
  const companion: { packageJson?: string; pyprojectToml?: string } = {};
  if (kind === "yarn.lock") companion.packageJson = readCompanion(filePath, "package.json");
  if (kind === "poetry.lock") companion.pyprojectToml = readCompanion(filePath, "pyproject.toml");

  const result = analyzeManifest(filePath, doc.getText(), {
    tier: license.tier,
    indexes: { npm: loadIndex("npm"), pypi: loadIndex("pypi") },
    companion,
    reportUnpinned: config().reportUnpinned,
  });

  const lines = doc.getText().split(/\r?\n/);
  const diags: vscode.Diagnostic[] = [];
  for (const issue of result.issues) {
    const r = issueRange(lines, issue);
    const range = new vscode.Range(r.startLine, r.startChar, r.endLine, r.endChar);
    const d = new vscode.Diagnostic(range, shortMessage(issue), diagSeverity(issue.severity));
    d.source = SOURCE;
    const codeValue = issue.alias ?? issue.id;
    d.code = issue.url ? { value: codeValue, target: vscode.Uri.parse(issue.url) } : codeValue;
    if (issue.severity === "low") d.tags = [vscode.DiagnosticTag.Unnecessary];
    issueByDiagnostic.set(d, issue);
    diags.push(d);
  }
  diagnostics.set(doc.uri, diags);
  results.set(key, result);
  return result;
}

function scheduleAnalyze(doc: vscode.TextDocument) {
  if (!detectManifestKind(doc.uri.fsPath || doc.fileName)) return;
  const key = doc.uri.toString();
  const prev = timers.get(key);
  if (prev) clearTimeout(prev);
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key);
      try {
        analyzeDocument(doc);
      } catch (err) {
        log(`Analyze failed for ${key}: ${String(err)}`);
      }
      updateStatusBar();
    }, DEBOUNCE_MS)
  );
}

function countIssues() {
  let errors = 0;
  let warnings = 0;
  let infos = 0;
  diagnostics.forEach((_uri, list) => {
    for (const d of list) {
      if (d.severity === vscode.DiagnosticSeverity.Error) errors++;
      else if (d.severity === vscode.DiagnosticSeverity.Warning) warnings++;
      else infos++;
    }
  });
  return { errors, warnings, infos, total: errors + warnings + infos };
}

function updateStatusBar() {
  if (!statusBar) return;
  const c = countIssues();
  const tier = license.tier === "pro" ? "Pro" : "Free";
  let hidden = 0;
  for (const r of results.values()) hidden += r.hiddenTransitiveFindings;
  if (!config().enabled) {
    statusBar.text = "$(shield) Install Guard: Off";
    statusBar.backgroundColor = undefined;
  } else if (c.total === 0) {
    statusBar.text = `$(shield) Install Guard: Clean`;
    statusBar.backgroundColor = undefined;
  } else {
    const parts: string[] = [];
    if (c.errors) parts.push(`${c.errors} critical`);
    if (c.warnings) parts.push(`${c.warnings} warning${c.warnings === 1 ? "" : "s"}`);
    if (c.infos) parts.push(`${c.infos} info`);
    statusBar.text = `${c.errors ? "$(error)" : "$(warning)"} Install Guard: ${parts.join(", ")}`;
    statusBar.backgroundColor = new vscode.ThemeColor(
      c.errors ? "statusBarItem.errorBackground" : c.warnings ? "statusBarItem.warningBackground" : "statusBarItem.warningBackground"
    );
    if (!c.errors && !c.warnings) statusBar.backgroundColor = undefined;
  }
  const tip = new vscode.MarkdownString(undefined, true);
  tip.appendMarkdown(`**Install Guard** (${tier})\n\n`);
  tip.appendMarkdown(`- Files analyzed: ${results.size}\n- Issues: ${c.total} (${c.errors} critical, ${c.warnings} warnings, ${c.infos} info)\n`);
  if (hidden > 0) tip.appendMarkdown(`- ${hidden} transitive finding(s) hidden on the Free tier — [Upgrade to Pro](${INSTALL_GUARD_CHECKOUT_URL})\n`);
  tip.appendMarkdown(`\nClick to scan the workspace.`);
  statusBar.tooltip = tip;
  statusBar.show();
}

async function scanWorkspace(showMessage = true): Promise<number> {
  const uris = await vscode.workspace.findFiles(SCAN_GLOB, EXCLUDE_GLOB, 300);
  let scanned = 0;
  for (const uri of uris) {
    try {
      const doc = await vscode.workspace.openTextDocument(uri);
      if (analyzeDocument(doc)) scanned++;
    } catch {
      // unreadable file
    }
  }
  // Drop results for files that no longer exist
  const live = new Set(uris.map((u) => u.toString()));
  for (const [key] of results) {
    if (!live.has(key) && !vscode.workspace.textDocuments.some((d) => d.uri.toString() === key)) {
      results.delete(key);
      diagnostics.delete(vscode.Uri.parse(key));
    }
  }
  updateStatusBar();
  if (showMessage) {
    const c = countIssues();
    if (c.total === 0) {
      vscode.window.showInformationMessage(`Install Guard: scanned ${scanned} manifest/lockfile(s) — no supply-chain issues found.`);
    } else {
      const open = "Show Problems";
      const choice = await vscode.window.showWarningMessage(
        `Install Guard: scanned ${scanned} manifest/lockfile(s) — ${c.total} issue(s) (${c.errors} critical, ${c.warnings} warnings).`,
        open
      );
      if (choice === open) await vscode.commands.executeCommand("workbench.actions.view.problems");
    }
  }
  return scanned;
}

function reanalyzeOpen() {
  for (const doc of vscode.workspace.textDocuments) {
    try {
      analyzeDocument(doc);
    } catch (err) {
      log(`Analyze failed: ${String(err)}`);
    }
  }
  updateStatusBar();
}

function escapeMd(s: string): string {
  return s.replace(/[<>]/g, (ch) => (ch === "<" ? "&lt;" : "&gt;"));
}

const hoverProvider: vscode.HoverProvider = {
  provideHover(doc, position) {
    const list = diagnostics.get(doc.uri);
    if (!list || list.length === 0) return undefined;
    const hits = list.filter((d) => d.range.contains(position) || d.range.start.line === position.line && d.range.end.line === position.line && position.character >= d.range.start.character && position.character <= d.range.end.character);
    if (hits.length === 0) return undefined;
    const md = new vscode.MarkdownString(undefined, true);
    md.isTrusted = { enabledCommands: ["installGuard.upgradeToPro", "installGuard.activateProLicense"] };
    md.supportHtml = false;
    hits.forEach((d, i) => {
      const issue = issueByDiagnostic.get(d);
      if (i > 0) md.appendMarkdown("\n\n---\n\n");
      if (!issue) {
        md.appendMarkdown(escapeMd(d.message));
        return;
      }
      const icon = issue.severity === "critical" ? "$(error)" : issue.severity === "high" ? "$(warning)" : "$(info)";
      md.appendMarkdown(`${icon} **${escapeMd(issue.title)}**\n\n`);
      md.appendMarkdown(`| | |\n|---|---|\n`);
      md.appendMarkdown(`| **Severity** | ${issue.severity.toUpperCase()} |\n`);
      const idText = issue.alias ? `${issue.alias} · ${issue.id}` : issue.id;
      md.appendMarkdown(`| **${issue.category === "vulnerability" || issue.category === "malware" ? "Advisory" : "Rule"}** | ${issue.url ? `[${idText}](${issue.url})` : idText} |\n`);
      if (issue.package) md.appendMarkdown(`| **Package** | \`${issue.ecosystem ?? ""}:${issue.package}${issue.version ? "@" + issue.version : ""}\`${issue.direct === false ? " (transitive)" : ""} |\n`);
      md.appendMarkdown(`\n**Why:** ${escapeMd(issue.reason)}\n\n`);
      md.appendMarkdown(`**Fix:** ${escapeMd(issue.remediation)}\n`);
    });
    md.appendMarkdown(`\n\n_$(shield) Install Guard · [GitHub Action](${GITHUB_ACTION_URL})_`);
    return new vscode.Hover(md, hits[0].range);
  },
};

const codeActionProvider: vscode.CodeActionProvider = {
  provideCodeActions(doc, _range, context) {
    const ours = context.diagnostics.filter((d) => d.source === SOURCE);
    if (ours.length === 0) return [];
    const actions: vscode.CodeAction[] = [];
    for (const d of ours) {
      const issue = issueByDiagnostic.get(d);
      if (issue?.url) {
        const a = new vscode.CodeAction(`Open advisory ${issue.alias ?? issue.id}`, vscode.CodeActionKind.QuickFix);
        a.diagnostics = [d];
        a.command = { command: "vscode.open", title: "Open advisory", arguments: [vscode.Uri.parse(issue.url)] };
        actions.push(a);
      }
    }
    if (license.tier !== "pro") {
      const up = new vscode.CodeAction("Install Guard: Upgrade to Pro (transitive lockfile scanning)", vscode.CodeActionKind.QuickFix);
      up.command = { command: "installGuard.upgradeToPro", title: "Upgrade to Pro" };
      actions.push(up);
    }
    return actions;
  },
};

async function openCheckout() {
  await vscode.env.openExternal(vscode.Uri.parse(INSTALL_GUARD_CHECKOUT_URL));
}

export async function activate(context: vscode.ExtensionContext) {
  extensionContext = context;
  output = vscode.window.createOutputChannel("Install Guard");
  diagnostics = vscode.languages.createDiagnosticCollection("install-guard");
  statusBar = vscode.window.createStatusBarItem("installGuard.status", vscode.StatusBarAlignment.Left, 100);
  statusBar.name = "Install Guard";
  statusBar.command = "installGuard.scanWorkspace";
  context.subscriptions.push(output, diagnostics, statusBar);

  const licenseDeps = { secrets: context.secrets, state: context.globalState };
  try {
    license = await restoreLicense(licenseDeps);
  } catch (err) {
    log(`License restore failed: ${String(err)}`);
    license = { tier: "free", status: "none" };
  }
  log(`Activated. License: ${license.tier} (${license.status})`);

  const selector: vscode.DocumentSelector = [
    { pattern: "**/{package.json,package-lock.json,npm-shrinkwrap.json}" },
    { pattern: "**/{requirements.txt,requirements-*.txt,requirements_*.txt}" },
    { pattern: "**/pyproject.toml" },
    { pattern: "**/{pnpm-lock.yaml,yarn.lock,poetry.lock,uv.lock}" },
    { language: "json", pattern: "**/package.json" },
    { language: "pip-requirements" },
    { language: "toml", pattern: "**/pyproject.toml" },
  ];

  const activatePro = async () => {
    const key = await vscode.window.showInputBox({
      title: "Install Guard Pro License",
      prompt: "Paste the license key from your Gumroad receipt email",
      placeHolder: "XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX",
      password: true,
      ignoreFocusOut: true,
      validateInput: (v) => (v.trim().length === 0 ? "License key is required" : v.trim().length < 8 ? "That does not look like a Gumroad license key" : undefined),
    });
    if (!key) return;
    const state = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: "Verifying Install Guard Pro license…" },
      () => activateLicense(licenseDeps, key)
    );
    if (state.status === "valid") {
      license = state;
      vscode.window.showInformationMessage("Install Guard Pro activated. Full transitive lockfile scanning is unlocked.");
      reanalyzeOpen();
      await scanWorkspace(false);
    } else if (state.status === "offline-expired") {
      vscode.window.showErrorMessage(`Could not reach Gumroad to verify the license (${state.reason ?? "network error"}). Check your connection and try again.`);
    } else {
      const buy = "Get Install Guard Pro";
      const choice = await vscode.window.showErrorMessage(
        `Install Guard license could not be verified: ${state.reason ?? "invalid license key"}.`,
        buy
      );
      if (choice === buy) await openCheckout();
    }
  };

  context.subscriptions.push(
    vscode.languages.registerHoverProvider(selector, hoverProvider),
    vscode.languages.registerCodeActionsProvider(selector, codeActionProvider, {
      providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
    }),
    vscode.workspace.onDidOpenTextDocument((doc) => {
      analyzeDocument(doc);
      updateStatusBar();
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      analyzeDocument(doc);
      updateStatusBar();
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (config().scanOnType) scheduleAnalyze(e.document);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      // Keep workspace results for closed files; diagnostics persist until rescan.
      void doc;
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("installGuard")) reanalyzeOpen();
    }),
    vscode.commands.registerCommand("installGuard.scanWorkspace", () => scanWorkspace(true)),
    vscode.commands.registerCommand("installGuard.activateProLicense", activatePro),
    // Backwards-compatible alias for the 1.0.0 command id
    vscode.commands.registerCommand("installGuard.enterLicenseKey", activatePro),
    vscode.commands.registerCommand("installGuard.upgradeToPro", async () => {
      const choice = await vscode.window.showInformationMessage(
        "Install Guard Pro ($12 lifetime): full transitive lockfile scanning, SARIF reports, and commercial API access.",
        "Buy on Gumroad",
        "I already have a license"
      );
      if (choice === "Buy on Gumroad") await openCheckout();
      else if (choice === "I already have a license") await activatePro();
    }),
    vscode.commands.registerCommand("installGuard.deactivateProLicense", async () => {
      await deactivateLicense(licenseDeps);
      license = { tier: "free", status: "none" };
      reanalyzeOpen();
      vscode.window.showInformationMessage("Install Guard Pro license removed from this editor.");
    }),
    vscode.commands.registerCommand("installGuard.showStatus", async () => {
      const c = countIssues();
      const pick = await vscode.window.showQuickPick(
        [
          { label: "$(search) Scan Workspace", id: "installGuard.scanWorkspace" },
          { label: "$(list-unordered) Show Problems", id: "workbench.actions.view.problems" },
          license.tier === "pro"
            ? { label: "$(key) Remove Pro License", id: "installGuard.deactivateProLicense" }
            : { label: "$(key) Activate Pro License", id: "installGuard.activateProLicense" },
          ...(license.tier === "pro" ? [] : [{ label: "$(star) Upgrade to Pro ($12 lifetime)", id: "installGuard.upgradeToPro" }]),
          { label: "$(github) GitHub Action", id: "open:action" },
          { label: "$(repo) Source Repository", id: "open:repo" },
        ],
        { title: `Install Guard (${license.tier === "pro" ? "Pro" : "Free"}) — ${c.total} issue(s) in ${results.size} file(s)` }
      );
      if (!pick) return;
      if (pick.id === "open:action") await vscode.env.openExternal(vscode.Uri.parse(GITHUB_ACTION_URL));
      else if (pick.id === "open:repo") await vscode.env.openExternal(vscode.Uri.parse(REPO_URL));
      else await vscode.commands.executeCommand(pick.id);
    }),
    vscode.commands.registerCommand("installGuard.checkPackage", async () => {
      const eco = (await vscode.window.showQuickPick(["npm", "pypi"], { placeHolder: "Select ecosystem" })) as Ecosystem | undefined;
      if (!eco) return;
      const input = await vscode.window.showInputBox({ prompt: `Enter ${eco} package (optional @version, e.g. lodash@4.17.20)` });
      if (!input) return;
      const trimmed = input.trim();
      const lastAt = trimmed.lastIndexOf("@");
      const hasVer = lastAt > 0;
      const pkg = hasVer ? trimmed.slice(0, lastAt) : trimmed;
      const ver = hasVer ? trimmed.slice(lastAt + 1).trim() : undefined;
      const provider = createMemoryIndexProvider({ npm: eco === "npm" ? loadIndex("npm") : undefined, pypi: eco === "pypi" ? loadIndex("pypi") : undefined });
      const findings = checkSinglePackage(provider, eco, pkg, ver);
      if (findings.length === 0) {
        vscode.window.showInformationMessage(`Install Guard: ${eco}:${trimmed} — no known malware or Critical/High advisories.`);
      } else {
        const first = findings[0];
        const open = "Open Advisory";
        const choice = await vscode.window.showWarningMessage(
          `Install Guard: ${findings.length} finding(s) for ${eco}:${trimmed} — [${first.type}/${first.severity}] ${first.alias ?? first.id}: ${first.summary}`,
          open
        );
        if (choice === open) await vscode.env.openExternal(vscode.Uri.parse(first.url));
      }
    })
  );

  statusBar.command = "installGuard.showStatus";

  // Initial scan: open documents immediately, workspace in the background.
  reanalyzeOpen();
  void scanWorkspace(false).catch((err) => log(`Initial workspace scan failed: ${String(err)}`));
}

export function deactivate() {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  diagnostics?.dispose();
  statusBar?.dispose();
}

/** Test-only hooks (not part of the public API). */
export const __testing = {
  getLicense: () => license,
  getResults: () => results,
  countIssues,
  statusText: () => statusBar?.text,
};
