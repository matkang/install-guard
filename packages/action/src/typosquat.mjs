import { POPULAR_NPM, POPULAR_PYPI, TYPOSQUAT_ALLOWLIST } from "./popular.mjs";

const POPULAR = {
  npm: new Set(POPULAR_NPM.map((n) => n.toLowerCase())),
  pypi: new Set(POPULAR_PYPI.map((n) => normalizePy(n))),
};

function normalizePy(name) {
  return name.trim().toLowerCase().replace(/[-_.]+/g, "-");
}

/** Optimal string alignment distance (Damerau-Levenshtein, adjacent transpositions). */
export function editDistance(a, b) {
  const al = a.length;
  const bl = b.length;
  if (a === b) return 0;
  if (al === 0) return bl;
  if (bl === 0) return al;
  const dp = Array.from({ length: al + 1 }, () => new Array(bl + 1).fill(0));
  for (let i = 0; i <= al; i++) dp[i][0] = i;
  for (let j = 0; j <= bl; j++) dp[0][j] = j;
  for (let i = 1; i <= al; i++) {
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[al][bl];
}

function stripSeparators(name) {
  return name.replace(/[-_.]/g, "");
}

const HOMOGLYPHS = { "0": "o", "1": "l", "3": "e", "5": "s", "@": "a", "$": "s" };

function dehomoglyph(name) {
  return name.replace(/[0135@$]/g, (ch) => HOMOGLYPHS[ch] || ch);
}

/**
 * Returns a typosquat suspicion for a package name, or null.
 * Conservative by design: well-known packages and an explicit allowlist are never flagged,
 * scoped npm packages are skipped (scope squatting is rare and noisy), and only
 * distance-1 edits, separator swaps, and homoglyph substitutions are considered.
 */
export function detectTyposquat(ecosystem, rawName) {
  const eco = ecosystem === "pypi" ? "pypi" : "npm";
  let name = String(rawName || "").trim().toLowerCase();
  if (!name) return null;
  if (eco === "pypi") name = normalizePy(name);
  if (name.startsWith("@")) return null;
  if (name.length < 4) return null;

  const popular = POPULAR[eco];
  if (popular.has(name)) return null;
  if (TYPOSQUAT_ALLOWLIST.has(name)) return null;

  const stripped = stripSeparators(name);
  const homo = dehomoglyph(name);

  let best = null;
  for (const candidate of popular) {
    if (candidate.startsWith("@")) continue;
    if (candidate.length < 4) continue;
    if (Math.abs(candidate.length - name.length) > 2) continue;

    let reason = null;
    let distance = editDistance(name, candidate);

    if (stripped !== name || stripSeparators(candidate) !== candidate) {
      if (stripped === stripSeparators(candidate) && name !== candidate) {
        reason = "separator substitution";
        distance = Math.min(distance, 1);
      }
    }
    if (!reason && homo !== name && (homo === candidate || stripSeparators(homo) === stripSeparators(candidate))) {
      reason = "homoglyph substitution";
      distance = Math.min(distance, 1);
    }
    if (!reason && distance === 1 && Math.min(name.length, candidate.length) >= 5) {
      reason = "edit distance 1";
    }
    // Single trailing/leading character added to a popular name (e.g. "requestss", "python-requests")
    if (!reason && distance === 1 && name.length >= 5) {
      reason = "edit distance 1";
    }

    if (!reason) continue;
    if (!best || distance < best.distance || (distance === best.distance && candidate.length > best.target.length)) {
      best = { target: candidate, distance, reason };
    }
  }

  if (!best) return null;
  // Prefix/suffix impersonation such as "python-dateutil" vs "dateutil" is common and legitimate
  // when the extra token is a known ecosystem prefix; keep only close edits.
  return best;
}
