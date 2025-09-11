/**
 * Centralized billing API client – canonical flat shape
 * Backend returns:
 *   { plan: 'FREE'|'PRO'|string, month_key: 'YYYY-MM', used: number, limit: number }
 */

/**
 * Normalize a token by trimming and removing any leading "Bearer " prefix (case-insensitive).
 */
function normalizeToken(t: string): string {
  if (!t) return t;
  let out = t.trim().replace(/^"+|"+$/g, "");
  // Remove leading "Bearer " if present to avoid "Bearer Bearer ..." duplicates
  out = out.replace(/^Bearer\s+/i, "").trim();
  return out;
}

const API_BASE =
  process.env.NEXT_PUBLIC_BACKEND_URL?.replace(/\/+$/, "") ||
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "") ||
  "http://127.0.0.1:8000";

export type Plan = 'FREE' | 'PRO' | string;

export type BillingUsage = {
  plan: Plan;           // 'FREE' | 'PRO' | ...
  month_key: string;    // 'YYYY-MM'
  used: number;         // resumes analyzed this month
  limit: number;        // monthly limit
};

// --- small helpers ---

const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Try to read a bearer token on the **client**.
 */
function getAccessTokenFromBrowser(): string | undefined {
  if (typeof window === "undefined") return undefined;

  const candidateKeys = [
    "hs_token",
    "access_token",
    "accessToken",
    "token",
    "authToken",
    "jwt",
    "Authorization",
    // some apps save a JSON blob under "auth" or "user" — try to read access_token from it
    "auth",
    "user",
  ];

  // helper to safely read a key from a given storage
  const read = (storage: Storage, key: string): string | undefined => {
    try {
      const raw = storage.getItem(key);
      if (!raw) return undefined;
      // direct token value
      if (!raw.startsWith("{")) return normalizeToken(raw);
      // try JSON and look for common token fields
      const obj = JSON.parse(raw);
      if (obj && typeof obj === "object") {
        const maybe =
          (obj.access_token as string) ||
          (obj.token as string) ||
          (obj.jwt as string) ||
          (obj.Authorization as string);
        if (maybe) return normalizeToken(String(maybe));
      }
      return undefined;
    } catch {
      return undefined;
    }
  };

  for (const key of candidateKeys) {
    const fromLocal = read(localStorage, key);
    if (fromLocal) return fromLocal;
    const fromSession = read(sessionStorage, key);
    if (fromSession) return fromSession;
  }
  return undefined;
}

/**
 * Try to read a bearer token on the **server** (Next.js Server Components/Route Handlers).
 * Uses `next/headers` cookies if available.
 */
function getAccessTokenFromServer(): string | undefined {
  if (typeof window !== "undefined") return undefined;
  try {
    // Dynamically require to avoid bundling issues in non-Next runtimes
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { cookies } = require("next/headers");
    const c = cookies?.();
    const fromCookie =
      c?.get("Authorization")?.value ||
      c?.get("authorization")?.value ||
      c?.get("hs_token")?.value ||
      c?.get("access_token")?.value ||
      c?.get("accessToken")?.value ||
      c?.get("token")?.value ||
      c?.get("authToken")?.value ||
      c?.get("jwt")?.value;
    if (fromCookie) return normalizeToken(fromCookie);
  } catch {
    // noop: next/headers not available (e.g. during unit tests)
  }
  // Fallback: allow an env override for local testing
  if (process.env.API_BEARER_TOKEN) return normalizeToken(process.env.API_BEARER_TOKEN);
  return undefined;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function coerceNumber(n: unknown): number | undefined {
  if (typeof n === "number" && Number.isFinite(n)) return n;
  if (typeof n === "string" && n.trim() !== "") {
    const parsed = Number(n.replace(/[, ]+/g, ""));
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function isFlatUsageShape(v: unknown): v is BillingUsage {
  return (
    isRecord(v) &&
    typeof v.plan === 'string' &&
    typeof v.month_key === 'string' &&
    typeof (v as any).used === 'number' &&
    typeof (v as any).limit === 'number'
  );
}

/**
 * Accepts multiple backend shapes and coerces to the canonical flat BillingUsage.
 *  - Preferred: { plan, month_key, used, limit }
 *  - Legacy nested: { plan, period: { monthKey, used, limit } }
 *  - Legacy analytics: { current_period_start,end, total_requests } -> we map to a synthetic flat object
 */
function coerceBillingUsage(v: unknown): BillingUsage | null {
  if (!isRecord(v)) return null;

  // Preferred canonical flat
  if (isFlatUsageShape(v)) {
    const plan = String(v.plan || 'FREE').toUpperCase();
    return {
      plan,
      month_key: String(v.month_key),
      used: Number((v as any).used),
      limit: Number((v as any).limit),
    };
  }

  // Legacy nested: { period: { monthKey, used, limit }, plan }
  const period = isRecord(v.period) ? (v.period as Record<string, unknown>) : undefined;
  if (period && (period.monthKey || period.month_key)) {
    const used = coerceNumber(period.used);
    const limit = coerceNumber(period.limit);
    const monthKey = (period.month_key as string) || (period.monthKey as string);
    if (typeof monthKey === 'string' && typeof used === 'number' && typeof limit === 'number') {
      const plan = String((v.plan as string) || 'FREE').toUpperCase();
      return { plan, month_key: monthKey, used, limit };
    }
  }

  // Legacy analytics -> degrade gracefully: map totals into a pseudo-usage
  if (
    typeof (v as any).current_period_start === 'string' &&
    typeof (v as any).current_period_end === 'string'
  ) {
    const totalRequests = coerceNumber((v as any).total_requests);
    if (typeof totalRequests === 'number') {
      return {
        plan: 'FREE',
        month_key: (new Date((v as any).current_period_start)).toISOString().slice(0, 7),
        used: totalRequests,
        limit: coerceNumber((v as any).limit) ?? 0,
      };
    }
  }

  return null;
}

export type FetchBillingUsageOptions = {
  timeoutMs?: number;
  signal?: AbortSignal;
  token?: string; // explicit token (good for Server Components)
  withCredentials?: boolean; // set to true if your API auth uses cookies
};

/**
 * Fetch usage for the current billing period from the backend.
 * - Uses an absolute URL so Next.js doesn't try to hit the frontend dev server.
 * - If `token` (param) is not provided, we try browser localStorage or server cookies.
 * - For cookie-based auth, pass `withCredentials: true` and make sure CORS allows credentials.
 */
export async function fetchBillingUsage(
  options?: FetchBillingUsageOptions
): Promise<BillingUsage> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options?.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  try {
    const url = `${API_BASE}/billing/usage`;

    // Prepare headers and authorization
    const headers: Record<string, string> = { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" };
    const token =
      options?.token ?? getAccessTokenFromBrowser() ?? getAccessTokenFromServer();
    if (token) {
      headers["Authorization"] = `Bearer ${normalizeToken(token)}`;
    }

    const res = await fetch(url, {
      method: "GET",
      headers,
      cache: "no-store",
      credentials: (options?.withCredentials ?? true) ? "include" : "same-origin",
      signal: options?.signal ?? controller.signal,
    });

    const text = await res.text().catch(() => "");

    if (!res.ok) {
      // Try to surface JSON error bodies if present
      let details = text;
      try {
        const maybeJson = JSON.parse(text);
        if (isRecord(maybeJson)) {
          const msg =
            (typeof maybeJson.detail === "string" && maybeJson.detail) ||
            (typeof maybeJson.message === "string" && maybeJson.message) ||
            "";
          if (msg) details = msg;
        }
      } catch {
        // ignore JSON parse errors and use raw text
      }
      if (res.status === 401 && !details) {
        details = "Unauthorized. Missing or invalid token.";
      }
      if (res.status === 401 && !headers["Authorization"]) {
        details = (details ? details + " " : "") +
          "No Authorization header was sent. Check where your access token is stored (localStorage/sessionStorage/cookies).";
      }
      throw new Error(`Failed to fetch billing usage: ${res.status} ${details}`.trim());
    }

    // Parse the success body
    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`Billing usage response was not valid JSON`);
    }

    const coerced = coerceBillingUsage(parsed);
    if (!coerced) {
      const keys = isRecord(parsed) ? Object.keys(parsed).join(",") : typeof parsed;
      throw new Error(`Billing usage response did not match expected shape (got keys: ${keys || "none"})`);
    }

    return coerced;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Convenience wrapper for Client Components / browser usage.
 * Alias retained for compatibility with earlier imports that used `fetchBillingUsageClient`.
 */
export async function fetchBillingUsageClient(options?: FetchBillingUsageOptions) {
  return fetchBillingUsage({
    withCredentials: true,
    ...options,
  });
}

export async function createCheckoutSession(options?: { token?: string }) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  const token = options?.token ?? getAccessTokenFromBrowser() ?? getAccessTokenFromServer();
  if (token) headers['Authorization'] = `Bearer ${normalizeToken(token)}`;

  const res = await fetch(`${API_BASE}/billing/create-checkout-session`, {
    method: 'POST',
    headers,
    credentials: 'include',
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body?.url) {
    throw new Error(`Failed to create checkout session${body?.error ? `: ${body.error}` : ''}`);
  }
  return body as { url: string };
}

export async function getBillingPortal(options?: { token?: string }) {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = options?.token ?? getAccessTokenFromBrowser() ?? getAccessTokenFromServer();
  if (token) headers['Authorization'] = `Bearer ${normalizeToken(token)}`;

  const res = await fetch(`${API_BASE}/billing/portal`, {
    method: 'GET',
    headers,
    credentials: 'include',
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body?.url) {
    throw new Error(`Failed to load billing portal${body?.error ? `: ${body.error}` : ''}`);
  }
  return body as { url: string };
}

export default {
  fetchBillingUsage,
  fetchBillingUsageClient,
  createCheckoutSession,
  getBillingPortal,
};