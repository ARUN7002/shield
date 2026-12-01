"use client";

import React, { useState } from "react";
import { TamilNaduMap } from "@/components/map/TamilNaduMap";
import { DashboardPageWrapper } from "@/components/shared/DashboardPageWrapper";
import { ProvenanceBadge } from "@/components/shared/StatusBadge";

export default function MapPage() {
  const [afterDate, setAfterDate] = useState<string>("");

  return (
    <DashboardPageWrapper>
      {({ data, selectedDistrict }) => {
        const filteredFlood = afterDate
          ? data.floodPolygons.filter(
              (f) => f.acquisitionTimestamp.slice(0, 10) >= afterDate
            )
          : data.floodPolygons;

        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0b1120] p-3 text-xs">
              <div>
                <h1 className="text-sm font-bold text-white">
                  Interactive Tamil Nadu Geospatial Map
                </h1>
                <p className="text-slate-400">
                  Filter flood extents, satellite footprints, UAV detections, damaged structures, roads, hospitals, and shelters.
                </p>
              </div>
              <label className="flex items-center gap-2 text-slate-300">
                <span>From Date:</span>
                <input
                  type="date"
                  value={afterDate}
                  onChange={(e) => setAfterDate(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                />
                {afterDate && (
                  <button
                    type="button"
                    onClick={() => setAfterDate("")}
                    className="text-cyan-400 hover:underline"
                  >
                    Clear
                  </button>
                )}
              </label>
            </div>

            <TamilNaduMap
              tamilNaduBoundary={data.tamilNaduBoundary}
              districts={data.districts}
              selectedDistrict={selectedDistrict}
              floodPolygons={filteredFlood}
              facilities={data.facilities}
              detections={data.detections}
              damageAssessments={data.damageAssessments}
              satelliteProducts={data.satelliteProducts}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-2">
                <h2 className="font-semibold text-white">
                  Flood Polygons ({filteredFlood.length})
                </h2>
                {filteredFlood.map((fp) => (
                  <div
                    key={fp.id}
                    className="flex items-center justify-between rounded border border-slate-800 bg-slate-900/60 px-3 py-2"
                  >
                    <div>
                      <div className="font-medium text-slate-100">{fp.locality}</div>
                      <div className="text-[11px] text-slate-400">
                        {fp.district} • {fp.areaSqKm} sq km • {fp.acquisitionTimestamp}
                      </div>
                    </div>
                    <ProvenanceBadge status={fp.provenanceMode} />
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-2">
                <h2 className="font-semibold text-white">
                  Emergency Facilities & Roads ({data.facilities.length})
                </h2>
                <div className="max-h-56 overflow-y-auto space-y-1.5">
                  {data.facilities.map((fac) => (
                    <div
                      key={fac.id}
                      className="flex items-center justify-between rounded border border-slate-800 bg-slate-900/60 px-3 py-1.5"
                    >
                      <div>
                        <div className="font-medium text-slate-100">{fac.name}</div>
                        <div className="text-[10px] text-slate-400">
                          {fac.featureType.toUpperCase()} • {fac.district} • {fac.attribution}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      }}
    </DashboardPageWrapper>
  );
}
