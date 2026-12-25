/**
 * Production-grade PEP 440 version parser, comparator, and OSV range matcher for PyPI.
 * Implements full PEP 440 precedence:
 *   epoch -> release tuple -> dev < pre (a < b < rc) < final < post
 */

export interface Pep440Parsed {
  epoch: number;
  release: number[];
  pre: [number, number] | null;  // [0=a, 1=b, 2=rc, num]
  post: number | null;
  dev: number | null;
}

const PEP440_RE =
  /^v?(?:(\d+)!)?(\d+(?:\.\d+)*)(?:[-_.]?(a|alpha|b|beta|c|rc|pre|preview)[-_.]?(\d*))?(?:(?:-(\d+))|(?:[-_.]?(post|rev|r)[-_.]?(\d*)))?(?:[-_.]?dev[-_.]?(\d*))?(?:\+([a-zA-Z0-9._-]+))?$/i;

function preRank(tag: string): number {
  const t = tag.toLowerCase();
  if (t === "a" || t === "alpha") return 0;
  if (t === "b" || t === "beta") return 1;
  return 2; // c, rc, pre, preview
}

export function parsePep440(raw: string): Pep440Parsed | null {
  const s = raw.trim();
  const m = PEP440_RE.exec(s);
  if (!m) return null;
  const epoch = m[1] ? Number(m[1]) : 0;
  const release = m[2].split(".").map(Number);
  const pre: [number, number] | null = m[3] ? [preRank(m[3]), m[4] ? Number(m[4]) : 0] : null;
  const post: number | null =
    m[5] !== undefined ? Number(m[5]) : m[6] ? (m[7] ? Number(m[7]) : 0) : null;
  const dev: number | null =
    m[8] !== undefined || /(?:[-_.]?dev\d*)(?:\+|$)/i.test(s) ? (m[8] ? Number(m[8]) : 0) : null;

  return { epoch, release, pre, post, dev };
}

/**
 * Computes a comparable phase tuple after (epoch, release) per PEP 440:
 *   final.devN  -> [-2, N]
 *   pre(t,n).devM -> [-1, t, n, -1, M]
 *   pre(t,n)    -> [-1, t, n, 0, 0]
 *   pre(t,n).postP -> [-1, t, n, 1, P]
 *   final       -> [0, 0]
 *   final.postP.devM -> [1, P, -1, M]
 *   final.postP -> [1, P, 0, 0]
 */
function phaseTuple(v: Pep440Parsed): number[] {
  if (v.pre === null && v.post === null && v.dev !== null) {
    return [-2, v.dev, 0, 0, 0];
  }
  if (v.pre !== null) {
    if (v.dev !== null) return [-1, v.pre[0], v.pre[1], -1, v.dev];
    if (v.post !== null) return [-1, v.pre[0], v.pre[1], 1, v.post];
    return [-1, v.pre[0], v.pre[1], 0, 0];
  }
  if (v.post !== null) {
    if (v.dev !== null) return [1, v.post, -1, v.dev, 0];
    return [1, v.post, 0, 0, 0];
  }
  return [0, 0, 0, 0, 0];
}

export function comparePep440(aStr: string, bStr: string): number {
  const a = parsePep440(aStr);
  const b = parsePep440(bStr);
  if (!a || !b) return aStr.localeCompare(bStr);

  if (a.epoch !== b.epoch) return a.epoch - b.epoch;

  const relLen = Math.max(a.release.length, b.release.length);
  for (let i = 0; i < relLen; i++) {
    const ar = a.release[i] ?? 0;
    const br = b.release[i] ?? 0;
    if (ar !== br) return ar - br;
  }

  const pa = phaseTuple(a);
  const pb = phaseTuple(b);
  for (let i = 0; i < pa.length; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

export function matchesPep440OsvRange(
  version: string,
  range: [string, string, string]
): boolean {
  const [introduced, fixed, lastAffected] = range;
  const parsed = parsePep440(version);
  if (!parsed) {
    return introduced === "0" && !fixed && !lastAffected;
  }
  if (introduced && introduced !== "0") {
    if (comparePep440(version, introduced) < 0) return false;
  }
  if (fixed) {
    if (comparePep440(version, fixed) >= 0) return false;
  }
  if (lastAffected) {
    if (comparePep440(version, lastAffected) > 0) return false;
  }
  return true;
}

export function normalizePyPiName(name: string): string {
  return name.trim().toLowerCase().replace(/[-_.]+/g, "-");
}
