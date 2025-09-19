import { Suspense } from 'react'
import PricingPageClient from './PricingPageClient'

// Force this route to be fully dynamic and never cached
export const dynamic = 'force-dynamic'
export const revalidate = 0
export const fetchCache = 'force-no-store'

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
  )
}