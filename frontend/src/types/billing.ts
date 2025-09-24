export type Plan = 'FREE' | 'PRO' | 'TEAM' | 'ENTERPRISE';

export interface BillingUsage {
  plan: Plan;
  month_key: string; // e.g. "2025-08"
  used: number;
  limit: number;
}

export interface BillingUsageResponse extends BillingUsage {}

/**
 * Type guard that is intentionally tolerant of minor backend shape differences.
 * It accepts either a flat object:
 *   { plan: 'PRO', month_key: '2025-08', used: 8, limit: 5000 }
 * or a nested "usage" object:
 *   { plan: 'PRO', usage: { month_key: '2025-08', used: 8, limit: 5000 } }
 * and also handles common key variants like camelCase/snake_case.
 */
export function isBillingUsageResponse(input: unknown): input is BillingUsageResponse {
  if (typeof input !== 'object' || !input) return false;

  const obj = input as Record<string, any>;

  // Normalize possible locations/aliases
  const usage =
    obj.usage && typeof obj.usage === 'object'
      ? (obj.usage as Record<string, any>)
      : obj;

  const planRaw = obj.plan ?? obj.tier ?? obj.subscription ?? obj.product;
  const monthKey =
    usage.month_key ??
    usage.monthKey ??
    usage.month ??
    usage.period ??
    usage.current_month;

  const used =
    usage.used ??
    usage.count ??
    usage.usage_count ??
    usage.usage ??
    usage.value;

  const limit =
    usage.limit ??
    usage.quota ??
    usage.max ??
    usage.capacity ??
    usage.allowed;

  const plan =
    typeof planRaw === 'string' ? (planRaw as string).toUpperCase() : undefined;

  const planOk =
    plan === 'FREE' || plan === 'PRO' || plan === 'TEAM' || plan === 'ENTERPRISE';

  // All numeric fields must be finite non-negative numbers
  const numOk = (n: any) =>
    typeof n === 'number' && Number.isFinite(n) && n >= 0;

  return Boolean(planOk && typeof monthKey === 'string' && numOk(used) && numOk(limit));
}

/**
 * Coerces any of the accepted shapes (see above) into a strict BillingUsage object.
 * Returns `null` if the input cannot be coerced.
 */
export function coerceBillingUsageResponse(input: unknown): BillingUsageResponse | null {
  if (!isBillingUsageResponse(input)) return null;

  const obj = input as Record<string, any>;
  const usage =
    obj.usage && typeof obj.usage === 'object'
      ? (obj.usage as Record<string, any>)
      : obj;

  const planRaw = (obj.plan ?? obj.tier ?? obj.subscription ?? obj.product) as string;

  const plan = (planRaw || '').toUpperCase() as Plan;

  const month_key: string =
    usage.month_key ??
    usage.monthKey ??
    usage.month ??
    usage.period ??
    usage.current_month;

  const used: number =
    usage.used ??
    usage.count ??
    usage.usage_count ??
    usage.usage ??
    usage.value;

  const limit: number =
    usage.limit ??
    usage.quota ??
    usage.max ??
    usage.capacity ??
    usage.allowed;

  return { plan, month_key, used, limit };
}