"use client";
import { useMemo, useState, Fragment } from "react";
import ScoreBadge from "@/components/shared/ScoreBadge";

// lightweight toast emitter — pairs with ToastProvider listener
const emitToast = (title: string, variant: "success" | "error" | "info" = "info") => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("hs:toast", { detail: { title, variant } }));
  }
};

type Result = {
  resume_id: string;
  // Prefer candidate_name, but tolerate backend alternates:
  candidate_name?: string;
  candidate?: string;
  name?: string;
  // Prefer rule_based_score, but tolerate rule_score:
  rule_based_score?: number;
  rule_score?: number;
  // LLM score may be missing:
  llm_score?: number | null;
  llm?: number | null;
  // Prefer final_score, but tolerate score:
  final_score?: number;
  score?: number;
  strengths?: string;
  weaknesses?: string;
  suggested_questions?: { question: string; rationale: string }[];
  llm_explanation?: string;
  // allow unknown passthrough keys
  [key: string]: unknown;
};

type SortKey = "candidate" | "final" | "rule" | "llm";

type Props = { results: Result[] };

type Normalized = {
  resume_id: string;
  candidate_name: string;
  rule: number;
  llm: number | null;
  final: number;
  strengths: string;
  weaknesses: string;
  suggested_questions: { question: string; rationale: string }[];
  llm_explanation: string;
};

function clampScore(val: any): number {
  const num = Number(val);
  if (!isFinite(num)) return 0;
  return Math.max(0, Math.min(100, num));
}

function normalize(r: Result): Normalized {
  const candidate =
    (r.candidate_name || r.candidate || r.name || "Unknown").toString();
  const rule = clampScore(r.rule_based_score ?? r.rule_score ?? 0);
  const llmRaw = r.llm_score ?? r.llm;
  const llm = typeof llmRaw === "number" ? clampScore(llmRaw) : null;
  // Prefer final_score/score; if missing, derive a simple blend (favor rule if llm absent)
  const derivedFinal =
    llm === null ? rule : Math.round(0.5 * rule + 0.5 * llm);
  const final = clampScore(r.final_score ?? r.score ?? derivedFinal);
  return {
    resume_id: r.resume_id,
    candidate_name: candidate,
    rule,
    llm,
    final,
    strengths: r.strengths || "—",
    weaknesses: r.weaknesses || "—",
    suggested_questions: Array.isArray(r.suggested_questions) ? r.suggested_questions : [],
    llm_explanation: r.llm_explanation || "—",
  };
}

export default function ResultsTable({ results }: Props) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("final");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const normalized = useMemo(() => (results || []).map(normalize), [results]);

  const sorted = useMemo(() => {
    const copy = [...normalized];
    copy.sort((a, b) => {
      const nameA = (a.candidate_name || "").toLowerCase();
      const nameB = (b.candidate_name || "").toLowerCase();
      let cmp = 0;
      if (sortKey === "candidate") cmp = nameA.localeCompare(nameB);
      if (sortKey === "final") cmp = (a.final || 0) - (b.final || 0);
      if (sortKey === "rule") cmp = (a.rule || 0) - (b.rule || 0);
      if (sortKey === "llm") cmp = (Number(a.llm) || 0) - (Number(b.llm) || 0);
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [normalized, sortKey, sortDir]);

  const exportCSV = () => {
    try {
      const headers = ["Candidate","Rule","LLM","Final","Strengths","Weaknesses"];
      const rows = sorted.map(r => [
        r.candidate_name || "Unknown",
        Math.round(r.rule).toString(),
        typeof r.llm === "number" ? Math.round(r.llm).toString() : "",
        Math.round(r.final).toString(),
        (r.strengths || "").toString().replace(/\r?\n/g, " ").replace(/"/g, '""'),
        (r.weaknesses || "").toString().replace(/\r?\n/g, " ").replace(/"/g, '""'),
      ]);
      const csv = [headers, ...rows]
        .map(cols => cols.map(c => `"${c}"`).join(","))
        .join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const ts = new Date().toISOString().slice(0,19).replace(/[:T]/g, "-");
      a.download = `hiresmart-results-${ts}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      emitToast(`Exported ${rows.length} rows to CSV`, "success");
    } catch (err) {
      console.error("CSV export failed:", err);
      emitToast("Failed to export CSV", "error");
    }
  };

  const headerBtn = (label: string, key: SortKey, alignRight = false) => (
    <button
      type="button"
      onClick={() => {
        if (sortKey === key) setSortDir(sortDir === "asc" ? "desc" : "asc");
        else {
          setSortKey(key);
          setSortDir(key === "candidate" ? "asc" : "desc");
        }
      }}
      className={`flex items-center gap-1 whitespace-nowrap ${alignRight ? "justify-end w-full" : ""}`}
      aria-sort={sortKey === key ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
      title={`Sort by ${label}${sortKey === key ? ` (${sortDir === "asc" ? "ascending" : "descending"})` : ""}`}
    >
      <span className="text-left">{label}</span>
      <span className="text-gray-400 text-xs" aria-hidden>
        {sortKey === key ? (sortDir === "asc" ? "▲" : "▼") : ""}
      </span>
    </button>
  );

  if (!results || results.length === 0) {
    return (
      <div className="mt-6 rounded-2xl border border-dashed border-gray-300 p-8 text-center text-gray-600 bg-white">
        No results yet. Upload a job description and resumes, then click <span className="font-medium">Analyze</span>.
      </div>
    );
  }

  return (
    <div className="mt-6">
      <div className="mb-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-sm text-gray-600">
          <span className="inline-flex items-center rounded-full border border-gray-200 bg-white px-2.5 py-1">{sorted.length} candidate{sorted.length === 1 ? "" : "s"}</span>
          <div className="hidden md:flex items-center gap-2">
            <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5">Rule</span>
            <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5">LLM</span>
            <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5">Final</span>
          </div>
        </div>
        <div className="flex items-center justify-end w-full sm:w-auto">
          <button
            type="button"
            onClick={exportCSV}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
            aria-label="Export results to CSV"
            title="Export results to CSV"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M12 3v12m0 0l-4-4m4 4l4-4" />
              <path d="M4 21h16" />
            </svg>
            Export CSV
          </button>
        </div>
      </div>

      {/* Desktop / tablet table */}
      <div className="hidden md:block">
        <div className="overflow-auto rounded-2xl border border-gray-200 shadow-sm">
          <table className="min-w-full bg-white">
            <thead className="sticky top-0 z-10 bg-gray-50">
              <tr>
                <th className="px-4 py-2 text-sm font-medium text-gray-700">{headerBtn("Candidate", "candidate")}</th>
                <th className="px-4 py-2 text-sm font-medium text-gray-700 text-right">{headerBtn("Rule", "rule", true)}</th>
                <th className="px-4 py-2 text-sm font-medium text-gray-700 text-right">{headerBtn("LLM", "llm", true)}</th>
                <th className="px-4 py-2 text-sm font-medium text-gray-700 text-right">{headerBtn("Final", "final", true)}</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {sorted.map((r) => (
                <Fragment key={r.resume_id}>
                  <tr
                    className="odd:bg-white even:bg-gray-50 hover:bg-gray-100 cursor-pointer"
                    onClick={() => setExpanded(expanded === r.resume_id ? null : r.resume_id)}
                  >
                    <td className="px-4 py-2 align-top whitespace-nowrap">{r.candidate_name || "Unknown"}</td>
                    <td className="px-4 py-2 align-top text-right tabular-nums font-mono whitespace-nowrap">{Math.round(r.rule)}</td>
                    <td className="px-4 py-2 align-top text-right tabular-nums font-mono whitespace-nowrap">{typeof r.llm === "number" ? Math.round(r.llm) : "—"}</td>
                    <td className="px-4 py-2 align-top text-right whitespace-nowrap"><ScoreBadge score={r.final} /></td>
                    <td className="px-4 py-2 align-top text-right">
                      <button
                        className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline"
                        aria-expanded={expanded === r.resume_id}
                        aria-controls={`row-details-${r.resume_id}`}
                        onClick={(e) => { e.stopPropagation(); setExpanded(expanded === r.resume_id ? null : r.resume_id); }}
                        title={expanded === r.resume_id ? "Hide details" : "Show details"}
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={`h-4 w-4 transition-transform ${expanded === r.resume_id ? "rotate-180" : "rotate-0"}`}>
                          <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 10.94l3.71-3.71a.75.75 0 111.06 1.06l-4.24 4.24a.75.75 0 01-1.06 0L5.21 8.29a.75.75 0 01.02-1.08z" clipRule="evenodd" />
                        </svg>
                        {expanded === r.resume_id ? "Hide" : "Details"}
                      </button>
                    </td>
                  </tr>
                  {expanded === r.resume_id && (
                    <tr id={`row-details-${r.resume_id}`}>
                      <td colSpan={5} className="bg-gray-50 px-6 py-4">
                        <div className="grid gap-4 md:grid-cols-3">
                          <div className="md:col-span-1">
                            <h4 className="font-medium mb-1">Strengths</h4>
                            <p className="text-sm whitespace-pre-wrap">{r.strengths || "—"}</p>
                            <h4 className="font-medium mt-4 mb-1">Weaknesses</h4>
                            <p className="text-sm whitespace-pre-wrap">{r.weaknesses || "—"}</p>
                          </div>
                          <div className="md:col-span-2">
                            <h4 className="font-medium mb-2">Suggested Interview Questions</h4>
                            {r.suggested_questions && r.suggested_questions.length > 0 ? (
                              <ul className="list-disc pl-6 space-y-2">
                                {r.suggested_questions.map((q, i) => (
                                  <li key={i}>
                                    <p className="text-sm font-medium">{q.question}</p>
                                    <p className="text-xs text-gray-600">{q.rationale}</p>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-sm text-gray-500 italic">No questions generated.</p>
                            )}
                            <h4 className="font-medium mt-4 mb-1">LLM Explanation</h4>
                            <p className="text-sm text-gray-700">{r.llm_explanation}</p>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {sorted.map((r) => (
          <div key={r.resume_id} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="font-medium">{r.candidate_name || "Unknown"}</div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium tabular-nums font-mono" title="Rule-based score">R {Math.round(r.rule)}</span>
                <span className="inline-flex items-center rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium tabular-nums font-mono" title="LLM score">L {typeof r.llm === "number" ? Math.round(r.llm) : "—"}</span>
                <ScoreBadge score={r.final} />
              </div>
            </div>
            <button
              className="mt-2 inline-flex items-center gap-1 text-sm text-blue-600 hover:underline"
              aria-expanded={expanded === r.resume_id}
              onClick={(e) => { e.stopPropagation(); setExpanded(expanded === r.resume_id ? null : r.resume_id); }}
              title={expanded === r.resume_id ? "Hide details" : "View details"}
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={`h-4 w-4 transition-transform ${expanded === r.resume_id ? "rotate-180" : "rotate-0"}`}>
                <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 10.94l3.71-3.71a.75.75 0 111.06 1.06l-4.24 4.24a.75.75 0 01-1.06 0L5.21 8.29a.75.75 0 01.02-1.08z" clipRule="evenodd" />
              </svg>
              {expanded === r.resume_id ? "Hide details" : "View details"}
            </button>
            {expanded === r.resume_id && (
              <div className="mt-3 grid gap-3">
                <div>
                  <h4 className="font-medium mb-1">Strengths</h4>
                  <p className="text-sm whitespace-pre-wrap">{r.strengths || "—"}</p>
                </div>
                <div>
                  <h4 className="font-medium mb-1">Weaknesses</h4>
                  <p className="text-sm whitespace-pre-wrap">{r.weaknesses || "—"}</p>
                </div>
                <div>
                  <h4 className="font-medium mb-1">Suggested Interview Questions</h4>
                  {r.suggested_questions && r.suggested_questions.length > 0 ? (
                    <ul className="list-disc pl-6 space-y-2">
                      {r.suggested_questions.map((q, i) => (
                        <li key={i}>
                          <p className="text-sm font-medium">{q.question}</p>
                          <p className="text-xs text-gray-600">{q.rationale}</p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-gray-500 italic">No questions generated.</p>
                  )}
                </div>
                <div>
                  <h4 className="font-medium mb-1">LLM Explanation</h4>
                  <p className="text-sm text-gray-700">{r.llm_explanation}</p>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}