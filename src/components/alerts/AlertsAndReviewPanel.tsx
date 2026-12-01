"use client";

import React, { useState } from "react";
import { AlertTriangle, Check, Edit3, ShieldCheck, X } from "lucide-react";
import type { AlertRecord, AlertReviewStatus, ResponseRecommendation } from "@/types";
import { SeverityBadge } from "@/components/shared/StatusBadge";

const ALERT_STATUSES: AlertReviewStatus[] = [
  "New",
  "Under review",
  "Verified",
  "Rejected",
  "Resolved",
];

export function AlertsAndReviewPanel({
  alerts,
  recommendations,
  onRefresh,
}: {
  alerts: AlertRecord[];
  recommendations: ResponseRecommendation[];
  onRefresh: () => void;
}) {
  const [reviewerName, setReviewerName] = useState("TNSDMA Duty Officer");
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleAlertStatusChange = async (
    alertId: string,
    reviewStatus: AlertReviewStatus
  ) => {
    setBusyId(alertId);
    try {
      await fetch(`/api/alerts/${alertId}/review`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reviewStatus,
          reviewerNotes: notesById[alertId],
        }),
      });
      onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleRecommendationReview = async (
    recId: string,
    reviewStatus: "accepted" | "rejected" | "amended"
  ) => {
    setBusyId(recId);
    try {
      await fetch(`/api/recommendations/${recId}/review`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reviewStatus,
          reviewedBy: reviewerName || "Authorised Reviewer",
          amendmentNotes: notesById[recId],
        }),
      });
      onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Deduplicated Alerts */}
      <section className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            Internal Dashboard Alerts (Deduplicated)
          </h2>
          <span className="text-xs font-mono text-slate-400">
            {alerts.length} active alert(s)
          </span>
        </div>

        <div className="space-y-2.5">
          {alerts.map((alert) => (
            <div
              key={alert.id}
              data-testid={`alert-card-${alert.id}`}
              className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 space-y-2 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SeverityBadge severity={alert.severity} />
                  <span className="font-semibold text-white">
                    {alert.detectionType}
                  </span>
                </div>
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-cyan-300">
                  {alert.reviewStatus} (x{alert.occurrenceCount})
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[11px] text-slate-400">
                <span>
                  Coords: {alert.coordinates[1].toFixed(5)},{" "}
                  {alert.coordinates[0].toFixed(5)} ({alert.district})
                </span>
                <span>Source: {alert.source}</span>
                <span>
                  Conf: {(alert.confidence * 100).toFixed(0)}% • {alert.observedAt}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] text-slate-400">
                  Evidence: <code>{alert.evidenceRef}</code>
                </span>
                <div className="ml-auto flex flex-wrap gap-1.5">
                  {ALERT_STATUSES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={busyId === alert.id}
                      onClick={() => handleAlertStatusChange(alert.id, st)}
                      className={`rounded px-2 py-1 text-[11px] font-medium border transition ${
                        alert.reviewStatus === st
                          ? "bg-cyan-500/20 border-cyan-500/50 text-cyan-200"
                          : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Human-in-the-Loop Recommendation Review */}
      <section className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Human Review Gate — Emergency Response Recommendations
            </h2>
            <p className="text-xs text-slate-400">
              No automatic dispatch is permitted. An authorised reviewer must inspect evidence, confidence, and route uncertainty before accepting, amending, or rejecting.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <span>Reviewer:</span>
            <input
              type="text"
              value={reviewerName}
              onChange={(e) => setReviewerName(e.target.value)}
              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-white"
            />
          </label>
        </div>

        {recommendations.length === 0 ? (
          <p className="text-xs text-slate-400">
            No recommendations generated yet for this event. Run the LangGraph assessment on the Operations tab first.
          </p>
        ) : (
          <div className="space-y-3">
            {recommendations.map((rec) => (
              <div
                key={rec.id}
                className="rounded-lg border border-slate-800 bg-slate-900/60 p-4 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {rec.targetArea} ({rec.district})
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      Source Timestamp: {rec.sourceTimestamp} • Confidence:{" "}
                      {(rec.modelConfidence * 100).toFixed(0)}% • Evidence:{" "}
                      {rec.evidenceRefs.join(", ")}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-cyan-300">
                      Score: {rec.priorityScore.toFixed(1)}/100
                    </span>
                    <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono uppercase text-[11px] text-slate-200">
                      {rec.reviewStatus}
                    </span>
                  </div>
                </div>

                {/* Deterministic Factor Breakdown */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  {rec.priorityBreakdown.factors.map((f, idx) => (
                    <div
                      key={idx}
                      className="rounded border border-slate-800 bg-slate-950/70 p-2"
                    >
                      <div className="flex justify-between font-medium text-slate-200">
                        <span>{f.factor}</span>
                        <span className="font-mono text-cyan-300">
                          +{f.contribution}/{f.weight}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {f.rawValue} — {f.rationale}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Candidate Routes & Nearest Facilities */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="font-semibold text-slate-300">
                      Nearby Hospitals & Shelters
                    </div>
                    {rec.recommendedFacilities.map((fac) => (
                      <div key={fac.id} className="text-[11px] text-slate-400">
                        • [{fac.type.toUpperCase()}] {fac.name} —{" "}
                        <span className="font-mono text-slate-200">
                          {fac.distanceKm} km
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1">
                    <div className="font-semibold text-slate-300">
                      Candidate Routes
                    </div>
                    {rec.candidateRoutes.map((route, i) => (
                      <div key={i} className="text-[11px] text-slate-400">
                        • {route.routeName} ({route.distanceKm} km) —{" "}
                        <span className="font-mono text-amber-300">
                          {route.roadStatus}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
                  {rec.routeUncertaintyWarning}
                </div>

                {/* Review Action Controls */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
                  <input
                    type="text"
                    placeholder="Reviewer / amendment notes..."
                    value={notesById[rec.id] ?? rec.amendmentNotes ?? ""}
                    onChange={(e) =>
                      setNotesById((prev) => ({
                        ...prev,
                        [rec.id]: e.target.value,
                      }))
                    }
                    className="flex-1 min-w-[200px] rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={busyId === rec.id}
                    onClick={() => handleRecommendationReview(rec.id, "accepted")}
                    className="inline-flex items-center gap-1 rounded bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={busyId === rec.id}
                    onClick={() => handleRecommendationReview(rec.id, "amended")}
                    className="inline-flex items-center gap-1 rounded bg-amber-600 hover:bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Amend
                  </button>
                  <button
                    type="button"
                    disabled={busyId === rec.id}
                    onClick={() => handleRecommendationReview(rec.id, "rejected")}
                    className="inline-flex items-center gap-1 rounded bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
