/**
 * Install Guard Pro license state for the editor extension.
 * - Verifies keys against Gumroad's /v2/licenses/verify using the fixed product_id.
 * - Persists the key in VS Code SecretStorage (OS keychain), never in settings or plain files.
 * - Keeps Pro active during transient network failures for a bounded grace period.
 */
import {
  verifyGumroadLicense,
  INSTALL_GUARD_GUMROAD_PRODUCT_ID,
  type LicenseVerificationResult,
} from "../../core/dist/index.js";

export const SECRET_LICENSE_KEY = "installGuard.proLicenseKey";
export const STATE_LAST_VALID = "installGuard.proLastValidatedAt";
export const GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

export interface SecretStore {
  get(key: string): Thenable<string | undefined> | Promise<string | undefined>;
  store(key: string, value: string): Thenable<void> | Promise<void>;
  delete(key: string): Thenable<void> | Promise<void>;
}

export interface StateStore {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): Thenable<void> | Promise<void>;
}

export interface LicenseState {
  tier: "free" | "pro";
  status: "none" | "valid" | "invalid" | "offline-grace" | "offline-expired";
  reason?: string;
}

export interface LicenseDeps {
  secrets: SecretStore;
  state: StateStore;
  fetchFn?: typeof fetch;
  now?: () => number;
}

export function isNetworkFailure(res: LicenseVerificationResult): boolean {
  return !res.valid && /^License verification network error/i.test(res.reason ?? "");
}

export async function verifyKey(key: string, fetchFn?: typeof fetch): Promise<LicenseVerificationResult> {
  return verifyGumroadLicense({
    licenseKey: key,
    productId: INSTALL_GUARD_GUMROAD_PRODUCT_ID,
    fetchFn,
    incrementUsesCount: false,
  });
}

/** Restore license state on activation from the stored key. */
export async function restoreLicense(deps: LicenseDeps): Promise<LicenseState> {
  const key = await deps.secrets.get(SECRET_LICENSE_KEY);
  if (!key) return { tier: "free", status: "none" };
  const res = await verifyKey(key, deps.fetchFn);
  const now = (deps.now ?? Date.now)();
  if (res.valid) {
    await deps.state.update(STATE_LAST_VALID, now);
    return { tier: "pro", status: "valid" };
  }
  if (isNetworkFailure(res)) {
    const last = deps.state.get<number>(STATE_LAST_VALID);
    if (typeof last === "number" && now - last <= GRACE_PERIOD_MS) {
      return { tier: "pro", status: "offline-grace", reason: res.reason };
    }
    return { tier: "free", status: "offline-expired", reason: res.reason };
  }
  // Definitively invalid (refunded, chargebacked, unknown key): drop it.
  await deps.secrets.delete(SECRET_LICENSE_KEY);
  await deps.state.update(STATE_LAST_VALID, undefined);
  return { tier: "free", status: "invalid", reason: res.reason };
}

/** Activate a newly entered key. Stores it only when Gumroad confirms it. */
export async function activateLicense(deps: LicenseDeps, rawKey: string): Promise<LicenseState> {
  const key = rawKey.trim();
  const res = await verifyKey(key, deps.fetchFn);
  if (res.valid) {
    await deps.secrets.store(SECRET_LICENSE_KEY, key);
    await deps.state.update(STATE_LAST_VALID, (deps.now ?? Date.now)());
    return { tier: "pro", status: "valid" };
  }
  if (isNetworkFailure(res)) {
    return { tier: "free", status: "offline-expired", reason: res.reason };
  }
  return { tier: "free", status: "invalid", reason: res.reason };
}

export async function deactivateLicense(deps: LicenseDeps): Promise<void> {
  await deps.secrets.delete(SECRET_LICENSE_KEY);
  await deps.state.update(STATE_LAST_VALID, undefined);
}
