import type { LicenseVerificationResult } from "./types.js";

/** Live Gumroad product: Install Guard Pro — https://vortex4844.gumroad.com/l/qpdija */
export const INSTALL_GUARD_GUMROAD_PRODUCT_ID = "qWVsAhziDBqQoAi2-Fudmw==";
export const INSTALL_GUARD_GUMROAD_PRODUCT_PERMALINK = "qpdija";
export const INSTALL_GUARD_CHECKOUT_URL = "https://vortex4844.gumroad.com/l/qpdija";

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

interface GumroadLicenseResponse {
  success?: boolean;
  message?: string;
  purchase?: {
    email?: string;
    product_id?: string;
    refunded?: boolean;
    chargebacked?: boolean;
    disputed?: boolean;
    dispute_won?: boolean;
    subscription_cancelled_at?: string | null;
    subscription_ended_at?: string | null;
    subscription_failed_at?: string | null;
  };
}

/**
 * Verifies an Install Guard Pro license key via Gumroad's official /v2/licenses/verify API.
 * Strictly rejects refunded, chargebacked, disputed, cancelled, ended, or failed licenses.
 */
export async function verifyGumroadLicense(
  options: GumroadVerifyOptions
): Promise<LicenseVerificationResult> {
  const key = (options.licenseKey || "").trim();
  const checkedAt = new Date().toISOString();

  if (!key || key.length < 8) {
    return {
      valid: false,
      tier: "free",
      reason: "Missing or malformed license key",
      checkedAt,
    };
  }

  const productId = options.productId || "";
  const productPermalink = options.productPermalink || "";
  if (!productId && !productPermalink) {
    return {
      valid: false,
      tier: "free",
      reason: "Gumroad product_id or product_permalink is not configured",
      checkedAt,
    };
  }

  const cacheKey = `gumroad:${productId || productPermalink}:${key}`;
  if (options.cache) {
    const cached = await options.cache.get(cacheKey);
    if (cached) {
      return { ...cached, cached: true };
    }
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const body = new URLSearchParams({
    license_key: key,
    increment_uses_count: options.incrementUsesCount ? "true" : "false",
  });
  if (productId) body.set("product_id", productId);
  else body.set("product_permalink", productPermalink);

  let data: GumroadLicenseResponse;
  try {
    const res = await fetchImpl("https://api.gumroad.com/v2/licenses/verify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    data = (await res.json()) as GumroadLicenseResponse;
    if (!res.ok && !data.message) {
      return {
        valid: false,
        tier: "free",
        reason: `Gumroad API returned HTTP ${res.status}`,
        checkedAt,
      };
    }
  } catch (err) {
    return {
      valid: false,
      tier: "free",
      reason: `License verification network error: ${err instanceof Error ? err.message : String(err)}`,
      checkedAt,
    };
  }

  if (!data.success || !data.purchase) {
    return {
      valid: false,
      tier: "free",
      reason: data.message || "Invalid license key",
      checkedAt,
    };
  }

  const p = data.purchase;
  if (p.refunded) {
    return { valid: false, tier: "free", reason: "License has been refunded", checkedAt };
  }
  if (p.chargebacked) {
    return { valid: false, tier: "free", reason: "License has been chargebacked", checkedAt };
  }
  if (p.disputed && !p.dispute_won) {
    return { valid: false, tier: "free", reason: "License is currently disputed", checkedAt };
  }
  if (p.subscription_ended_at) {
    return { valid: false, tier: "free", reason: "Subscription has ended", checkedAt };
  }
  if (p.subscription_cancelled_at) {
    return { valid: false, tier: "free", reason: "Subscription has been cancelled", checkedAt };
  }
  if (p.subscription_failed_at) {
    return { valid: false, tier: "free", reason: "Subscription payment failed", checkedAt };
  }

  const result: LicenseVerificationResult = {
    valid: true,
    tier: "pro",
    email: p.email,
    productId: p.product_id,
    cached: false,
    checkedAt,
  };

  if (options.cache) {
    await options.cache.set(cacheKey, result, options.cacheTtlSeconds ?? 86400);
  }

  return result;
}
