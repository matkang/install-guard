import test from "node:test";
import assert from "node:assert/strict";
import {
  compareSemver,
  matchesSemverOsvRange,
  comparePep440,
  matchesPep440OsvRange,
} from "../packages/core/dist/index.js";

test("Semver 2.0 comparison and OSV ranges", () => {
  assert.ok(compareSemver("1.0.0-alpha.1", "1.0.0-alpha.beta") < 0);
  assert.ok(compareSemver("1.0.0-rc.1", "1.0.0") < 0);
  assert.equal(compareSemver("v2.3.4+build.1", "2.3.4"), 0);
  assert.ok(compareSemver("4.17.20", "4.17.21") < 0);

  assert.equal(matchesSemverOsvRange("4.17.20", ["0", "4.17.21", ""]), true);
  assert.equal(matchesSemverOsvRange("4.17.21", ["0", "4.17.21", ""]), false);
  assert.equal(matchesSemverOsvRange("1.2.3", ["1.0.0", "", "1.2.3"]), true);
  assert.equal(matchesSemverOsvRange("1.2.4", ["1.0.0", "", "1.2.3"]), false);
});

test("PEP 440 comparison and OSV ranges", () => {
  assert.ok(comparePep440("1.0.0.dev1", "1.0.0a1") < 0);
  assert.ok(comparePep440("1.0.0a1", "1.0.0b1") < 0);
  assert.ok(comparePep440("1.0.0rc1", "1.0.0") < 0);
  assert.ok(comparePep440("1.0.0", "1.0.0.post1") < 0);
  assert.ok(comparePep440("1!1.0.0", "9.9.9") > 0);
  assert.equal(comparePep440("2.0", "2.0.0"), 0);

  assert.equal(matchesPep440OsvRange("2.31.0", ["0", "2.32.0", ""]), true);
  assert.equal(matchesPep440OsvRange("2.32.0", ["0", "2.32.0", ""]), false);
  assert.equal(matchesPep440OsvRange("1.5.0rc1", ["1.5.0a1", "1.5.0", ""]), true);
});
