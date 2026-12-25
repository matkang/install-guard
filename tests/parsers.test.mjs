import test from "node:test";
import assert from "node:assert/strict";
import {
  parsePackageLock,
  parsePnpmLock,
  parseYarnLock,
  parseRequirementsTxt,
  parsePoetryLock,
  parseUvLock,
  detectLockfileType,
} from "../packages/core/dist/index.js";

test("detectLockfileType recognizes all 6 lockfiles + package.json", () => {
  assert.equal(detectLockfileType("package-lock.json"), "package-lock.json");
  assert.equal(detectLockfileType("sub/pnpm-lock.yaml"), "pnpm-lock.yaml");
  assert.equal(detectLockfileType("yarn.lock"), "yarn.lock");
  assert.equal(detectLockfileType("requirements.txt"), "requirements.txt");
  assert.equal(detectLockfileType("requirements-dev.txt"), "requirements.txt");
  assert.equal(detectLockfileType("poetry.lock"), "poetry.lock");
  assert.equal(detectLockfileType("uv.lock"), "uv.lock");
  assert.equal(detectLockfileType("package.json"), "package.json");
  assert.equal(detectLockfileType("README.md"), null);
});

test("parsePackageLock v3 classifies direct vs transitive and captures lines", () => {
  const lock = JSON.stringify({
    name: "app",
    lockfileVersion: 3,
    packages: {
      "": { dependencies: { express: "^4.19.0" }, devDependencies: { vitest: "^2.0.0" } },
      "node_modules/express": { version: "4.19.2" },
      "node_modules/vitest": { version: "2.1.0", dev: true },
      "node_modules/lodash": { version: "4.17.20" },
      "node_modules/express/node_modules/qs": { version: "6.11.0" },
    },
  }, null, 2);

  const deps = parsePackageLock(lock);
  assert.equal(deps.length, 4);
  const byName = Object.fromEntries(deps.map((d) => [d.name, d]));
  assert.equal(byName.express.direct, true);
  assert.equal(byName.vitest.direct, true);
  assert.equal(byName.lodash.direct, false);
  assert.equal(byName.qs.direct, false);
  assert.ok(byName.lodash.line > 1);
});

test("parsePackageLock v1 handles nested dependencies", () => {
  const lock = JSON.stringify({
    lockfileVersion: 1,
    dependencies: {
      axios: {
        version: "1.6.0",
        dependencies: {
          "follow-redirects": { version: "1.15.2" },
        },
      },
    },
  });
  const deps = parsePackageLock(lock);
  assert.equal(deps.length, 2);
  assert.equal(deps.find((d) => d.name === "axios").direct, true);
  assert.equal(deps.find((d) => d.name === "follow-redirects").direct, false);
});

test("parsePnpmLock v9 handles importers, scoped pkgs, and peer suffixes", () => {
  const yaml = `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      '@babel/core':
        specifier: ^7.24.0
        version: 7.24.5
    devDependencies:
      typescript:
        specifier: ^5.8.0
        version: 5.8.2

packages:
  '@babel/core@7.24.5':
    resolution: {integrity: sha512-abc}
  'lodash@4.17.20(peer@1.0.0)':
    resolution: {integrity: sha512-def}
  typescript@5.8.2:
    resolution: {integrity: sha512-ghi}
`;
  const deps = parsePnpmLock(yaml);
  assert.equal(deps.length, 3);
  const byName = Object.fromEntries(deps.map((d) => [d.name, d]));
  assert.equal(byName["@babel/core"].version, "7.24.5");
  assert.equal(byName["@babel/core"].direct, true);
  assert.equal(byName.typescript.direct, true);
  assert.equal(byName.lodash.version, "4.17.20");
  assert.equal(byName.lodash.direct, false);
});

test("parseYarnLock handles v1 Classic and v2 Berry with package.json direct detection", () => {
  const yarnV1 = `# yarn lockfile v1
"@scope/pkg@^1.0.0":
  version "1.2.3"
  resolved "https://registry.yarnpkg.com/@scope/pkg/-/pkg-1.2.3.tgz"

lodash@^4.17.0:
  version "4.17.20"
`;
  const pkgJson = JSON.stringify({ dependencies: { "@scope/pkg": "^1.0.0" } });
  const depsV1 = parseYarnLock(yarnV1, "yarn.lock", pkgJson);
  assert.equal(depsV1.length, 2);
  assert.equal(depsV1.find((d) => d.name === "@scope/pkg").direct, true);
  assert.equal(depsV1.find((d) => d.name === "lodash").direct, false);

  const yarnBerry = `__metadata:
  version: 8

"react@npm:^18.3.0":
  version: 18.3.1
  resolution: "react@npm:18.3.1"

"loose-envify@npm:^1.1.0":
  version: 1.4.0
`;
  const depsBerry = parseYarnLock(yarnBerry, "yarn.lock", JSON.stringify({ dependencies: { react: "^18.3.0" } }));
  assert.equal(depsBerry.length, 2);
  assert.equal(depsBerry.find((d) => d.name === "react").direct, true);
  assert.equal(depsBerry.find((d) => d.name === "loose-envify").direct, false);
});

test("parseRequirementsTxt handles pins, extras, markers, hashes, continuations, normalization", () => {
  const req = `# comment
Django[argon2]==4.2.1 ; python_version >= "3.10" \\
  --hash=sha256:abcdef
-r other.txt
requests>=2.31.0 # inline comment
Flask_Login~=0.6.3
`;
  const deps = parseRequirementsTxt(req);
  assert.equal(deps.length, 3);
  assert.equal(deps[0].normalizedName, "django");
  assert.equal(deps[0].version, "4.2.1");
  assert.equal(deps[1].normalizedName, "requests");
  assert.equal(deps[1].version, "2.31.0");
  assert.equal(deps[2].normalizedName, "flask-login");
  assert.equal(deps[2].version, "0.6.3");
});

test("parsePoetryLock classifies direct vs transitive with and without pyproject.toml", () => {
  const poetry = `[[package]]
name = "fastapi"
version = "0.115.0"

[package.dependencies]
starlette = ">=0.37.2"

[[package]]
name = "starlette"
version = "0.38.6"
`;
  const depsInferred = parsePoetryLock(poetry);
  assert.equal(depsInferred.length, 2);
  assert.equal(depsInferred.find((d) => d.name === "fastapi").direct, true);
  assert.equal(depsInferred.find((d) => d.name === "starlette").direct, false);

  const pyproject = `[tool.poetry.dependencies]
python = "^3.11"
fastapi = "^0.115.0"
`;
  const depsWithToml = parsePoetryLock(poetry, "poetry.lock", pyproject);
  assert.equal(depsWithToml.find((d) => d.name === "fastapi").direct, true);
  assert.equal(depsWithToml.find((d) => d.name === "starlette").direct, false);
});

test("parseUvLock detects virtual root and classifies direct vs transitive", () => {
  const uv = `version = 1

[[package]]
name = "my-service"
version = "0.1.0"
source = { virtual = "." }
dependencies = [
    { name = "httpx" },
]

[[package]]
name = "httpx"
version = "0.27.2"
dependencies = [
    { name = "anyio" },
]

[[package]]
name = "anyio"
version = "4.6.0"
`;
  const deps = parseUvLock(uv);
  assert.equal(deps.length, 2); // virtual root excluded
  assert.equal(deps.find((d) => d.name === "httpx").direct, true);
  assert.equal(deps.find((d) => d.name === "anyio").direct, false);
});
