// Minimal in-memory VS Code API mock for activation tests.
const path = require("node:path");

class Position { constructor(line, character) { this.line = line; this.character = character; } }
class Range {
  constructor(a, b, c, d) {
    if (typeof a === "number") { this.start = new Position(a, b); this.end = new Position(c, d); }
    else { this.start = a; this.end = b; }
  }
  contains(p) {
    const afterStart = p.line > this.start.line || (p.line === this.start.line && p.character >= this.start.character);
    const beforeEnd = p.line < this.end.line || (p.line === this.end.line && p.character <= this.end.character);
    return afterStart && beforeEnd;
  }
}
class Diagnostic {
  constructor(range, message, severity) { this.range = range; this.message = message; this.severity = severity; }
}
class MarkdownString {
  constructor(value = "") { this.value = value; }
  appendMarkdown(s) { this.value += s; return this; }
}
class Hover { constructor(contents, range) { this.contents = contents; this.range = range; } }
class ThemeColor { constructor(id) { this.id = id; } }
class CodeAction { constructor(title, kind) { this.title = title; this.kind = kind; } }
class EventEmitter { constructor() { this.listeners = []; } get event() { return (l) => { this.listeners.push(l); return { dispose() {} }; }; } fire(x) { for (const l of this.listeners) l(x); } }

const Uri = {
  file: (p) => ({ scheme: "file", fsPath: p, path: p, toString: () => "file://" + p }),
  parse: (s) => { const m = /^([a-z-]+):\/\/(.*)$/.exec(s); return { scheme: m ? m[1] : "file", fsPath: m ? m[2] : s, path: m ? m[2] : s, toString: () => s }; },
};

function makeDoc(fsPath, text) {
  const uri = Uri.file(fsPath);
  return {
    uri, fileName: fsPath, languageId: "json",
    getText: () => text,
    setText: (t) => { text = t; },
    get lineCount() { return text.split(/\r?\n/).length; },
    lineAt(n) { const l = text.split(/\r?\n/)[n] ?? ""; return { text: l, range: new Range(n, 0, n, l.length) }; },
  };
}

function createMock(options = {}) {
  const state = {
    commands: new Map(),
    hoverProviders: [],
    codeActionProviders: [],
    collections: [],
    statusBars: [],
    messages: [],
    openedExternal: [],
    executed: [],
    inputBoxResponses: [...(options.inputBoxResponses ?? [])],
    infoResponses: [...(options.infoResponses ?? [])],
    config: { ...(options.config ?? {}) },
    secrets: new Map(Object.entries(options.secrets ?? {})),
    globalState: new Map(),
    docs: [],
    workspaceFiles: options.workspaceFiles ?? [],
    listeners: { open: [], save: [], change: [], close: [], config: [], docClose: [] },
  };

  const vscode = {
    Position, Range, Diagnostic, MarkdownString, Hover, ThemeColor, CodeAction, Uri, EventEmitter,
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    DiagnosticTag: { Unnecessary: 1, Deprecated: 2 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    ProgressLocation: { Notification: 15 },
    CodeActionKind: { QuickFix: "quickfix" },
    languages: {
      createDiagnosticCollection(name) {
        const map = new Map();
        const c = { name, map, set: (uri, d) => map.set(uri.toString(), d), delete: (uri) => map.delete(uri.toString()), get: (uri) => map.get(uri.toString()), clear: () => map.clear(), dispose() {},
          forEach: (cb) => { for (const [k, v] of map) cb(Uri.parse(k), v, c); } };
        state.collections.push(c);
        return c;
      },
      registerHoverProvider(selector, provider) { state.hoverProviders.push({ selector, provider }); return { dispose() {} }; },
      registerCodeActionsProvider(selector, provider) { state.codeActionProviders.push({ selector, provider }); return { dispose() {} }; },
    },
    window: {
      createStatusBarItem(id, alignment, priority) {
        const sb = { id, alignment, priority, text: "", tooltip: undefined, command: undefined, backgroundColor: undefined, visible: false, show() { this.visible = true; }, hide() { this.visible = false; }, dispose() {} };
        state.statusBars.push(sb);
        return sb;
      },
      createOutputChannel() { return { lines: [], appendLine(l) { this.lines.push(l); }, dispose() {} }; },
      showInformationMessage: async (msg, ...items) => { state.messages.push({ kind: "info", msg }); return state.infoResponses.length ? state.infoResponses.shift() : undefined; },
      showWarningMessage: async (msg) => { state.messages.push({ kind: "warning", msg }); return undefined; },
      showErrorMessage: async (msg) => { state.messages.push({ kind: "error", msg }); return undefined; },
      showInputBox: async () => (state.inputBoxResponses.length ? state.inputBoxResponses.shift() : undefined),
      showQuickPick: async () => undefined,
      withProgress: async (_opts, task) => task({ report() {} }),
      get textDocuments() { return state.docs; },
    },
    workspace: {
      get textDocuments() { return state.docs; },
      getConfiguration: () => ({ get: (k, d) => (k in state.config ? state.config[k] : d) }),
      findFiles: async () => state.workspaceFiles.map((f) => Uri.file(f)),
      openTextDocument: async (uri) => {
        const existing = state.docs.find((d) => d.uri.fsPath === uri.fsPath);
        if (existing) return existing;
        const doc = makeDoc(uri.fsPath, require("node:fs").readFileSync(uri.fsPath, "utf8"));
        state.docs.push(doc);
        return doc;
      },
      onDidOpenTextDocument: (l) => { state.listeners.open.push(l); return { dispose() {} }; },
      onDidSaveTextDocument: (l) => { state.listeners.save.push(l); return { dispose() {} }; },
      onDidChangeTextDocument: (l) => { state.listeners.change.push(l); return { dispose() {} }; },
      onDidCloseTextDocument: (l) => { state.listeners.close.push(l); return { dispose() {} }; },
      onDidChangeConfiguration: (l) => { state.listeners.config.push(l); return { dispose() {} }; },
    },
    commands: {
      registerCommand: (id, cb) => { state.commands.set(id, cb); return { dispose() {} }; },
      executeCommand: async (id, ...args) => { state.executed.push(id); return state.commands.get(id)?.(...args); },
    },
    env: { openExternal: async (uri) => { state.openedExternal.push(uri.toString()); return true; } },
  };

  const context = {
    extensionPath: options.extensionPath,
    subscriptions: [],
    secrets: {
      get: async (k) => state.secrets.get(k),
      store: async (k, v) => { state.secrets.set(k, v); },
      delete: async (k) => { state.secrets.delete(k); },
    },
    globalState: {
      get: (k) => state.globalState.get(k),
      update: async (k, v) => { if (v === undefined) state.globalState.delete(k); else state.globalState.set(k, v); },
    },
  };
  return { vscode, context, state, makeDoc };
}

module.exports = { createMock, makeDoc };
