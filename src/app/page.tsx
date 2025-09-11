// Client component and auth redirect logic
'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import UploadForm from '@/components/jobs/UploadForm'; // UploadForm is a Client Component

export default function Page() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [hasToken, setHasToken] = useState(false);

  const onLogout = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('hs_token');
    }
    router.push('/login');
  };

  useEffect(() => {
    // run only on client
    const token =
      typeof window !== 'undefined' ? localStorage.getItem('hs_token') : null;

    if (!token) {
      setHasToken(false);
      router.push('/login');
    } else {
      setHasToken(true);
    }
    setReady(true);
  }, [router]);

  if (!ready) {
    // avoid flashing content before redirect/auth check completes
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-zinc-50 to-white dark:from-zinc-950 dark:to-black">
        <div className="w-full max-w-md rounded-2xl border border-zinc-200/60 bg-white/70 p-6 shadow-sm backdrop-blur-sm dark:border-zinc-800 dark:bg-zinc-900/60">
          <div className="flex items-center gap-3">
            <div
              className="h-3 w-3 animate-pulse rounded-full bg-blue-600"
              aria-hidden="true"
            />
            <p className="text-sm text-zinc-600 dark:text-zinc-300">
              Checking your session…
            </p>
          </div>
          <div className="mt-4 h-24 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
          <div className="mt-3 h-3 w-1/2 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />
        </div>
      </div>
    );
  }

  if (!hasToken) {
    // If no token, the router will navigate to /login; render nothing here
    return null;
  }

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="flex items-center justify-between px-6 py-4 border-b border-zinc-200 bg-white/70 backdrop-blur supports-[backdrop-filter]:bg-white/50 dark:border-zinc-800 dark:bg-zinc-900/50">
        <Link href="/" className="text-xl font-semibold hover:underline">
          HireSmart
        </Link>
        <nav className="flex items-center gap-4">
          <Link href="/billing" className="text-sm text-blue-600 hover:underline dark:text-blue-400">
            Billing
          </Link>
          <button
            onClick={onLogout}
            className="text-sm text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100"
            aria-label="Log out"
          >
            Logout
          </button>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl p-6 sm:p-8">
        <h2 className="text-2xl font-semibold tracking-tight mb-2">HireSmart — AI Resume Screening</h2>
        <p className="text-zinc-600 dark:text-zinc-300 mb-6">
          Upload a job description and candidate resumes to get ranked results.
        </p>
        <UploadForm />
      </main>
    </div>
  );
}