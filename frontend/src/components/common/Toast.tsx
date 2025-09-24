

"use client";
import React, { createContext, useCallback, useContext, useMemo, useState, ReactNode } from "react";

type ToastType = "success" | "error" | "info";
type Toast = { id: number; message: string; type: ToastType };

const ToastContext = createContext<{
  showToast: (message: string, type?: ToastType) => void;
} | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within <ToastProvider>");
  }
  return ctx;
}

function ToastItem({ toast }: { toast: Toast }) {
  const base =
    "px-4 py-2 rounded shadow text-white text-sm border border-black/10";
  const color =
    toast.type === "success"
      ? "bg-green-600"
      : toast.type === "error"
      ? "bg-red-600"
      : "bg-gray-800";
  return (
    <div
      role="status"
      aria-live="polite"
      className={`${base} ${color}`}
    >
      {toast.message}
    </div>
  );
}

/**
 * ToastProvider
 * Wrap your app with this provider (e.g., in app/layout.tsx)
 * and call `const { showToast } = useToast()` anywhere in client components.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback((message: string, type: ToastType = "info") => {
    // Use performance.now() to avoid potential collisions in very fast successions.
    const id = Math.floor(performance.now());
    setToasts((prev) => [...prev, { id, message, type }]);
    // Auto-dismiss after 4s
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const value = useMemo(() => ({ showToast }), [showToast]);

  React.useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { title?: string; description?: string; variant?: ToastType };
      if (detail?.title) {
        showToast(detail.title, detail.variant || "info");
      }
    };
    window.addEventListener("hs:toast", handler);
    return () => window.removeEventListener("hs:toast", handler);
  }, [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Portal-like container (no portal API to avoid extra deps) */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}