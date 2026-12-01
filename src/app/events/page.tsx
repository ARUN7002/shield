"use client";

import React, { useState } from "react";
import { CalendarClock, PlusCircle, Satellite } from "lucide-react";
import { UavMediaAnalyzer } from "@/components/media/UavMediaAnalyzer";
import { DashboardPageWrapper } from "@/components/shared/DashboardPageWrapper";
import { ProvenanceBadge, SeverityBadge } from "@/components/shared/StatusBadge";

export default function EventsPage() {
  const [title, setTitle] = useState("");
  const [district, setDistrict] = useState("Chennai");
  const [aoiName, setAoiName] = useState("");
  const [severity, setSeverity] = useState<"low" | "moderate" | "high" | "critical">("high");
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  return (
    <DashboardPageWrapper>
      {({ data, refresh }) => {
        const handleCreateEvent = async (e: React.FormEvent) => {
          e.preventDefault();
          setCreating(true);
          setMessage(null);
          try {
            const res = await fetch("/api/events", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                title,
                district,
                aoiName: aoiName || `${district} Flood Assessment AOI`,
                disasterType: "flood",
                mode: "RECENT",
                severity,
              }),
            });
            const json = await res.json();
            if (!res.ok) {
              throw new Error(json.error || "Could not create event");
            }
            setTitle("");
            setAoiName("");
            setMessage(`Created event ${json.event.eventCode} in ${json.event.district}.`);
            refresh();
          } catch (err) {
            setMessage(err instanceof Error ? err.message : "Error creating event");
          } finally {
            setCreating(false);
          }
        };

        return (
          <div className="space-y-6">
            {/* Create Disaster Event */}
            <section className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-3">
              <h1 className="text-sm font-semibold text-white flex items-center gap-2">
                <PlusCircle className="h-4 w-4 text-cyan-400" />
                Create Tamil Nadu Disaster Event
              </h1>
              <form
                onSubmit={handleCreateEvent}
                className="grid grid-cols-1 md:grid-cols-5 gap-2.5 text-xs"
              >
                <input
                  type="text"
                  required
                  placeholder="Event title (e.g., Ennore Creek High Tide Inundation)"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="md:col-span-2 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                />
                <select
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-2 text-white"
                >
                  {data.districts.map((d) => (
                    <option key={d.code} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="AOI / Basin name"
                  value={aoiName}
                  onChange={(e) => setAoiName(e.target.value)}
                  className="rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                />
                <div className="flex gap-2">
                  <select
                    value={severity}
                    onChange={(e) =>
                      setSeverity(
                        e.target.value as "low" | "moderate" | "high" | "critical"
                      )
                    }
                    className="rounded-md border border-slate-700 bg-slate-900 px-2 py-2 text-white"
                  >
                    <option value="moderate">Moderate</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                  <button
                    type="submit"
                    disabled={creating}
                    className="flex-1 rounded-md bg-cyan-600 hover:bg-cyan-500 px-3 py-2 font-semibold text-white"
                  >
                    {creating ? "..." : "Create"}
                  </button>
                </div>
              </form>
              {message && (
                <p className="text-xs text-cyan-300 font-mono">{message}</p>
              )}
            </section>

            {/* Historical & Recorded Events + Before/After Satellite Observations */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-3">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-amber-400" />
                  Event History ({data.events.length})
                </h2>
                <div className="space-y-2">
                  {data.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">{ev.title}</span>
                        <div className="flex items-center gap-1.5">
                          <ProvenanceBadge status={ev.mode} />
                          <SeverityBadge severity={ev.severity} />
                        </div>
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {ev.eventCode} • {ev.district} • Started: {ev.startedAt}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-3">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Satellite className="h-4 w-4 text-purple-400" />
                  Satellite & Observation Timeline ({data.satelliteProducts.length} scenes)
                </h2>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {data.satelliteProducts.map((sat) => (
                    <div
                      key={sat.id}
                      className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">
                          {sat.mission} ({sat.sensorMode ?? "SAR"})
                        </span>
                        <ProvenanceBadge status={sat.provenanceMode} />
                      </div>
                      <div className="font-mono text-[11px] text-slate-400 truncate">
                        {sat.productId}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        Acquired: {sat.acquisitionTimestamp} • Ingested: {sat.ingestionTimestamp}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            {/* UAV Upload, Video Sampling, Frame Annotation & 10m Evaluator */}
            <UavMediaAnalyzer
              eventId={data.activeEvent.id}
              onCompleted={refresh}
            />
          </div>
        );
      }}
    </DashboardPageWrapper>
  );
}
