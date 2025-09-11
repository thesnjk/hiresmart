

'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
// If you already have account-specific components, import them here.
// Keeping imports minimal to avoid build-time missing-module errors.
// Example (uncomment if these exist in your repo):
// import BillingUsage from '@/components/Billing/BillingUsage';

/**
 * Client-side inner component so we can safely use client-only hooks
 * like `useSearchParams()` without breaking prerender.
 */
function Inner() {
  const searchParams = useSearchParams();
  const planFromQuery = searchParams.get('plan'); // e.g., after returning from Stripe

  return (
    <div className="mx-auto max-w-5xl p-6">
      <h1 className="text-2xl font-semibold">Your Account</h1>

      {planFromQuery ? (
        <p className="mt-2 text-sm text-gray-500">
          Plan in URL: <span className="font-medium">{planFromQuery}</span>
        </p>
      ) : null}

      {/* 
        Place your existing account UI here. 
        Keep it client-side if it reads from search params or window.
      */}
      <div className="mt-6">
        {/* Example usage section (uncomment if component exists): */}
        {/*
        <BillingUsage />
        */}
      </div>
    </div>
  );
}

/**
 * Exported client component wrapped in Suspense to satisfy
 * Next.js App Router requirement for `useSearchParams()`.
 */
export default function AccountPageClient() {
  return (
    <Suspense fallback={<div className="p-6">Loading account…</div>}>
      <Inner />
    </Suspense>
  );
}