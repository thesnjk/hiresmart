"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Job = {
  id: string;
  title: string;
  created_at?: string;
};

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";

export default function HistoryPage() {
  const router = useRouter();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string>("");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/jobs`);
        if (!res.ok) throw new Error(`Failed to load jobs (${res.status})`);
        const data = await res.json();
        setJobs(Array.isArray(data) ? data : []);
      } catch (e: any) {
        setErr(e?.message || "Failed to load jobs");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const reopen = (jobId: string) => {
    try {
      window.localStorage.setItem("hiresmart:lastJobId", jobId);
    } catch {}
    router.push("/");
  };

  const fmt = (iso?: string) => {
    if (!iso) return "—";
    try {
      const d = new Date(iso);
      return d.toLocaleString();
    } catch {
      return iso;
    }
  };

  return (
    <div className="max-w-4xl mx-auto py-8">
      <h1 className="text-2xl font-semibold text-gray-900 mb-4">Job History</h1>

      {loading && (
        <div className="rounded-xl border border-gray-200 bg-white p-6">
          Loading…
        </div>
      )}

      {err && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700 mb-4">
          {err}
        </div>
      )}

      {!loading && !err && jobs.length === 0 && (
        <div className="rounded-xl border border-gray-200 bg-white p-6 text-gray-600">
          No jobs yet. Create one on the home page.
        </div>
      )}

      {jobs.length > 0 && (
        <div className="overflow-hidden rounded-2xl shadow">
          <table className="min-w-full bg-white">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-sm font-medium text-gray-700">
                  Title
                </th>
                <th className="px-4 py-3 text-left text-sm font-medium text-gray-700">
                  Created
                </th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {jobs.map((j) => (
                <tr key={j.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">{j.title}</td>
                  <td className="px-4 py-3 text-sm text-gray-600">
                    {fmt(j.created_at)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => reopen(j.id)}
                      className="px-3 py-2 rounded-lg bg-blue-600 text-white text-sm hover:bg-blue-700"
                    >
                      Reopen in Dashboard
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}