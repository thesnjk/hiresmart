'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import api from '@/lib/api'

// Small helper alert component
function Banner({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mt-4 rounded-md border border-green-300 bg-green-50 p-4 text-green-800">
      <p className="font-semibold">{title}</p>
      {children ? <div className="mt-1 text-sm">{children}</div> : null}
    </div>
  )
}

// Types for usage payload (adjust to match your backend if needed)
interface Usage {
  resumes_used?: number
  resumes_limit?: number | null
  billing_status?: string
  plan?: string | null
}

function Inner() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()

  const upgraded = useMemo(() => searchParams.get('upgraded'), [searchParams])
  const planFromQuery = useMemo(() => searchParams.get('plan'), [searchParams])

  const [usage, setUsage] = useState<Usage | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Fetch current billing/usage
  useEffect(() => {
    let cancelled = false
    async function run() {
      setLoading(true)
      setError(null)
      try {
        const res = await api.get('/billing/usage')
        if (!cancelled) setUsage(res)
      } catch (err: any) {
        if (err?.status === 401) {
          // Not logged in – kick to login and then back here
          const params = new URLSearchParams({ next: pathname || '/account' })
          router.push(`/login?${params.toString()}`)
          return
        }
        setError(err?.message || 'Failed to load usage')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [router, pathname])

  // If we arrived from Stripe (e.g. /account?upgraded=1), show a success banner once
  // and then clean the URL to keep things pretty (replaceState keeps you on the page).
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!upgraded) return

    const url = new URL(window.location.href)
    url.searchParams.delete('upgraded')
    // keep other params like ?plan=...
    if (planFromQuery) url.searchParams.set('plan', planFromQuery)
    window.history.replaceState({}, '', url.toString())
  }, [upgraded, planFromQuery])

  return (
    <div className="mx-auto max-w-5xl p-6">
      <h1 className="text-2xl font-semibold">Your Account</h1>

      {upgraded ? (
        <Banner title="Your account has been upgraded!">
          You now have access to the premium features. 🎉
        </Banner>
      ) : null}

      {planFromQuery ? (
        <p className="mt-2 text-sm text-gray-500">
          Plan in URL: <span className="font-medium">{planFromQuery}</span>
        </p>
      ) : null}

      <div className="mt-6 space-y-4">
        {loading ? <div>Loading usage…</div> : null}
        {error ? (
          <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </div>
        ) : null}
        {usage ? (
          <div className="rounded-md border bg-white p-4">
            <p className="text-sm text-gray-600">Billing status: {usage.billing_status || '—'}</p>
            <p className="text-sm text-gray-600">Plan: {usage.plan || '—'}</p>
            <p className="text-sm text-gray-600">
              Resumes used: {usage.resumes_used ?? '—'}
              {usage.resumes_limit !== null && usage.resumes_limit !== undefined
                ? ` / ${usage.resumes_limit}`
                : ''}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  )
}

export default function AccountPageClient() {
  return (
    <Suspense fallback={<div className="p-6">Loading account…</div>}>
      <Inner />
    </Suspense>
  )
}