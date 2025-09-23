// Centralized API helpers for the Jobs workflow (create job, upload resumes,
// analyze, and export). These functions are used by components like
// UploadForm and ResultsTable.

// --- Auth token utilities -------------------------------------------------
function setToken(token: string) {
  if (typeof document !== "undefined") {
    // Keep a non-HttpOnly cookie so SSR/fetch with credentials can send it
    // Cookie expires in ~30 days
    const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toUTCString();
    document.cookie = `Authorization=${encodeURIComponent(
      token.startsWith("Bearer ") ? token : `Bearer ${token}`
    )}; Path=/; Expires=${expires}; SameSite=Lax`;
  }
  if (typeof localStorage !== "undefined") {
    localStorage.setItem("hs_token", token.startsWith("Bearer ") ? token.slice(7) : token);
  }
}

function clearToken() {
  if (typeof document !== "undefined") {
    document.cookie = "Authorization=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax";
  }
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem("hs_token");
  }
}

// Try to read a JWT from cookies as a fallback (backend may set HttpOnly or regular cookies)
function getTokenFromCookies(): string | null {
  if (typeof document === "undefined") return null;
  try {
    const raw = document.cookie || "";
    // common cookie names we might use
    const names = ["token", "access_token", "Authorization", "authorization"];
    for (const name of names) {
      const m = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
      if (m && m[1]) {
        // If cookie stored as "Bearer abc", strip leading scheme
        const v = decodeURIComponent(m[1]);
        return v.startsWith("Bearer ") ? v.slice(7) : v;
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

function readToken(): string | null {
  try {
    if (typeof window === "undefined") return null;
    return (
      localStorage.getItem("hs_token") ||
      localStorage.getItem("token") || // fallback for older pages
      getTokenFromCookies()
    );
  } catch {
    return null;
  }
}

export type JobOut = {
  id: string;
  title: string;
  description_text: string;
};

export type AnalyzeResponse = {
  job_id: string;
  results: unknown[]; // ResultsTable narrows/reshapes this further
};

const API_BASE = (
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export function getAuthHeader() {
  const token = readToken();
  if (!token) return {};
  // accept either raw token or already prefixed
  const value = token.startsWith("Bearer ") ? token : `Bearer ${token}`;
  return { Authorization: value };
}

function toUrl(path: string) {
  return `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}

type FetchOptions = RequestInit & { headers?: HeadersInit };

// Modified request function to ensure authenticated requests always carry the token.
// If no Authorization header is present in mergedHeaders, it explicitly tries to fetch the token with readToken() and attaches it.
async function request(path: string, options: FetchOptions = {}) {
  const { headers, ...rest } = options;
  const mergedHeaders: HeadersInit = {
    ...(headers || {}),
    ...getAuthHeader(),
  };
  if (!("Authorization" in mergedHeaders)) {
    const token = readToken();
    if (token) {
      mergedHeaders["Authorization"] = token.startsWith("Bearer ") ? token : `Bearer ${token}`;
    }
  }
  const res = await fetch(toUrl(path), {
    ...rest,
    headers: mergedHeaders,
  });
  if (res.status === 401) {
    // bubble up a clear signal for the UI
    console.warn("401 Unauthorized from API", {
      url: toUrl(path),
      status: res.status,
      headers: Object.fromEntries(res.headers.entries()),
      cookies: typeof document !== "undefined" ? document.cookie : "N/A",
    });
    const text = await res.text().catch(() => "");
    const err = new Error(text || "Unauthorized");
    (err as any).status = 401;
    throw err;
  }
  return res;
}

export async function createJob(title: string, jobDescription?: File): Promise<JobOut> {
  const fd = new FormData();
  fd.append("title", title);
  if (jobDescription) fd.append("jd", jobDescription);

  const res = await request("/jobs", {
    method: "POST",
    body: fd,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`createJob failed: ${res.status} ${text}`);
  }
  return (await res.json()) as JobOut;
}

export async function uploadResumes(jobId: string, resumes: File[]): Promise<any> {
  const fd = new FormData();
  resumes.forEach((f) => fd.append("files", f));

  const res = await request(`/resumes/${jobId}`, {
    method: "POST",
    body: fd,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`uploadResumes failed: ${res.status} ${text}`);
  }
  return (await res.json());
}

export async function analyze(jobId: string): Promise<AnalyzeResponse> {
  const res = await request(`/analyze/${jobId}`, {
    method: "POST",
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`analyze failed: ${res.status} ${text}`);
  }
  return (await res.json()) as AnalyzeResponse;
}

export async function exportCSV(jobId: string): Promise<Blob> {
  const res = await request(`/export/${jobId}/csv`, {
    method: "GET",
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`exportCSV failed: ${res.status} ${text}`);
  }
  return await res.blob();
}

export async function exportXLSX(jobId: string): Promise<Blob> {
  const res = await request(`/export/${jobId}/xlsx`, {
    method: "GET",
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`exportXLSX failed: ${res.status} ${text}`);
  }
  return await res.blob();
}


/** =========================
 *  Auth
 *  =========================
 */

type LoginResponseCommon =
  | { access_token: string; token_type?: string }
  | { token: string; token_type?: string }
  | { Authorization: string }
  | Record<string, unknown>;

/**
 * Attempts login against /auth/login and persists any token we can detect.
 * Accepts a flexible response shape:
 *  - { access_token: "...", token_type: "bearer" }
 *  - { token: "..." }
 *  - { Authorization: "Bearer ..." }
 *  - or backend sets a cookie; in that case we keep relying on credentials: "include"
 */
export async function login(email: string, password: string): Promise<LoginResponseCommon> {
  const form = new URLSearchParams();
  form.set("username", email);
  form.set("password", password);
  const res = await fetch(toUrl("/auth/login"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`login failed: ${res.status} ${text}`);
  }
  let data: LoginResponseCommon = {};
  try {
    data = (await res.json()) as LoginResponseCommon;
  } catch {
    // no json is fine if cookie-based auth
    data = {};
  }
  // Try to capture token from common shapes
  const bearer =
    (typeof (data as any).Authorization === "string" && (data as any).Authorization) ||
    (typeof (data as any).access_token === "string" && `Bearer ${(data as any).access_token}`) ||
    (typeof (data as any).token === "string" && `Bearer ${(data as any).token}`) ||
    null;
  if (bearer) {
    setToken(bearer);
  }
  return data;
}

export function logout() {
  clearToken();
}

/** =========================
 *  Billing
 *  =========================
 */

/**
 * Client-friendly wrapper (kept for backwards compatibility with older imports).
 * Use this in Client Components. It just forwards to `fetchBillingUsage`.
 */
export async function fetchBillingUsageClient(init: { token?: string; headers?: HeadersInit } = {}) {
  return fetchBillingUsage(init);
}

export type BillingUsage = {
  plan: string;      // "FREE" | "PRO"
  month_key: string; // e.g. "2025-08"
  used: number;      // resumes analyzed this month
  limit: number;     // monthly limit per plan
};

export async function fetchBillingUsage(init: { token?: string; headers?: HeadersInit } = {}): Promise<BillingUsage> {
  const extraHeaders: HeadersInit = { ...(init.headers || {}) };
  if (init.token) {
    extraHeaders["Authorization"] = init.token.startsWith("Bearer ")
      ? init.token
      : `Bearer ${init.token}`;
  } else if (!extraHeaders["Authorization"] && !extraHeaders["authorization"]) {
    // Add Authorization header from getAuthHeader() as fallback if none provided
    const authHeader = getAuthHeader();
    if (authHeader.Authorization) {
      extraHeaders["Authorization"] = authHeader.Authorization;
    }
  }

  const res = await request("/billing/usage", {
    method: "GET",
    cache: "no-store",
    headers: extraHeaders,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`fetchBillingUsage failed: ${res.status} ${text}`);
  }
  return (await res.json()) as BillingUsage;
}

// Lightweight axios-style helpers for older call-sites that expect api.get()/api.post()
export async function get<T = any>(path: string, init: FetchOptions = {}): Promise<T> {
  const res = await request(path, { method: "GET", ...init });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GET ${path} failed: ${res.status} ${text}`);
  }
  // Try to parse JSON; if it fails, return as text
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return (await res.json()) as T;
  return (await res.text()) as unknown as T;
}

export async function post<T = any>(path: string, body?: any, init: FetchOptions = {}): Promise<T> {
  const res = await request(path, { method: "POST", body, ...init });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`POST ${path} failed: ${res.status} ${text}`);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return (await res.json()) as T;
  return (await res.text()) as unknown as T;
}

export default {
  // HTTP helpers (axios-style)
  get,
  post,
  // Auth
  login,
  logout,
  // Jobs
  createJob,
  uploadResumes,
  analyze,
  exportCSV,
  exportXLSX,
  // Billing
  fetchBillingUsage,
  fetchBillingUsageClient,
};