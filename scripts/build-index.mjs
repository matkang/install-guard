#!/usr/bin/env node
/**
 * Install Guard — Live OSV Malware (MAL-*) & Critical/High CVE Index Builder
 * Streams official OSV GCS public exports (npm/all.zip & PyPI/all.zip) with
 * constant memory (~60 MB) using a native ZIP64-capable Central Directory reader.
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const TMP_DIR = path.join(ROOT, ".tmp-osv");

const SOURCES = [
  { ecosystem: "npm", url: "https://osv-vulnerabilities.storage.googleapis.com/npm/all.zip" },
  { ecosystem: "PyPI", url: "https://osv-vulnerabilities.storage.googleapis.com/PyPI/all.zip" },
];

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

async function downloadFile(url, destPath) {
  console.log(`[osv] Downloading ${url} ...`);
  const res = await fetch(url);
  if (!res.ok || !res.body) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  }
  const out = fs.createWriteStream(destPath);
  await pipeline(res.body, out);
  const stat = fs.statSync(destPath);
  console.log(`[osv] Saved ${path.basename(destPath)} (${(stat.size / 1024 / 1024).toFixed(1)} MB)`);
}

/**
 * Pure-Node ZIP / ZIP64 streaming entry iterator.
 * Reads EOCD + Central Directory, then inflates entries one by one so memory stays flat.
 */
function iterateZipJsonEntries(zipPath, onEntry) {
  const fd = fs.openSync(zipPath, "r");
  try {
    const fileSize = fs.fstatSync(fd).size;
    // Read tail to locate End of Central Directory (EOCD: 0x06054b50)
    const tailLen = Math.min(fileSize, 65557);
    const tail = Buffer.alloc(tailLen);
    fs.readSync(fd, tail, 0, tailLen, fileSize - tailLen);

    let eocdPos = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) {
        eocdPos = i;
        break;
      }
    }
    if (eocdPos === -1) throw new Error("Invalid ZIP: EOCD signature not found");

    let cdCount = tail.readUInt16LE(eocdPos + 10);
    let cdSize = tail.readUInt32LE(eocdPos + 12);
    let cdOffset = tail.readUInt32LE(eocdPos + 16);

    // Handle ZIP64 EOCD locator (0x07064b50) if any field is maxed out
    if (cdCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      const locPos = eocdPos - 20;
      if (locPos >= 0 && tail.readUInt32LE(locPos) === 0x07064b50) {
        const z64Offset = Number(tail.readBigUInt64LE(locPos + 8));
        const z64Buf = Buffer.alloc(56);
        fs.readSync(fd, z64Buf, 0, 56, z64Offset);
        if (z64Buf.readUInt32LE(0) !== 0x06064b50) {
          throw new Error("Invalid ZIP64 EOCD");
        }
        cdCount = Number(z64Buf.readBigUInt64LE(32));
        cdSize = Number(z64Buf.readBigUInt64LE(40));
        cdOffset = Number(z64Buf.readBigUInt64LE(48));
      }
    }

    const cdBuf = Buffer.alloc(cdSize);
    fs.readSync(fd, cdBuf, 0, cdSize, cdOffset);

    let pos = 0;
    const localHeader = Buffer.alloc(30);
    for (let idx = 0; idx < cdCount && pos + 46 <= cdSize; idx++) {
      if (cdBuf.readUInt32LE(pos) !== 0x02014b50) break;
      const method = cdBuf.readUInt16LE(pos + 10);
      let compSize = cdBuf.readUInt32LE(pos + 20);
      let uncompSize = cdBuf.readUInt32LE(pos + 24);
      const nameLen = cdBuf.readUInt16LE(pos + 28);
      const extraLen = cdBuf.readUInt16LE(pos + 30);
      const commentLen = cdBuf.readUInt16LE(pos + 32);
      let localOffset = cdBuf.readUInt32LE(pos + 42);

      const name = cdBuf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");

      // Check ZIP64 extra field if needed
      if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff) {
        let ep = pos + 46 + nameLen;
        const epEnd = ep + extraLen;
        while (ep + 4 <= epEnd) {
          const headerId = cdBuf.readUInt16LE(ep);
          const dataSize = cdBuf.readUInt16LE(ep + 2);
          ep += 4;
          if (headerId === 0x0001) {
            let p = ep;
            if (uncompSize === 0xffffffff && p + 8 <= ep + dataSize) {
              uncompSize = Number(cdBuf.readBigUInt64LE(p));
              p += 8;
            }
            if (compSize === 0xffffffff && p + 8 <= ep + dataSize) {
              compSize = Number(cdBuf.readBigUInt64LE(p));
              p += 8;
            }
            if (localOffset === 0xffffffff && p + 8 <= ep + dataSize) {
              localOffset = Number(cdBuf.readBigUInt64LE(p));
              p += 8;
            }
            break;
          }
          ep += dataSize;
        }
      }

      pos += 46 + nameLen + extraLen + commentLen;

      if (!name.endsWith(".json") || compSize === 0) continue;

      fs.readSync(fd, localHeader, 0, 30, localOffset);
      const lhNameLen = localHeader.readUInt16LE(26);
      const lhExtraLen = localHeader.readUInt16LE(28);
      const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;

      const compBuf = Buffer.allocUnsafe(compSize);
      fs.readSync(fd, compBuf, 0, compSize, dataStart);

      let rawBuf;
      if (method === 0) {
        rawBuf = compBuf;
      } else if (method === 8) {
        rawBuf = zlib.inflateRawSync(compBuf);
      } else {
        continue;
      }

      try {
        const parsed = JSON.parse(rawBuf.toString("utf8"));
        onEntry(parsed);
      } catch {
        // skip malformed entry
      }
    }
  } finally {
    fs.closeSync(fd);
  }
}

function normalizePkgName(ecosystem, name) {
  if (!name) return "";
  if (ecosystem === "PyPI") {
    // PEP 503 normalization
    return name.trim().toLowerCase().replace(/[-_.]+/g, "-");
  }
  return name.trim().toLowerCase();
}

function extractSeverity(osv, isMalware) {
  if (isMalware) return "CRITICAL";
  const dbSev = String(osv.database_specific?.severity || "").toUpperCase();
  if (dbSev === "CRITICAL") return "CRITICAL";
  if (dbSev === "HIGH") return "HIGH";
  if (dbSev === "MODERATE" || dbSev === "MEDIUM" || dbSev === "LOW") return null;

  // Check CVSS vector score if present
  if (Array.isArray(osv.severity)) {
    for (const s of osv.severity) {
      const scoreStr = String(s.score || "");
      const num = parseFloat(scoreStr);
      if (!Number.isNaN(num)) {
        if (num >= 9.0) return "CRITICAL";
        if (num >= 7.0) return "HIGH";
      }
      // Heuristic for CVSS v3 vectors without numeric score: check impact metrics
      if (scoreStr.startsWith("CVSS:3")) {
        if (scoreStr.includes("/C:H/I:H/A:H")) return "CRITICAL";
        if (scoreStr.includes("/C:H/") || scoreStr.includes("/I:H/") || scoreStr.includes("/A:H")) {
          if (scoreStr.includes("AV:N/AC:L/PR:N")) return "HIGH";
        }
      }
    }
  }
  return null;
}

function cleanSummary(osv, isMalware, pkgName) {
  const raw = (osv.summary || osv.details || "").replace(/\s+/g, " ").trim();
  if (!raw) return isMalware ? `Malicious package: ${pkgName}` : `Security advisory ${osv.id}`;
  return raw.length > 160 ? raw.slice(0, 157) + "..." : raw;
}

function shortDate(iso) {
  if (!iso || typeof iso !== "string") return "";
  return iso.slice(0, 10);
}

function processEcosystem(ecosystem, zipPath) {
  const index = Object.create(null); // normalizedPkg -> CompactAdvisory[]
  const malFeed = [];
  let totalScanned = 0;
  let withdrawnSkipped = 0;
  let malCount = 0;
  let cveCount = 0;
  let criticalCount = 0;
  let highCount = 0;

  iterateZipJsonEntries(zipPath, (osv) => {
    totalScanned++;
    if (osv.withdrawn) {
      withdrawnSkipped++;
      return;
    }
    const id = String(osv.id || "");
    const isMalware = id.startsWith("MAL-");
    const sev = extractSeverity(osv, isMalware);
    if (!sev) return;

    const affectedList = Array.isArray(osv.affected) ? osv.affected : [];
    const cveAlias = Array.isArray(osv.aliases)
      ? osv.aliases.find((a) => typeof a === "string" && a.startsWith("CVE-")) || ""
      : "";
    const pub = shortDate(osv.published || osv.modified);
    const mod = shortDate(osv.modified || osv.published);

    let matchedAny = false;
    for (const aff of affectedList) {
      const pkg = aff.package;
      if (!pkg || pkg.ecosystem !== ecosystem || !pkg.name) continue;
      const normName = normalizePkgName(ecosystem, pkg.name);
      if (!normName) continue;

      const ranges = [];
      if (Array.isArray(aff.ranges)) {
        for (const r of aff.ranges) {
          if (!Array.isArray(r.events)) continue;
          let intro = "";
          let fixed = "";
          let lastAff = "";
          for (const ev of r.events) {
            if (ev.introduced !== undefined) {
              if (intro || fixed || lastAff) {
                ranges.push([intro, fixed, lastAff]);
                intro = "";
                fixed = "";
                lastAff = "";
              }
              intro = String(ev.introduced);
            } else if (ev.fixed !== undefined) {
              fixed = String(ev.fixed);
              ranges.push([intro || "0", fixed, ""]);
              intro = "";
              fixed = "";
            } else if (ev.last_affected !== undefined) {
              lastAff = String(ev.last_affected);
              ranges.push([intro || "0", "", lastAff]);
              intro = "";
              lastAff = "";
            }
          }
          if (intro) {
            ranges.push([intro, "", ""]);
          }
        }
      }

      const versions = Array.isArray(aff.versions) && aff.versions.length > 0 && aff.versions.length <= 40
        ? aff.versions.map(String)
        : undefined;

      // For malware with no explicit range/version, treat as all versions affected
      if (isMalware && ranges.length === 0 && !versions) {
        ranges.push(["0", "", ""]);
      }
      // For CVEs, require at least a range or explicit version list so we don't false-positive
      if (!isMalware && ranges.length === 0 && !versions) {
        continue;
      }

      const rec = {
        id,
        t: isMalware ? "M" : "V", // M = Malware, V = Vulnerability (CVE/GHSA)
        s: sev === "CRITICAL" ? "C" : "H",
        d: cleanSummary(osv, isMalware, pkg.name),
        p: pub,
      };
      if (mod && mod !== pub) rec.m = mod;
      if (cveAlias) rec.a = cveAlias;
      if (ranges.length > 0) rec.r = ranges;
      if (versions) rec.v = versions;

      if (!index[normName]) index[normName] = [];
      // Deduplicate by advisory id per package
      if (!index[normName].some((x) => x.id === id)) {
        index[normName].push(rec);
        matchedAny = true;
      }

      if (isMalware) {
        malFeed.push({
          id,
          ecosystem: ecosystem === "PyPI" ? "pypi" : "npm",
          package: pkg.name,
          summary: rec.d,
          published: pub,
          modified: mod,
          url: `https://osv.dev/vulnerability/${id}`,
        });
      }
    }

    if (matchedAny) {
      if (isMalware) malCount++;
      else cveCount++;
      if (sev === "CRITICAL") criticalCount++;
      else highCount++;
    }
  });

  // Sort malFeed newest first
  malFeed.sort((a, b) => (b.published || "").localeCompare(a.published || "") || b.id.localeCompare(a.id));

  return {
    index,
    malFeed,
    stats: {
      ecosystem,
      totalScanned,
      withdrawnSkipped,
      indexedPackages: Object.keys(index).length,
      malCount,
      cveCount,
      criticalCount,
      highCount,
    },
  };
}

function sha256File(filePath) {
  const h = crypto.createHash("sha256");
  h.update(fs.readFileSync(filePath));
  return h.digest("hex");
}

async function main() {
  const startedAt = Date.now();
  const ecoResults = {};

  for (const src of SOURCES) {
    const zipPath = path.join(TMP_DIR, `${src.ecosystem.toLowerCase()}-all.zip`);
    if (!fs.existsSync(zipPath) || process.env.FORCE_DOWNLOAD === "1") {
      await downloadFile(src.url, zipPath);
    } else {
      console.log(`[osv] Using cached ${zipPath}`);
    }
    console.log(`[osv] Parsing ${src.ecosystem} archive...`);
    const res = processEcosystem(src.ecosystem, zipPath);
    ecoResults[src.ecosystem.toLowerCase()] = res;
    console.log(`[osv] ${src.ecosystem} done:`, JSON.stringify(res.stats));
  }

  // Write full ecosystem indexes
  const npmIndexPath = path.join(DATA_DIR, "npm-index.json");
  const pypiIndexPath = path.join(DATA_DIR, "pypi-index.json");
  fs.writeFileSync(npmIndexPath, JSON.stringify(ecoResults.npm.index));
  fs.writeFileSync(pypiIndexPath, JSON.stringify(ecoResults.pypi.index));

  // Write combined latest malware feed (top 100 npm + top 100 pypi + top 100 combined)
  const combinedFeed = [...ecoResults.npm.malFeed.slice(0, 100), ...ecoResults.pypi.malFeed.slice(0, 100)]
    .sort((a, b) => (b.published || "").localeCompare(a.published || "") || b.id.localeCompare(a.id));

  const feedPath = path.join(DATA_DIR, "feed-latest.json");
  fs.writeFileSync(
    feedPath,
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      npm: ecoResults.npm.malFeed.slice(0, 100),
      pypi: ecoResults.pypi.malFeed.slice(0, 100),
      all: combinedFeed.slice(0, 100),
    })
  );

  // Build metadata with SHA-256 verification hashes
  const npmSize = fs.statSync(npmIndexPath).size;
  const pypiSize = fs.statSync(pypiIndexPath).size;
  const feedSize = fs.statSync(feedPath).size;

  const meta = {
    schemaVersion: 1,
    builtAt: new Date().toISOString(),
    buildDurationMs: Date.now() - startedAt,
    sources: SOURCES.map((s) => s.url),
    totals: {
      scannedAdvisories: ecoResults.npm.stats.totalScanned + ecoResults.pypi.stats.totalScanned,
      indexedPackages: ecoResults.npm.stats.indexedPackages + ecoResults.pypi.stats.indexedPackages,
      malwareAdvisories: ecoResults.npm.stats.malCount + ecoResults.pypi.stats.malCount,
      cveAdvisories: ecoResults.npm.stats.cveCount + ecoResults.pypi.stats.cveCount,
      criticalAdvisories: ecoResults.npm.stats.criticalCount + ecoResults.pypi.stats.criticalCount,
      highAdvisories: ecoResults.npm.stats.highCount + ecoResults.pypi.stats.highCount,
    },
    ecosystems: {
      npm: ecoResults.npm.stats,
      pypi: ecoResults.pypi.stats,
    },
    artifacts: {
      "npm-index.json": { bytes: npmSize, sha256: sha256File(npmIndexPath) },
      "pypi-index.json": { bytes: pypiSize, sha256: sha256File(pypiIndexPath) },
      "feed-latest.json": { bytes: feedSize, sha256: sha256File(feedPath) },
    },
  };

  const metaPath = path.join(DATA_DIR, "index-meta.json");
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));

  // Cleanup temp zips to keep workspace clean
  fs.rmSync(TMP_DIR, { recursive: true, force: true });

  console.log(`\n[osv] Index build complete in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
  console.log(JSON.stringify(meta, null, 2));
}

main().catch((err) => {
  console.error("[osv] Build failed:", err);
  process.exit(1);
});
