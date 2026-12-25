import type { LicenseVerificationResult } from "./types.js";
/** Live Gumroad product: Install Guard Pro — https://vortex4844.gumroad.com/l/qpdija */
export declare const INSTALL_GUARD_GUMROAD_PRODUCT_ID = "qWVsAhziDBqQoAi2-Fudmw==";
export declare const INSTALL_GUARD_GUMROAD_PRODUCT_PERMALINK = "qpdija";
export declare const INSTALL_GUARD_CHECKOUT_URL = "https://vortex4844.gumroad.com/l/qpdija";
export interface GumroadVerifyOptions {
    licenseKey: string;
    productId?: string;
    productPermalink?: string;
    /** Optional custom fetch implementation (for testing or Cloudflare Workers) */
    fetchFn?: typeof fetch;
    /** Optional cache store adapter (CLI disk cache or Worker memory cache) */
    cache?: {
        get(key: string): Promise<LicenseVerificationResult | null> | LicenseVerificationResult | null;
        set(key: string, value: LicenseVerificationResult, ttlSeconds: number): Promise<void> | void;
    };
    /** Cache TTL in seconds (default: 86400 = 24h) */
    cacheTtlSeconds?: number;
    incrementUsesCount?: boolean;
}
/**
 * Verifies an Install Guard Pro license key via Gumroad's official /v2/licenses/verify API.
 * Strictly rejects refunded, chargebacked, disputed, cancelled, ended, or failed licenses.
 */
export declare function verifyGumroadLicense(options: GumroadVerifyOptions): Promise<LicenseVerificationResult>;
