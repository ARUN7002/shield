"use client";

import React, { useState, useSyncExternalStore } from "react";
import {
  Activity,
  Bot,
  CloudRain,
  MapPin,
  Play,
  ShieldCheck,
  Waves,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DashboardPayload } from "@/components/shared/AppShell";
import { TamilNaduMap } from "@/components/map/TamilNaduMap";
import { ProvenanceBadge, SeverityBadge } from "@/components/shared/StatusBadge";
import type { ResponseRecommendation } from "@/types";

export function OperationsOverview({
  data,
  selectedDistrict,
  onRefresh,
}: {
  data: DashboardPayload;
  selectedDistrict: string;
  onRefresh: () => void;
}) {
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const [runningGraph, setRunningGraph] = useState(false);
  const [graphResult, setGraphResult] = useState<{
    executiveBrief: string;
    traceLog: string[];
    recommendations: ResponseRecommendation[];
  } | null>(null);

  const totalFloodSqKm = data.floodPolygons.reduce(
    (sum, p) => sum + p.areaSqKm,
    0
  );
  const georefDetections = data.detections.filter((d) => d.georeferenced).length;

  const chartData = data.floodPolygons.map((fp) => ({
    name: fp.locality.split("—")[0].trim().slice(0, 18),
    areaSqKm: Number(fp.areaSqKm.toFixed(2)),
    confidencePct: Math.round(fp.confidence * 100),
  }));

  const handleRunLangGraph = async () => {
    setRunningGraph(true);
    try {
      const res = await fetch("/api/agents/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: data.activeEvent.id,
          districtFilter: selectedDistrict,
          useDemoSample: true,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setGraphResult({
          executiveBrief: json.executiveBrief,
          traceLog: json.traceLog ?? [],
          recommendations: json.recommendations ?? [],
        });
        onRefresh();
      }
    } finally {
      setRunningGraph(false);
    }
  };

  const activeRecommendations =
    graphResult?.recommendations ?? data.recommendations;

  return (
    <div className="space-y-5">
      {/* Event Header Banner */}
      <div className="rounded-xl border border-slate-800 bg-gradient-to-r from-[#0d1526] to-[#0b1120] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base md:text-lg font-bold text-white">
              {data.activeEvent.title}
            </h1>
            <ProvenanceBadge status={data.activeEvent.mode} />
            <SeverityBadge severity={data.activeEvent.severity} />
          </div>
          <p className="text-xs text-slate-400 max-w-3xl">
            {data.activeEvent.summary}
          </p>
          <p className="text-[11px] font-mono text-slate-500">
            Code: {data.activeEvent.eventCode} • District: {data.activeEvent.district} • AOI: {data.activeEvent.aoiName} • DB: {data.databaseMode}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRunLangGraph}
          disabled={runningGraph}
          data-testid="run-langgraph-btn"
          className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-cyan-950/50 transition"
        >
          <Play className="h-4 w-4" />
          {runningGraph
            ? "Running 8-Node LangGraph Pipeline..."
            : "Run LangGraph Assessment"}
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Mapped Flood Area</span>
            <Waves className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono text-white">
            {totalFloodSqKm.toFixed(2)} <span className="text-xs font-normal text-slate-400">sq km</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {data.floodPolygons.length} polygon(s) in Tamil Nadu
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>UAV Detections</span>
            <MapPin className="h-4 w-4 text-red-400" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono text-white">
            {data.detections.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {georefDetections} georeferenced • Verification required
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Open Alerts</span>
            <Activity className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono text-white">
            {data.alerts.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {data.damageAssessments.length} structural assessments
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Human Review Queue</span>
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono text-white">
            {activeRecommendations.filter((r) => r.reviewStatus === "pending_review").length}
            <span className="text-xs font-normal text-slate-400">
              {" "}
              / {activeRecommendations.length}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Pending operator approval
          </div>
        </div>
      </div>

      {/* Map + Weather & Source Status */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2">
          <TamilNaduMap
            tamilNaduBoundary={data.tamilNaduBoundary}
            districts={data.districts}
            selectedDistrict={selectedDistrict}
            floodPolygons={data.floodPolygons}
            facilities={data.facilities}
            detections={data.detections}
            damageAssessments={data.damageAssessments}
            satelliteProducts={data.satelliteProducts}
            compact
          />
        </div>

        <div className="space-y-4">
          {/* Weather Warnings */}
          <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <CloudRain className="h-4 w-4 text-cyan-400" />
                IMD Weather & Rainfall
              </h2>
              <span className="text-[10px] font-mono text-slate-500">TN DISTRICTS</span>
            </div>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {data.weather.length === 0 ? (
                <p className="text-xs text-slate-500">No weather records for selected district.</p>
              ) : (
                data.weather.map((w, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">
                        {w.district} ({w.stationName})
                      </span>
                      <ProvenanceBadge status={w.provenanceMode} />
                    </div>
                    <p className="text-[11px] text-slate-300">{w.warningText}</p>
                    <div className="text-[10px] font-mono text-slate-400 flex flex-wrap gap-x-3">
                      <span>Obs: {w.observationTime}</span>
                      {w.rainfallMm24h !== null && w.rainfallMm24h !== undefined && (
                        <span>Rain: {w.rainfallMm24h} mm</span>
                      )}
                      {w.isStaleWarning && (
                        <span className="text-amber-400">STALE / HISTORICAL</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Flood Extent Chart */}
          <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Inundation Area by Sector (sq km)
            </h2>
            <div className="h-40 w-full">
              {mounted && chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: "#94a3b8", fontSize: 10 }}
                    />
                    <YAxis tick={{ fill: "#94a3b8", fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0f172a",
                        borderColor: "#334155",
                        fontSize: "11px",
                      }}
                    />
                    <Bar dataKey="areaSqKm" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  No inundation chart data in current filter.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* LangGraph Executive Brief & Priority Recommendations */}
      <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Bot className="h-4 w-4 text-cyan-400" />
            LangGraph Agentic Assessment & Explainable Recommendations
          </h2>
          <span className="text-[11px] font-mono text-amber-300">
            HUMAN REVIEW GATE ACTIVE — AUTO-DISPATCH DISABLED
          </span>
        </div>

        {graphResult?.executiveBrief && (
          <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/20 p-3 text-xs text-cyan-100">
            {graphResult.executiveBrief}
          </div>
        )}

        {activeRecommendations.length === 0 ? (
          <p className="text-xs text-slate-400">
            Click &quot;Run LangGraph Assessment&quot; above to execute all 8 bounded workflow agents (Data Collection → SAR Flood → UAV Vision → Damage → Spatial → Risk Scoring → Response Planning → Human Review).
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {activeRecommendations.map((rec) => (
              <div
                key={rec.id}
                className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-white">{rec.targetArea}</div>
                    <div className="text-[11px] text-slate-400">{rec.district} District</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-sm font-bold text-cyan-300">
                      {rec.priorityScore.toFixed(1)} / 100
                    </div>
                    <SeverityBadge severity={rec.priorityBreakdown.severity} />
                  </div>
                </div>

                <p className="text-slate-300 text-[11px]">{rec.explanation}</p>

                <div className="rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                  {rec.routeUncertaintyWarning}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                  <span className="text-slate-400">
                    Review: <strong className="text-slate-200">{rec.reviewStatus}</strong>
                  </span>
                  <span className="font-mono text-slate-500">
                    Conf: {(rec.modelConfidence * 100).toFixed(0)}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {graphResult?.traceLog && graphResult.traceLog.length > 0 && (
          <details className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-[11px]">
            <summary className="cursor-pointer font-mono text-slate-400">
              LangGraph Execution Trace ({graphResult.traceLog.length} nodes)
            </summary>
            <ul className="mt-2 space-y-1 font-mono text-slate-300">
              {graphResult.traceLog.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </details>
        )}
      </div>

      {/* Connected Source Summary Strip */}
      <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          External Integration & Inference Status
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {data.sources.slice(0, 8).map((src) => (
            <div
              key={src.id}
              className="rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 flex items-center justify-between gap-2 text-xs"
            >
              <span className="truncate text-slate-200" title={src.providerName}>
                {src.providerName}
              </span>
              <ProvenanceBadge status={src.status} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
