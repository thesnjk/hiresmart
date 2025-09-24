

"use client";
import React, { useEffect, useState } from "react";
import { getBillingUsage } from "../lib/api";
import type { BillingUsage } from "../types";

type Props = {
  className?: string;
  title?: string;
};

const StatusPill: React.FC<{ status: BillingUsage["status"] }> = ({ status }) => {
  const color =
    status === "ACTIVE"
      ? "bg-green-100 text-green-800 border-green-200"
      : status === "PAST_DUE"
      ? "bg-yellow-100 text-yellow-800 border-yellow-200"
      : "bg-gray-100 text-gray-800 border-gray-200";

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium border ${color}`}
      title={`Subscription is ${status}`}
    >
      {status}
    </span>
  );
};

function formatDate(dateString?: string | null) {
  if (!dateString) return "—";
  const d = new Date(dateString);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const BillingUsageCard: React.FC<Props> = ({ className = "", title = "Billing Usage" }) => {
  const [data, setData] = useState<BillingUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const usage = await getBillingUsage();
        if (mounted) setData(usage);
      } catch (e: any) {
        console.error("Failed to fetch billing usage", e);
        if (mounted) setError(e?.message || "Failed to load billing usage.");
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  if (loading) {
    return (
      <div className={`rounded-lg border p-4 ${className}`}>
        <h2 className="text-lg font-semibold mb-2">{title}</h2>
        <p className="text-sm text-gray-500">Loading…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`rounded-lg border p-4 ${className}`}>
        <h2 className="text-lg font-semibold mb-2">{title}</h2>
        <p className="text-sm text-red-600">Error: {error}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className={`rounded-lg border p-4 ${className}`}>
        <h2 className="text-lg font-semibold mb-2">{title}</h2>
        <p className="text-sm text-gray-500">No billing data.</p>
      </div>
    );
  }

  const {
    plan,
    status,
    usage_count,
    usage_limit,
    current_period_end,
  } = data;

  const percent =
    typeof usage_count === "number" && typeof usage_limit === "number" && usage_limit > 0
      ? Math.min(100, Math.round((usage_count / usage_limit) * 100))
      : null;

  return (
    <div className={`rounded-lg border p-4 ${className}`}>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <StatusPill status={status} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1">
          <div className="text-sm text-gray-500">Plan</div>
          <div className="font-medium">{plan}</div>
        </div>

        <div className="space-y-1">
          <div className="text-sm text-gray-500">Current Period Ends</div>
          <div className="font-medium">{formatDate(current_period_end)}</div>
        </div>

        <div className="space-y-1">
          <div className="text-sm text-gray-500">Usage</div>
          <div className="font-medium">
            {typeof usage_count === "number" ? usage_count : "—"}
            {typeof usage_limit === "number" ? ` / ${usage_limit}` : ""}
          </div>
          {percent !== null && (
            <div className="w-full h-2 bg-gray-200 rounded">
              <div
                className="h-2 rounded bg-blue-500"
                style={{ width: `${percent}%` }}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                role="progressbar"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default BillingUsageCard;