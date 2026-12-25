/**
 * Production-grade PEP 440 version parser, comparator, and OSV range matcher for PyPI.
 * Implements full PEP 440 precedence:
 *   epoch -> release tuple -> dev < pre (a < b < rc) < final < post
 */
export interface Pep440Parsed {
    epoch: number;
    release: number[];
    pre: [number, number] | null;
    post: number | null;
    dev: number | null;
}
export declare function parsePep440(raw: string): Pep440Parsed | null;
export declare function comparePep440(aStr: string, bStr: string): number;
export declare function matchesPep440OsvRange(version: string, range: [string, string, string]): boolean;
export declare function normalizePyPiName(name: string): string;
