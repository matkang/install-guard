#!/usr/bin/env node
/**
 * Builds gzipped offline bundles (for npm CLI & VS Code extension)
 * and 1-char prefix KV shards (for Cloudflare Workers KV — 100% coverage at $0/mo).
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const SHARDS_DIR = path.join(DATA_DIR, "kv-shards");

fs.mkdirSync(SHARDS_DIR, { recursive: true });

export function shardKeyForPackage(ecosystem, normalizedName) {
  if (ecosystem === "pypi") return "pypi:all";
  const ch = (normalizedName || "")[0] || "_";
  if (ch === "@") return "npm:@";
  if (ch >= "a" && ch <= "z") return `npm:${ch}`;
  return "npm:_";
}

function main() {
  const npmRaw = fs.readFileSync(path.join(DATA_DIR, "npm-index.json"));
  const pypiRaw = fs.readFileSync(path.join(DATA_DIR, "pypi-index.json"));
  const feedRaw = fs.readFileSync(path.join(DATA_DIR, "feed-latest.json"));
  const metaRaw = fs.readFileSync(path.join(DATA_DIR, "index-meta.json"));

  // 1. Gzipped offline bundles for CLI & VS Code
  const npmGz = zlib.gzipSync(npmRaw, { level: 9 });
  const pypiGz = zlib.gzipSync(pypiRaw, { level: 9 });
  fs.writeFileSync(path.join(DATA_DIR, "npm-index.json.gz"), npmGz);
  fs.writeFileSync(path.join(DATA_DIR, "pypi-index.json.gz"), pypiGz);

  // 2. Prefix KV shards for Cloudflare Workers KV
  const npmIndex = JSON.parse(npmRaw.toString("utf8"));
  const npmBuckets = Object.create(null);
  for (const [pkg, recs] of Object.entries(npmIndex)) {
    const key = shardKeyForPackage("npm", pkg);
    if (!npmBuckets[key]) npmBuckets[key] = Object.create(null);
    npmBuckets[key][pkg] = recs;
  }

  const manifest = [];
  for (const [key, bucket] of Object.entries(npmBuckets)) {
    const json = JSON.stringify(bucket);
    const fname = key.replace(":", "-") + ".json";
    fs.writeFileSync(path.join(SHARDS_DIR, fname), json);
    manifest.push({ key, file: fname, bytes: Buffer.byteLength(json), packages: Object.keys(bucket).length });
  }

  fs.writeFileSync(path.join(SHARDS_DIR, "pypi-all.json"), pypiRaw);
  manifest.push({ key: "pypi:all", file: "pypi-all.json", bytes: pypiRaw.length, packages: Object.keys(JSON.parse(pypiRaw.toString("utf8"))).length });

  fs.writeFileSync(path.join(SHARDS_DIR, "feed-latest.json"), feedRaw);
  manifest.push({ key: "feed:latest", file: "feed-latest.json", bytes: feedRaw.length });

  fs.writeFileSync(path.join(SHARDS_DIR, "index-meta.json"), metaRaw);
  manifest.push({ key: "meta", file: "index-meta.json", bytes: metaRaw.length });

  fs.writeFileSync(path.join(SHARDS_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));

  console.log(`npm-index.json.gz: ${(npmGz.length / 1024 / 1024).toFixed(2)} MB`);
  console.log(`pypi-index.json.gz: ${(pypiGz.length / 1024 / 1024).toFixed(2)} MB`);
  console.log(`KV shards generated: ${manifest.length} keys (max shard: ${(Math.max(...manifest.map(m => m.bytes)) / 1024 / 1024).toFixed(2)} MB)`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
