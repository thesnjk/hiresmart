import dynamic from 'next/dynamic';
import { Suspense } from 'react';

// Ensure this route is always rendered dynamically and never statically cached
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

// Load the client-only component (which uses useSearchParams) on the client
const PricingPageClient = dynamic(() => import('./PricingPageClient'), {
  ssr: false,
  loading: () => (
    <div
      className="max-w-5xl mx-auto py-16 px-4 text-center text-sm text-gray-600"
      aria-busy="true"
    >
      Loading pricing…
    </div>
  ),
});

export default function PricingPage() {
  return (
    <Suspense
      fallback={
        <div
          className="max-w-5xl mx-auto py-16 px-4 text-center text-sm text-gray-600"
          aria-busy="true"
        >
          Loading pricing…
        </div>
      }
    >
      <PricingPageClient />
    </Suspense>
  );
}