'use client';

import { Suspense, useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * Env-driven Stripe price IDs (empty string if undefined).
 * We use these to decide which paid plans are actually "live".
 */
const PRO_PRICE_ID = process.env.NEXT_PUBLIC_STRIPE_PRICE_PRO ?? '';
const TEAM_PRICE_ID = process.env.NEXT_PUBLIC_STRIPE_PRICE_TEAM ?? '';

type Plan = {
  id: 'free' | 'pro' | 'team';
  label: string;
  priceMonthlyUsd: number;
  blurb: string;
  features: string[];
  /** Optional Stripe Price ID for paid tiers (controls visibility) */
  stripePriceId?: string;
};

const ALL_PLANS: Plan[] = [
  {
    id: 'free',
    label: 'Free',
    priceMonthlyUsd: 0,
    blurb: 'Try HireSmart with limited usage.',
    features: ['50 resumes / month', 'Basic matching', 'Community support'],
  },
  {
    id: 'pro',
    label: 'Pro',
    priceMonthlyUsd: 99,
    blurb: 'For solo recruiters and founders.',
    features: ['1,000 resumes / month', 'Advanced scoring', 'Email support'],
    stripePriceId: PRO_PRICE_ID,
  },
  {
    id: 'team',
    label: 'Team',
    priceMonthlyUsd: 249,
    blurb: 'For teams who need scale & collaboration.',
    features: ['10,000 resumes / month', 'Team workspace', 'Priority support'],
    stripePriceId: TEAM_PRICE_ID,
  },
];

/** Simple typed POST helper */
async function postJSON<TReq extends object, TRes>(
  url: string,
  body: TReq,
): Promise<TRes> {
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // Important: never send credentials here unless your API requires cookies.
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`POST ${url} failed: ${resp.status} ${text}`);
  }
  return (await resp.json()) as TRes;
}

function PlanCard({
  plan,
  onSelect,
  loading,
}: {
  plan: Plan;
  onSelect: (plan: Plan) => void;
  loading: boolean;
}) {
  const isPaid = plan.priceMonthlyUsd > 0;
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
      <h3 className="text-xl font-semibold">{plan.label}</h3>
      <p className="mt-1 text-sm text-gray-600">{plan.blurb}</p>
      <div className="mt-4 flex items-baseline gap-1">
        <span className="text-3xl font-bold">
          {isPaid ? `$${plan.priceMonthlyUsd}` : 'Free'}
        </span>
        {isPaid ? <span className="text-sm text-gray-500">/mo</span> : null}
      </div>
      <ul className="mt-4 space-y-2 text-sm text-gray-700">
        {plan.features.map((f) => (
          <li key={f} className="flex items-start gap-2">
            <span aria-hidden>✓</span>
            <span>{f}</span>
          </li>
        ))}
      </ul>
      <button
        className="mt-6 w-full rounded-md bg-black py-2.5 text-white disabled:opacity-60"
        disabled={loading}
        onClick={() => onSelect(plan)}
        aria-label={`Select ${plan.label} plan`}
      >
        {loading ? 'Working…' : isPaid ? 'Upgrade' : 'Start free'}
      </button>
    </div>
  );
}

function Inner(): JSX.Element {
  const searchParams = useSearchParams();
  const fromParam = searchParams.get('from') ?? undefined;

  const [loadingPlan, setLoadingPlan] = useState<Plan['id'] | null>(null);

  /**
   * Only render plans that are "live":
   * - Free is always visible
   * - Paid plans require a non-empty stripePriceId
   */
  const plans = useMemo(() => {
    return ALL_PLANS.filter((p) => p.priceMonthlyUsd === 0 || Boolean(p.stripePriceId));
  }, []);

  const handleSelect = useCallback(async (plan: Plan) => {
    try {
      setLoadingPlan(plan.id);

      if (plan.id === 'free') {
        // Optional: call API to set free tier. For now, just navigate to account.
        window.location.href = '/account';
        return;
      }

      // Paid plan: create a Checkout Session via your Next.js API (which proxies to FastAPI)
      type CreateCheckoutReq = {
        price_id: string;
        success_url?: string;
        cancel_url?: string;
      };
      type CreateCheckoutRes = { url: string };

      if (!plan.stripePriceId) {
        alert('This plan is not available yet.');
        return;
      }

      const successUrl =
        typeof window !== 'undefined'
          ? `${window.location.origin}/account?upgraded=1`
          : undefined;
      const cancelUrl =
        typeof window !== 'undefined'
          ? `${window.location.origin}/pricing?canceled=1`
          : undefined;

      const data = await postJSON<CreateCheckoutReq, CreateCheckoutRes>(
        '/api/billing/create-checkout-session',
        { price_id: plan.stripePriceId, success_url: successUrl, cancel_url: cancelUrl },
      );

      // Redirect to Stripe Checkout
      window.location.href = data.url;
    } catch (err) {
      console.error(err);
      alert((err as Error).message);
    } finally {
      setLoadingPlan(null);
    }
  }, []);

  return (
    <div className="mx-auto max-w-6xl p-6">
      <h1 className="text-3xl font-semibold">Pricing</h1>
      {fromParam ? (
        <p className="mt-2 text-sm text-gray-500">
          Navigated from:&nbsp;
          <span className="font-medium">{fromParam}</span>
        </p>
      ) : null}

      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {plans.map((p) => (
          <PlanCard
            key={p.id}
            plan={p}
            onSelect={handleSelect}
            loading={loadingPlan === p.id}
          />
        ))}
      </div>

      <div className="mt-10 text-sm text-gray-500">
        Have a subscription already?{' '}
        <button
          className="underline underline-offset-2 hover:text-gray-700"
          onClick={async () => {
            try {
              type PortalRes = { url: string };
              const res = await fetch('/api/billing/portal', { method: 'GET' });
              if (!res.ok) throw new Error('Failed to fetch billing portal');
              const { url } = (await res.json()) as PortalRes;
              window.location.href = url;
            } catch (e) {
              console.error(e);
              alert('Could not open billing portal.');
            }
          }}
        >
          Manage billing
        </button>
      </div>
    </div>
  );
}

export default function PricingPageClient(): JSX.Element {
  const fallback: ReactNode = <div className="p-6">Loading pricing…</div>;
  return (
    <Suspense fallback={fallback}>
      <Inner />
    </Suspense>
  );
}