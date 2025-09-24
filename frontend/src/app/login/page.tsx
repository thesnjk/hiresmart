


'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const API_BASE = (
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://127.0.0.1:8000'
).replace(/\/+$/, '');

function setAuthCookie(token: string, maxAgeSeconds: number = 60 * 60 * 24 * 7) {
  // Set cookies the server can read on subsequent requests.
  // SameSite=Lax allows normal navigation while protecting CSRF on cross-site requests.
  const secure = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
  // Client-side convenience token
  document.cookie = `hs_token=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}`;
  // Server-friendly Authorization cookie (bearer-prefixed) for SSR/route handlers
  document.cookie = `Authorization=${encodeURIComponent(
    token.startsWith('Bearer ') ? token : `Bearer ${token}`
  )}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}`;
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>('');

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password || loading) return;
    setError('');
    setLoading(true);
    try {
      const form = new URLSearchParams();
      form.set('username', email);
      form.set('password', password);
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail || 'Login failed');
      localStorage.setItem('hs_token', data.access_token);
      localStorage.setItem('token', data.access_token); // backward-compat for older helpers
      // Also set a cookie so Server Components / API routes can forward the Authorization header
      setAuthCookie(data.access_token);
      // Use replace so the user can't navigate back to the login page with the back button
      router.replace('/');
    } catch (err: any) {
      setError(err?.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4">
      <div className="w-full max-w-sm bg-white shadow rounded-xl p-6">
        <h1 className="text-2xl font-semibold">Log in</h1>
        <p className="text-sm text-gray-600 mt-1">Access your HireSmart dashboard</p>
        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">Email</label>
            <input
              type="email"
              className="w-full border rounded-lg px-3 py-2"
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Password</label>
            <input
              type="password"
              className="w-full border rounded-lg px-3 py-2"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className={`w-full rounded-lg text-white py-2 ${loading ? 'bg-gray-400' : 'bg-black hover:bg-gray-900'}`}
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="text-sm text-gray-600 mt-4">
          No account? <a href="/signup" className="underline">Create one</a>
        </p>
      </div>
    </div>
  );
}