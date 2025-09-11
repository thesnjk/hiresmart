

/**
 * Shared frontend types that mirror backend responses.
 * Keep these values in sync with the FastAPI models/enums.
 */

/**
 * Enum from the DB: subscriptionstatus
 * Possible values (enforced in Postgres / SQLAlchemy):
 *   - ACTIVE
 *   - CANCELED
 *   - PAST_DUE
 */
export type SubscriptionStatus = 'ACTIVE' | 'CANCELED' | 'PAST_DUE';

/**
 * Current plan & rate limiting usage for the logged-in user.
 * Example response from GET /billing/usage:
 * {
 *   "plan": "PRO",
 *   "month_key": "2025-08",
 *   "used": 4,
 *   "limit": 5000
 * }
 */
export interface BillingUsage {
  plan: string;      // e.g. "FREE", "PRO" (string to stay forward-compatible)
  month_key: string; // YYYY-MM (server-provided)
  used: number;      // requests used in the month
  limit: number;     // monthly quota/limit
}

/**
 * Subscription record associated with a user.
 * Note: Use `string` for IDs as they are sent as text/UUIDs over HTTP.
 */
export interface Subscription {
  id: string;
  user_id: string;
  plan: string; // keep wide: plans may evolve (e.g. PRO, TEAM, ENTERPRISE)
  stripe_subscription_id: string | null;
  stripe_price_id: string | null;
  status: SubscriptionStatus;
  current_period_end: string | null; // ISO8601 timestamp or null
  created_at: string; // ISO8601 timestamp
}

/**
 * Minimal user surface used on the client (expand as needed).
 */
export interface User {
  id: string; // UUID
  email: string;
}

/**
 * Conventional shape for API errors from FastAPI.
 */
export interface ApiError {
  detail: string;
  status?: number;
}

/**
 * Helper for API call results.
 */
export type Result<T> = { data: T; error: null } | { data: null; error: ApiError };

/**
 * Utility guard to check a Result at call sites without narrowing boilerplate.
 */
export function isOk<T>(r: Result<T>): r is { data: T; error: null } {
  return r.error === null;
}