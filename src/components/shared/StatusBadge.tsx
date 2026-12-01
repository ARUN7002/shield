"use client";

import React from "react";
import type { ProvenanceMode, SeverityLevel, SourceStatusState } from "@/types";

const STATUS_STYLES: Record<string, string> = {
  LIVE: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  RECENT: "bg-cyan-500/15 text-cyan-300 border-cyan-500/40",
  HISTORICAL: "bg-amber-500/15 text-amber-300 border-amber-500/40",
  DEMO: "bg-purple-500/15 text-purple-300 border-purple-500/40",
  UNAVAILABLE: "bg-slate-700/60 text-slate-300 border-slate-600",
  API_CREDENTIAL_REQUIRED: "bg-orange-500/15 text-orange-300 border-orange-500/40",
  EXTERNAL_INFERENCE_REQUIRED: "bg-rose-500/15 text-rose-300 border-rose-500/40",
  not_configured: "bg-rose-500/15 text-rose-300 border-rose-500/40",
  missing_credentials: "bg-orange-500/15 text-orange-300 border-orange-500/40",
  connected: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  optional: "bg-cyan-500/15 text-cyan-300 border-cyan-500/40",
  awaiting_approval: "bg-amber-500/15 text-amber-300 border-amber-500/40",
  error: "bg-red-500/15 text-red-300 border-red-500/40",
};

const SEVERITY_STYLES: Record<SeverityLevel, string> = {
  critical: "bg-red-500/20 text-red-300 border-red-500/50",
  high: "bg-orange-500/20 text-orange-300 border-orange-500/50",
  moderate: "bg-amber-500/20 text-amber-300 border-amber-500/50",
  low: "bg-sky-500/20 text-sky-300 border-sky-500/50",
};

export function ProvenanceBadge({
  status,
  className = "",
}: {
  status: SourceStatusState | ProvenanceMode | string;
  className?: string;
}) {
  const style =
    STATUS_STYLES[status] ?? "bg-slate-800 text-slate-300 border-slate-700";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wide ${style} ${className}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          status === "LIVE"
            ? "bg-emerald-400 animate-pulse"
            : status === "RECENT"
              ? "bg-cyan-400"
              : status === "HISTORICAL"
                ? "bg-amber-400"
                : status === "DEMO"
                  ? "bg-purple-400"
                  : "bg-slate-400"
        }`}
      />
      {status}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: SeverityLevel }) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider ${SEVERITY_STYLES[severity]}`}
    >
      {severity}
    </span>
  );
}
