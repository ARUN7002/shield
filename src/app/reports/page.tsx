"use client";

import React from "react";
import { Download, FileCode, FileSpreadsheet, FileText } from "lucide-react";
import { DashboardPageWrapper } from "@/components/shared/DashboardPageWrapper";
import { ProvenanceBadge } from "@/components/shared/StatusBadge";

export default function ReportsPage() {
  return (
    <DashboardPageWrapper>
      {({ data }) => {
        const totalFloodSqKm = data.floodPolygons.reduce(
          (sum, p) => sum + p.areaSqKm,
          0
        );

        return (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-base font-bold text-white">
                  Disaster Assessment Reports & Exports
                </h1>
                <p className="text-xs text-slate-400">
                  EPSG:4326 GeoJSON, formula-injection-sanitized CSV, and full Markdown operational reports with provenance and uncertainty metadata.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <a
                  href={`/api/exports?eventId=${encodeURIComponent(data.activeEvent.id)}&format=geojson`}
                  data-testid="export-geojson-link"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-white transition"
                >
                  <FileCode className="h-4 w-4" />
                  Export GeoJSON (EPSG:4326)
                </a>
                <a
                  href={`/api/exports?eventId=${encodeURIComponent(data.activeEvent.id)}&format=csv`}
                  data-testid="export-csv-link"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-100 transition"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  Export Safe CSV
                </a>
                <a
                  href={`/api/exports?eventId=${encodeURIComponent(data.activeEvent.id)}&format=report`}
                  data-testid="export-report-link"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-100 transition"
                >
                  <Download className="h-4 w-4" />
                  Download Report (.md)
                </a>
              </div>
            </div>

            {/* Report Summary Preview */}
            <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-cyan-400" />
                  <span className="text-sm font-semibold text-white">
                    {data.activeEvent.title}
                  </span>
                </div>
                <ProvenanceBadge status={data.activeEvent.mode} />
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="rounded border border-slate-800 bg-slate-900/50 p-3">
                  <div className="text-slate-400">Flooded Area</div>
                  <div className="text-lg font-bold font-mono text-white">
                    {totalFloodSqKm.toFixed(2)} sq km
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-900/50 p-3">
                  <div className="text-slate-400">Detections</div>
                  <div className="text-lg font-bold font-mono text-white">
                    {data.detections.length}
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-900/50 p-3">
                  <div className="text-slate-400">Damage Records</div>
                  <div className="text-lg font-bold font-mono text-white">
                    {data.damageAssessments.length}
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-900/50 p-3">
                  <div className="text-slate-400">Recommendations</div>
                  <div className="text-lg font-bold font-mono text-white">
                    {data.recommendations.length}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <h2 className="font-semibold text-slate-200">
                  Uncertainty & Provenance Disclosures
                </h2>
                <ul className="list-disc pl-5 space-y-1 text-slate-400">
                  <li>
                    SAR flood mapping detects surface water extent only; water depth is marked unmeasured unless gauge telemetry is attached.
                  </li>
                  <li>
                    CSV exports neutralize formula prefixes (=, +, -, @, tab, CR) to prevent spreadsheet-formula injection.
                  </li>
                  <li>
                    All response recommendations prohibit automatic dispatch and require human review sign-off.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        );
      }}
    </DashboardPageWrapper>
  );
}
