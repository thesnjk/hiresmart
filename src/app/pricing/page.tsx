import { Suspense } from 'react'
import dynamicImport from 'next/dynamic'

// Force this route to be fully dynamic and never cached
export const dynamic = 'force-dynamic'
export const revalidate = 0
export const fetchCache = 'force-no-store'

// Dynamically import the client component with no SSR to avoid build-time execution
const PricingPageClient = dynamicImport(() => import('./PricingPageClient'), {
  ssr: false,
})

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