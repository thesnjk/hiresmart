// Server wrapper for the Account page.
// Render the client component within Suspense to handle useSearchParams.

import { Suspense } from 'react';
import AccountPageClient from './AccountPageClient';

// This page depends on client-side URL params/auth, so don't prerender.
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export default function AccountPage() {
  return (
    <Suspense fallback={<div>Loading account...</div>}>
      <AccountPageClient />
    </Suspense>
  );
}