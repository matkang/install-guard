import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const CLI_BIN = new URL("../packages/cli/bin/install-guard.js", import.meta.url).pathname;
const WORKER_URL = "https://install-guard-mcp.minjae-nova.workers.dev";

function runCli(args) {
  try {
    const stdout = execFileSync(process.execPath, [CLI_BIN, ...args], { encoding: "utf8" });
    return { code: 0, stdout, stderr: "" };
  } catch (err) {
    return {
      code: err.status ?? 1,
      stdout: String(err.stdout || ""),
      stderr: String(err.stderr || ""),
    };
  }
}

test("CLI check, feed, and scan exit codes work end-to-end", () => {
  const feed = runCli(["feed", "--limit", "3", "--format", "json"]);
  assert.equal(feed.code, 0);
  const feedJson = JSON.parse(feed.stdout);
  assert.equal(feedJson.count, 3);
  assert.ok(feedJson.items[0].id.startsWith("MAL-"));

  // Known malicious npm package -> exit 1
  const malCheck = runCli(["check", "npm", "@zervonexdev/baileys", "--format", "json"]);
  assert.equal(malCheck.code, 1);
  assert.equal(JSON.parse(malCheck.stdout).safe, false);

  // Clean nonexistent/safe package -> exit 0
  const cleanCheck = runCli(["check", "npm", "chalk", "5.4.1", "--format", "json"]);
  assert.equal(cleanCheck.code, 0);
  assert.equal(JSON.parse(cleanCheck.stdout).safe, true);

  // Scan temp directory with malicious package-lock.json -> exit 1 on --fail-on malware, exit 0 on --fail-on none
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ig-cli-test-"));
  try {
    fs.writeFileSync(
      path.join(tmpDir, "package-lock.json"),
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          "": { dependencies: { "@zervonexdev/baileys": "6.0.4" } },
          "node_modules/@zervonexdev/baileys": { version: "6.0.4" },
        },
      })
    );
    const failScan = runCli(["scan", tmpDir, "--format", "json", "--fail-on", "malware"]);
    assert.equal(failScan.code, 1);
    assert.equal(JSON.parse(failScan.stdout).summary.malwareCount, 1);

    const sarifScan = runCli(["scan", tmpDir, "--format", "sarif", "--fail-on", "none"]);
    assert.equal(sarifScan.code, 0);
    assert.equal(JSON.parse(sarifScan.stdout).version, "2.1.0");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("LIVE Cloudflare Worker MCP server passes health, initialize, tools/list, check_package, scan_lockfile, daily_malware_feed", async () => {
  const healthRes = await fetch(`${WORKER_URL}/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.ok(health.index.malwareAdvisories > 200000);

  async function mcpCall(method, params = {}, id = 1) {
    const r = await fetch(`${WORKER_URL}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    assert.equal(r.status, 200);
    return r.json();
  }

  const init = await mcpCall("initialize", { protocolVersion: "2025-03-26" }, 1);
  assert.equal(init.result.serverInfo.name, "install-guard-mcp");

  const list = await mcpCall("tools/list", {}, 2);
  assert.deepEqual(
    list.result.tools.map((t) => t.name),
    ["scan_lockfile", "check_package", "daily_malware_feed"]
  );

  const mal = await mcpCall("tools/call", {
    name: "check_package",
    arguments: { ecosystem: "npm", package: "@zervonexdev/baileys" },
  }, 3);
  assert.equal(mal.result.structuredContent.safe, false);
  assert.equal(mal.result.structuredContent.findings[0].type, "MALWARE");

  const clean = await mcpCall("tools/call", {
    name: "check_package",
    arguments: { ecosystem: "npm", package: "chalk", version: "5.4.1" },
  }, 4);
  assert.equal(clean.result.structuredContent.safe, true);

  const feed = await mcpCall("tools/call", {
    name: "daily_malware_feed",
    arguments: { ecosystem: "pypi", limit: 20 },
  }, 5);
  assert.equal(feed.result.structuredContent.tier, "free");
  assert.equal(feed.result.structuredContent.count, 5); // Free tier cap enforced!

  const scan = await mcpCall("tools/call", {
    name: "scan_lockfile",
    arguments: {
      filename: "package-lock.json",
      content: JSON.stringify({
        lockfileVersion: 3,
        packages: {
          "": { dependencies: { "@zervonexdev/baileys": "6.0.4" } },
          "node_modules/@zervonexdev/baileys": { version: "6.0.4" },
          "node_modules/lodash": { version: "4.17.20" },
        },
      }),
    },
  }, 6);
  assert.equal(scan.result.structuredContent.summary.malwareCount, 1);
  assert.ok(scan.result.structuredContent.summary.hiddenTransitiveFindings >= 1);
});

test("LIVE Cloudflare Worker distinguishes exact hijacked vs clean versions (chalk@5.6.1 MAL vs chalk@5.4.1 SAFE, lodash@4.18.0 SAFE)", async () => {
  async function check(ecosystem, pkg, version) {
    const r = await fetch(`${WORKER_URL}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 99,
        method: "tools/call",
        params: { name: "check_package", arguments: { ecosystem, package: pkg, version } },
      }),
    });
    return (await r.json()).result.structuredContent;
  }

  const badChalk = await check("npm", "chalk", "5.6.1");
  assert.equal(badChalk.safe, false);
  assert.equal(badChalk.findings[0].id, "MAL-2025-46969");

  const goodChalk = await check("npm", "chalk", "5.4.1");
  assert.equal(goodChalk.safe, true);

  const goodLodash = await check("npm", "lodash", "4.18.0");
  assert.equal(goodLodash.safe, true);
});
