"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createJob, uploadResumes, analyze, exportCSV, exportXLSX, fetchBillingUsage } from "@/lib/api";
import ResultsTable from "./ResultsTable";

import { useRouter } from "next/navigation";

// Lightweight toast emitter – consumed by a global Toast listener if present
function emitToast(detail: { title?: string; description?: string; variant?: "success"|"error"|"info" } | string) {
  try {
    const d = typeof detail === 'string' ? { title: detail } : detail;
    // Prefer a custom event that a Toast component can listen to
    window.dispatchEvent(new CustomEvent('hs:toast', { detail: d }));
  } catch (_) {}
}

// Best-effort detector for 401s coming from API helpers
function isAuthError(err: any) {
  const msg = String(err?.message ?? "");
  const status = (err as any)?.status ?? (err as any)?.response?.status;
  return status === 401 || msg.includes("401") || msg.toLowerCase().includes("unauthorized");
}

const MAX_FILE_MB = 10; // basic client-side limit per file
const ALLOWED_EXT = new Set([".pdf", ".docx"]);

export default function UploadForm() {
  const [title, setTitle] = useState("");
  const [jd, setJd] = useState<File | null>(null);
  const [resumes, setResumes] = useState<File[]>([]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [results, setResults] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [usage, setUsage] = useState<{ plan: string; month_key: string; used: number; limit: number } | null>(null);
  const [quotaError, setQuotaError] = useState<string>("");
  const [lastAnalyzed, setLastAnalyzed] = useState<Date | null>(null);
  const [jobLastModified, setJobLastModified] = useState<Date | null>(null);
  const [exporting, setExporting] = useState<"csv" | "xlsx" | null>(null);
  const [showPricing, setShowPricing] = useState(false);

  const statusTimeoutRef = useRef<number | null>(null);
  const autoAnalyzeTimeoutRef = useRef<number | null>(null);
  const showTransientStatus = (msg: string, ms: number = 3000) => {
    if (statusTimeoutRef.current) {
      window.clearTimeout(statusTimeoutRef.current);
      statusTimeoutRef.current = null;
    }
    setStatus(msg);
    statusTimeoutRef.current = window.setTimeout(() => {
      setStatus("");
      statusTimeoutRef.current = null;
    }, ms) as unknown as number;
  };

  // Restore last jobId after refresh so exports remain available
  useEffect(() => {
    const last = window.localStorage.getItem("hiresmart:lastJobId");
    if (last) setJobId(last);
  }, []);
  useEffect(() => {
    if (jobId) window.localStorage.setItem("hiresmart:lastJobId", jobId);
  }, [jobId]);

  // Auto-trigger re-analysis if job is marked stale (debounced)
  useEffect(() => {
    const shouldRerun =
      !!jobLastModified &&
      !!lastAnalyzed &&
      jobLastModified > lastAnalyzed &&
      !!jobId &&
      !loading;
    if (!shouldRerun) return;

    // debounce to prevent back-to-back invocations
    if (autoAnalyzeTimeoutRef.current) {
      window.clearTimeout(autoAnalyzeTimeoutRef.current);
      autoAnalyzeTimeoutRef.current = null;
    }
    autoAnalyzeTimeoutRef.current = window.setTimeout(() => {
      if (jobId && !loading) runAnalyze(jobId);
      autoAnalyzeTimeoutRef.current = null;
    }, 600) as unknown as number;

    return () => {
      if (autoAnalyzeTimeoutRef.current) {
        window.clearTimeout(autoAnalyzeTimeoutRef.current);
        autoAnalyzeTimeoutRef.current = null;
      }
    };
  }, [jobLastModified, lastAnalyzed, jobId, loading]);

  useEffect(() => {
    const stored = window.localStorage.getItem("hiresmart:lastAnalyzed");
    if (stored) {
      const d = new Date(stored);
      if (!isNaN(d.getTime())) setLastAnalyzed(d);
    }
  }, []);

  useEffect(() => {
    if (lastAnalyzed) {
      window.localStorage.setItem("hiresmart:lastAnalyzed", lastAnalyzed.toISOString());
    } else {
      window.localStorage.removeItem("hiresmart:lastAnalyzed");
    }
  }, [lastAnalyzed]);

  useEffect(() => {
    return () => {
      if (statusTimeoutRef.current) {
        window.clearTimeout(statusTimeoutRef.current);
        statusTimeoutRef.current = null;
      }
      if (autoAnalyzeTimeoutRef.current) {
        window.clearTimeout(autoAnalyzeTimeoutRef.current);
        autoAnalyzeTimeoutRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const t = window.localStorage.getItem("hs_token");
    setToken(t);
    if (t) {
      fetchBillingUsage({ token: t })
        .then((data) => setUsage(data))
        .catch((e) => {
          console.error("usage fetch failed", e);
          if (isAuthError(e)) {
            setError("Please log in to continue.");
            window.localStorage.removeItem("hs_token");
            setToken(null);
            router.push("/login");
          }
        });
    }
  }, []);

  const canExport = useMemo(() => Boolean(jobId && results.length > 0), [jobId, results.length]);

  const allReady = useMemo(() => {
    if (!title.trim() || !jd || resumes.length === 0) return false;
    if (!token) return false;
    if (usage && usage.used >= usage.limit) return false;
    return true;
  }, [title, jd, resumes, token, usage]);

  function extOf(name: string) {
    const idx = name.lastIndexOf(".");
    return idx >= 0 ? name.slice(idx).toLowerCase() : "";
    }

  const onPickResumes = (files: FileList | null) => {
    setError("");
    if (!files) return;
    const next: File[] = [];
    for (const f of Array.from(files)) {
      const sizeOk = f.size <= MAX_FILE_MB * 1024 * 1024;
      const extOk = ALLOWED_EXT.has(extOf(f.name));
      if (!sizeOk) {
        setError(`"${f.name}" exceeds ${MAX_FILE_MB}MB limit.`);
        continue;
      }
      if (!extOk) {
        setError(`"${f.name}" is not a supported type (pdf/docx).`);
        continue;
      }
      next.push(f);
    }
    setResumes((prev) => [...prev, ...next]);
  };

  const removeResume = (idx: number) => setResumes((prev) => prev.filter((_, i) => i !== idx));

  const runAnalyze = async (existingJobId?: string) => {
    setError("");
    setStatus("Analyzing candidates…");
    const jid = existingJobId || jobId;
    if (!jid) return;
    try {
      const res = await analyze(jid);
      setResults(res.results || []);
      setStatus("Done ✔︎");
      setLastAnalyzed(new Date());
      setJobLastModified(new Date());
      emitToast({ title: 'Analysis complete', description: `${(res.results || []).length} candidate(s) scored`, variant: 'success' });
    } catch (err: any) {
      if (isAuthError(err)) {
        setError("Your session expired. Please log in again.");
        window.localStorage.removeItem("hs_token");
        setToken(null);
        router.push("/login");
        emitToast({ title: 'Please log in', description: 'Your session expired.', variant: 'info' });
        setStatus("");
        return;
      }
      if (typeof err?.message === "string" && err.message.includes("402")) {
        setQuotaError("Monthly limit reached. Please upgrade to continue.");
        setShowPricing(true);
      }
      console.error(err);
      setError(err?.message || "Analyze failed");
      emitToast({ title: 'Analyze failed', description: String(err?.message || 'Please try again.'), variant: 'error' });
      setStatus("");
    }
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allReady || loading) return;

    if (!token) {
      setError('Please log in to analyze.');
      router.push('/login');
      emitToast({ title: 'Please log in', description: 'Your session expired.', variant: 'info' });
      return;
    }
    if (usage && usage.used >= usage.limit) {
      setQuotaError('Monthly limit reached. Please upgrade to continue.');
      setShowPricing(true);
      emitToast({ title: 'Monthly limit reached', description: 'Please upgrade to continue.', variant: 'error' });
      return;
    }

    setError("");
    setLoading(true);
    setResults([]);

    try {
      setStatus("Creating job…"); console.log("STEP 1: createJob");
      const job = await createJob(title.trim(), jd!);
      setJobId(job.id);
      emitToast({ title: 'Job created', description: `“${title.trim()}”`, variant: 'success' });
      setJobLastModified(new Date());

      setStatus("Uploading resumes…"); console.log("STEP 2: uploadResumes");
      await uploadResumes(job.id, resumes);
      emitToast({ title: 'Resumes uploaded', description: `${resumes.length} file(s)`, variant: 'success' });

      console.log("STEP 3: analyze");
      await runAnalyze(job.id);
    } catch (err: any) {
      if (isAuthError(err)) {
        setError("Your session expired. Please log in again.");
        window.localStorage.removeItem("hs_token");
        setToken(null);
        router.push("/login");
        emitToast({ title: 'Please log in', description: 'Your session expired.', variant: 'info' });
      } else {
        console.error(err);
        setError(err?.message || "Something went wrong");
        emitToast({ title: 'Submission failed', description: String(err?.message || 'Something went wrong'), variant: 'error' });
      }
      setStatus("");
    } finally {
      setLoading(false);
    }
  };

  const onReset = () => {
    setTitle("");
    setJd(null);
    setResumes([]);
    setJobId(null);
    setResults([]);
    setStatus("");
    setError("");
    window.localStorage.removeItem("hiresmart:lastJobId");
    window.localStorage.removeItem("hiresmart:lastAnalyzed");
    setLastAnalyzed(null);
    setJobLastModified(null);
    emitToast({ title: 'Form reset', description: 'Cleared current job and results', variant: 'info' });
  };

  const saveBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };
  
  const onExportCSV = async () => {
    if (!jobId) return;
    setExporting("csv");
    setStatus("Exporting CSV…");
    try {
      const blob = await exportCSV(jobId);
      saveBlob(blob, `hiresmart_export_${jobId}.csv`);
      showTransientStatus("Exported CSV ✓");
      emitToast({ title: 'Export ready', description: 'CSV downloaded', variant: 'success' });
      setExporting(null);
    } catch (e: any) {
      console.error(e);
      const msg = e?.message || "Failed to export CSV";
      setError(msg);
      showTransientStatus(msg);
      emitToast({ title: 'Export failed', description: msg, variant: 'error' });
      setExporting(null);
    }
  };
  
  const onExportXLSX = async () => {
    if (!jobId) return;
    setExporting("xlsx");
    setStatus("Exporting Excel…");
    try {
      const blob = await exportXLSX(jobId);
      saveBlob(blob, `hiresmart_export_${jobId}.xlsx`);
      showTransientStatus("Exported Excel ✓");
      emitToast({ title: 'Export ready', description: 'Excel downloaded', variant: 'success' });
    } catch (e: any) {
      console.error(e);
      const msg = e?.message || "Failed to export Excel";
      setError(msg);
      showTransientStatus(msg);
      emitToast({ title: 'Export failed', description: msg, variant: 'error' });
    }
    setExporting(null);
  };

  return (
    <>
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
      {token ? (
        <div className="mb-3 text-sm text-gray-700 dark:text-gray-300 flex items-center justify-between">
          {usage ? (
            <>
              <span>Plan: <b>{usage.plan}</b> • Usage: <b>{usage.used}/{usage.limit}</b> for {usage.month_key}</span>
              {usage.used >= usage.limit && (
                <button type="button" onClick={()=>setShowPricing(true)} className="underline">Upgrade</button>
              )}
            </>
          ) : (
            <span>Loading usage…</span>
          )}
        </div>
      ) : (
        <div className="mb-3 text-sm text-orange-700 bg-orange-50 border border-orange-200 px-3 py-2 rounded dark:text-orange-200 dark:bg-orange-950/40 dark:border-orange-900/50">
          You are not logged in. <button type="button" onClick={()=>router.push('/login')} className="underline">Log in</button> to analyze.
        </div>
      )}
      <form onSubmit={onSubmit} className="space-y-5 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <div>
          <label className="block text-sm font-medium mb-1 text-gray-800 dark:text-gray-100">Job Title</label>
          <input
            value={title}
            onChange={(e)=>setTitle(e.target.value)}
            disabled={loading}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 placeholder-gray-400 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100 dark:placeholder-gray-500 disabled:dark:bg-gray-800"
            placeholder="Senior Backend Engineer"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-1 text-gray-800 dark:text-gray-100">Job Description (PDF/DOCX)</label>
          <input
            type="file"
            accept=".pdf,.docx"
            onChange={(e)=>setJd(e.target.files?.[0] || null)}
            disabled={loading}
            className="block text-gray-900 disabled:opacity-70 dark:text-gray-100"
          />
          {jd && (
            <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">Selected: <code>{jd.name}</code></p>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium mb-1 text-gray-800 dark:text-gray-100">Resumes (PDF/DOCX, multiple)</label>
          <input
            type="file"
            multiple
            accept=".pdf,.docx"
            onChange={(e)=>onPickResumes(e.target.files)}
            disabled={loading}
            className="block text-gray-900 disabled:opacity-70 dark:text-gray-100"
          />
          {resumes.length > 0 && (
            <div className="mt-2 space-y-1">
              <div className="flex items-center justify-between text-xs text-gray-600 dark:text-gray-400">
                <span>{resumes.length} file(s) selected</span>
                <button type="button" className="underline" onClick={()=>setResumes([])}>Clear resumes</button>
              </div>
              <ul className="text-sm divide-y divide-gray-200 rounded-md border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
                {resumes.map((f, i) => (
                  <li key={i} className="flex items-center justify-between px-3 py-1">
                    <span className="truncate pr-2">{f.name}</span>
                    <button type="button" onClick={()=>removeResume(i)} className="text-red-600 dark:text-red-400 text-xs hover:underline">Remove</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button
            disabled={!allReady || loading}
            title={!token ? 'Log in to analyze' : (usage && usage.used >= usage.limit ? 'Monthly limit reached' : '')}
            className={`px-4 py-2 rounded-lg text-white ${allReady && !loading ? "bg-blue-600 hover:bg-blue-700" : "bg-gray-400 cursor-not-allowed"}`}
          >
            {loading ? (
              <span className="flex items-center gap-2">
                <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
                </svg>
                Working…
              </span>
            ) : (usage && usage.used >= usage.limit ? "Upgrade to Analyze" : "Analyze")}
          </button>
          {jobId && (
            <button
              type="button"
              onClick={()=> runAnalyze(jobId)}
              disabled={loading}
              className="px-3 py-2 rounded-lg border text-sm disabled:opacity-60"
            >
              {loading ? (
                <span className="flex items-center gap-2">
                  <svg className="animate-spin h-3 w-3 text-gray-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
                  </svg>
                  Re-running…
                </span>
              ) : "Re-run Analysis"}
            </button>
          )}
          <span className="text-sm text-gray-600 dark:text-gray-400">{status}</span>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {quotaError && <p className="text-sm text-red-600">{quotaError}</p>}

        {jobId && (
          <div className="pt-2 text-xs text-gray-500 dark:text-gray-400">Job ID: <code>{jobId}</code></div>
        )}
      </form>

      {jobId && (
        <div className="mt-4 flex gap-3">
          <button
            onClick={onExportCSV}
            disabled={!canExport || loading || exporting !== null}
            aria-disabled={!canExport || loading || exporting !== null}
            title={!jobId ? 'Create a job first' : (results.length === 0 ? 'Run analysis to generate results' : '')}
            className={`px-3 py-2 rounded-lg text-white ${(!canExport || loading || exporting !== null) ? "bg-gray-500 cursor-not-allowed opacity-60" : "bg-gray-800 hover:bg-gray-900 dark:hover:bg-black"}`}
          >
            {exporting === "csv" ? (
              <span className="flex items-center gap-2">
                <svg className="animate-spin h-3 w-3 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
                </svg>
                Exporting…
              </span>
            ) : "Export CSV"}
          </button>
          <button
            onClick={onExportXLSX}
            disabled={!canExport || loading || exporting !== null}
            aria-disabled={!canExport || loading || exporting !== null}
            title={!jobId ? 'Create a job first' : (results.length === 0 ? 'Run analysis to generate results' : '')}
            className={`px-3 py-2 rounded-lg text-white ${(!canExport || loading || exporting !== null) ? "bg-gray-500 cursor-not-allowed opacity-60" : "bg-gray-800 hover:bg-gray-900 dark:hover:bg-black"}`}
          >
            {exporting === "xlsx" ? (
              <span className="flex items-center gap-2">
                <svg className="animate-spin h-3 w-3 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
                </svg>
                Exporting…
              </span>
            ) : "Export Excel"}
          </button>
          <button onClick={onReset} className="px-3 py-2 rounded-lg border">Reset</button>
        </div>
      )}
      {lastAnalyzed && (
        <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          Last analyzed at {lastAnalyzed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>
      )}

      {results.length > 0 && (
        <div className="mt-6">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">Results</h2>
            {lastAnalyzed && (
              <span className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-2">
                <span>
                  Last analyzed at {lastAnalyzed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {jobLastModified && lastAnalyzed && jobLastModified > lastAnalyzed && !loading && (
                    <em className="ml-2 text-orange-600">(stale)</em>
                  )}
                </span>
                {loading && (
                  <span className="text-blue-600 dark:text-blue-400 flex items-center gap-1">
                    <svg className="animate-spin h-3 w-3 text-blue-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
                    </svg>
                    Refreshing…
                  </span>
                )}
              </span>
            )}
          </div>
          <ResultsTable results={results} />
        </div>
      )}
    </div>
    {showPricing && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
        role="dialog"
        aria-modal="true"
        aria-label="Pricing"
      >
        <div className="w-full max-w-md rounded-xl border border-gray-200 bg-white p-5 shadow-xl dark:border-gray-800 dark:bg-gray-900">
          <div className="flex items-start justify-between">
            <h3 className="text-lg font-semibold text-gray-800">Upgrade to keep analyzing</h3>
            <button
              className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
              onClick={()=>setShowPricing(false)}
              aria-label="Close"
            >
              ✕
            </button>
          </div>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
            You&apos;ve reached your monthly analysis limit{usage ? ` (${usage.used}/${usage.limit})` : ""}. Choose a plan to continue.
          </p>
          <div className="mt-4 grid gap-3">
            <div className="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium">PRO</div>
                  <div className="text-xs text-gray-500 dark:text-gray-400">Higher limits • Priority queue</div>
                </div>
                <button
                  onClick={()=>router.push('/pricing')}
                  className="px-3 py-1.5 rounded-md bg-blue-600 text-white text-sm hover:bg-blue-700"
                >
                  View pricing
                </button>
              </div>
            </div>
            <button
              onClick={()=>setShowPricing(false)}
              className="px-3 py-2 rounded-md border text-sm dark:border-gray-700"
            >
              Not now
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}