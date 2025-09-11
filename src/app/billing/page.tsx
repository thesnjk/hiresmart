'use client';

import React, { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import {
  fetchBillingUsageClient,
  type BillingUsage,
  createCheckoutSession,
  getBillingPortal,
} from '@/lib/api/billing';
import { useRouter } from 'next/navigation';

export default function BillingPage() {
  const [data, setData] = useState<BillingUsage | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<number | null>(null);
  const [hostMismatch, setHostMismatch] = useState<boolean>(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  // Frontend vs backend hostnames (helps detect cookie-domain mismatches)
  const FRONTEND_HOST = typeof window !== 'undefined' ? window.location.hostname : '';
  const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || '';
  const BACKEND_HOST = useMemo(() => {
    try {
      return BACKEND_URL ? new URL(BACKEND_URL).hostname : '';
    } catch {
      return '';
    }
  }, [BACKEND_URL]);

  async function loadUsage() {
    setLoading(true);
    setError(null);
    try {
      const usage = await fetchBillingUsageClient();
      if (process.env.NODE_ENV !== 'production') {
        console.debug('[Billing] usage', usage);
      }
      setData(usage);
    } catch (err: any) {
      const status = err?.status ?? err?.response?.status ?? null;
      setErrorCode(status);
      if (process.env.NODE_ENV !== 'production') {
        console.debug('[Billing] fetchBillingUsageClient failed', {
          status,
          FRONTEND_HOST,
          BACKEND_HOST,
          BACKEND_URL,
          errMessage: err?.message,
        });
      }
      if (status === 401) {
        setError('You are not signed in or your session has expired.');
        const mismatch = Boolean(FRONTEND_HOST) && Boolean(BACKEND_HOST) && FRONTEND_HOST !== BACKEND_HOST;
        setHostMismatch(mismatch);
        if (!mismatch) {
          setTimeout(() => { router.push('/login'); }, 1200);
        }
      } else {
        setError(err?.message || 'Failed to load billing usage');
      }
    } finally {
      setLoading(false);
    }
  }

  async function onUpgrade() {
    try {
      setBusy(true);
      const { url } = await createCheckoutSession();
      window.location.href = url;
    } catch (e: any) {
      setError(e?.message || 'Unable to start checkout.');
    } finally {
      setBusy(false);
    }
  }

  async function onManage() {
    try {
      setBusy(true);
      const { url } = await getBillingPortal();
      window.location.href = url;
    } catch (e: any) {
      setError(e?.message || 'Unable to open billing portal.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') {
      // eslint-disable-next-line no-console
      console.debug('[Billing] Mount', { FRONTEND_HOST, BACKEND_HOST, BACKEND_URL });
    }
    loadUsage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) {
    return (
      <main className="max-w-3xl mx-auto p-6">
        <h1 className="text-2xl font-semibold mb-4">Billing</h1>
        <p>Loading usage…</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="max-w-3xl mx-auto p-6">
        <h1 className="text-2xl font-semibold mb-4">Billing</h1>
        <div className="rounded-md border border-red-300 bg-red-50 p-3 text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
          <p className="mb-2">{error}{errorCode ? ` (HTTP ${errorCode})` : ''}</p>
          <div className="flex items-center gap-2">
            <button
              onClick={loadUsage}
              className="inline-flex items-center rounded-md border px-3 py-1.5 text-sm hover:bg-red-100 dark:hover:bg-red-900/20"
            >
              Try again
            </button>
            {errorCode === 401 && (
              <Link
                href="/login"
                className="inline-flex items-center rounded-md border px-3 py-1.5 text-sm hover:bg-red-100 dark:hover:bg-red-900/20"
              >
                Go to login
              </Link>
            )}
          </div>
        </div>
        {hostMismatch && (
          <div className="mt-3 rounded-md border border-yellow-300 bg-yellow-50 p-3 text-yellow-900 dark:border-yellow-900/50 dark:bg-yellow-950/30 dark:text-yellow-100">
            <p className="font-medium mb-1">Possible cookie-domain mismatch</p>
            <p className="text-sm">
              Your frontend is running on <code>{FRONTEND_HOST}</code> but your backend URL resolves to <code>{BACKEND_HOST}</code>.
            </p>
            <p className="text-xs mt-1">
              Using <code>NEXT_PUBLIC_BACKEND_URL</code>: <code>{BACKEND_URL}</code>
            </p>
            <ul className="list-disc pl-5 text-sm mt-2 space-y-1">
              <li>Use the same hostname for both apps (e.g., set <code>NEXT_PUBLIC_BACKEND_URL=http://localhost:8000</code> if the frontend is on <code>localhost</code>).</li>
              <li>Ensure CORS allows credentials and that you call <code>fetch</code>/<code>axios</code> with credentials enabled (handled in <code>lib/api.ts</code>).</li>
              <li>After changing, log out and in again to refresh cookies.</li>
            </ul>
          </div>
        )}
      </main>
    );
  }

  if (!data) {
    return (
      <main className="max-w-3xl mx-auto p-6">
        <h1 className="text-2xl font-semibold mb-4">Billing</h1>
        <p>No usage available.</p>
      </main>
    );
  }

  const percentUsed = (() => {
    if (!data) return 0;
    const pct = (data.used / Math.max(1, data.limit)) * 100;
    if (pct > 0 && pct < 1) return 1; // ensure tiny usage is visible
    return Math.min(100, Math.round(pct));
  })();

  return (
    <main className="max-w-3xl mx-auto p-6">
      <h1 className="text-2xl font-semibold mb-4">Billing</h1>

      <section className="rounded-lg border p-5 dark:border-slate-800/60 dark:bg-[color:var(--surface)]/95 shadow-card">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-sm text-gray-500 dark:text-slate-400">Plan</div>
            <div className="text-lg font-medium">{data.plan}</div>
          </div>
          <div className="flex items-center gap-2">
            {data.plan === 'FREE' ? (
              <button
                onClick={onUpgrade}
                disabled={busy}
                className="inline-flex items-center rounded-md border px-3 py-1.5 text-sm hover:bg-gray-100 dark:hover:bg-slate-800"
              >
                {busy ? 'Opening…' : 'Upgrade'}
              </button>
            ) : (
              <button
                onClick={onManage}
                disabled={busy}
                className="inline-flex items-center rounded-md border px-3 py-1.5 text-sm hover:bg-gray-100 dark:hover:bg-slate-800"
              >
                {busy ? 'Opening…' : 'Manage billing'}
              </button>
            )}
          </div>
        </div>

        <div className="mb-4 grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <div className="text-sm text-gray-500 dark:text-slate-400">Month</div>
            <div className="text-lg font-medium">{data.month_key}</div>
          </div>
          <div>
            <div className="text-sm text-gray-500 dark:text-slate-400">Used</div>
            <div className="text-lg font-medium">{data.used.toLocaleString()}</div>
          </div>
          <div>
            <div className="text-sm text-gray-500 dark:text-slate-400">Limit</div>
            <div className="text-lg font-medium">{data.limit.toLocaleString()}</div>
          </div>
          <div>
            <div className="text-sm text-gray-500 dark:text-slate-400">Remaining</div>
            <div className="text-lg font-medium">{Math.max(0, data.limit - data.used).toLocaleString()}</div>
          </div>
        </div>

        <div className="mt-2">
          <div className="text-sm text-gray-500 mb-1 dark:text-slate-400">Usage</div>
          <div className="h-3 w-full rounded-full bg-gray-200 overflow-hidden dark:bg-slate-800">
            <div
              className="h-3 bg-blue-600 dark:bg-indigo-500"
              style={{ width: `${percentUsed}%` }}
              aria-label={`Used ${data.used} of ${data.limit} (${percentUsed}%)`}
            />
          </div>
          <div className="mt-1 text-xs text-gray-600 dark:text-slate-400">{percentUsed}% of monthly limit</div>
        </div>
      </section>
    </main>
  );
}