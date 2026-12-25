import type { ScanResult } from "../types.js";
/**
 * Formats scan results as valid GitHub Code Scanning SARIF 2.1.0 JSON.
 */
export declare function formatSarif(result: ScanResult, toolVersion?: string): string;
