"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CloudSun, Cpu, Globe, PlugZap, Radio, Satellite, ShieldCheck, Upload } from "lucide-react";
import { DashboardPageWrapper } from "@/components/shared/DashboardPageWrapper";
import { ProvenanceBadge } from "@/components/shared/StatusBadge";
import type { OpenMeteoForecastResult } from "@/lib/integrations/open-meteo";
import type { OpenAerialMapItem } from "@/lib/integrations/openaerialmap";

export default function IntegrationsPage() {
  const [satMission, setSatMission] = useState<"sentinel-1-grd" | "sentinel-2-l2a">(
    "sentinel-1-grd"
  );
  const [satOutput, setSatOutput] = useState<string | null>(null);
  const [oamResult, setOamResult] = useState<{
    status: string;
    message: string;
    emptyStateMessage?: string;
    items: OpenAerialMapItem[];
  } | null>(null);
  const [imdOutput, setImdOutput] = useState<string | null>(null);
  const [openMeteoData, setOpenMeteoData] =
    useState<OpenMeteoForecastResult | null>(null);
  const [adminToken, setAdminToken] = useState("");
  const [adminTestProvider, setAdminTestProvider] = useState("copernicus");
  const [adminTestOutput, setAdminTestOutput] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const testSatellite = async (district: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/integrations/satellite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mission: satMission,
          district,
          startDate: "2023-12-01T00:00:00Z",
          endDate: "2023-12-10T23:59:59Z",
          maxCloudCoverPct: 30,
        }),
      });
      const json = await res.json();
      setSatOutput(
        `Copernicus: ${json.copernicus?.status} — ${json.copernicus?.message} | VEDAS: ${json.vedas?.status} | MOSDAC: ${json.mosdac?.status}`
      );
    } finally {
      setBusy(false);
    }
  };

  const testOam = async (district: string) => {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/integrations/openaerialmap?district=${encodeURIComponent(district)}`
      );
      const json = await res.json();
      setOamResult(json);
    } finally {
      setBusy(false);
    }
  };

  const testImdAndOpenMeteo = async (district: string, includeOpenMeteo: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/integrations/weather?district=${encodeURIComponent(district)}&includeOpenMeteo=${includeOpenMeteo}`
      );
      const json = await res.json();
      setImdOutput(`[${json.liveStatus}] ${json.message}`);
      if (json.optionalOpenMeteoForecast) {
        setOpenMeteoData(json.optionalOpenMeteoForecast);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAdminProviderTest = async () => {
    setBusy(true);
    setAdminTestOutput(null);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (adminToken.trim()) {
        headers["x-admin-api-key"] = adminToken.trim();
      }
      const res = await fetch("/api/admin/integrations/test", {
        method: "POST",
        headers,
        body: JSON.stringify({ provider: adminTestProvider }),
      });
      const json = await res.json();
      setAdminTestOutput(
        `[HTTP ${res.status}] ${json.status ?? json.error}: ${json.message ?? json.detail ?? ""}`
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashboardPageWrapper>
      {({ data, selectedDistrict }) => (
        <div className="space-y-6">
          {/* Provider & Model Status Matrix */}
          <section className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h1 className="text-base font-bold text-white flex items-center gap-2">
                <PlugZap className="h-4 w-4 text-cyan-400" />
                External Data Sources & AI Model Inference Status
              </h1>
              <span className="text-xs font-mono text-slate-400">
                Real credential & endpoint check
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.sources.map((src) => (
                <div
                  key={src.id}
                  className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      {src.providerName}
                    </span>
                    <ProvenanceBadge status={src.status} />
                  </div>
                  <p className="text-slate-300 text-[11px]">{src.message}</p>
                  <div className="font-mono text-[10px] text-slate-500 truncate">
                    Endpoint: {src.endpoint} • Checked: {src.lastCheckedAt}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Admin-Only Provider Test Console */}
          <section className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                Admin-Only Provider Connection Test (POST /api/admin/integrations/test)
              </h2>
              <span className="font-mono text-[11px] text-slate-400">
                Rate-limited • Allowlisted providers only • RLS protected
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
              <select
                value={adminTestProvider}
                onChange={(e) => setAdminTestProvider(e.target.value)}
                aria-label="Admin Provider Selector"
                className="rounded border border-slate-700 bg-slate-900 px-2.5 py-2 text-white"
              >
                <option value="copernicus">copernicus (OAuth2 Verification)</option>
                <option value="bhuvan">bhuvan</option>
                <option value="vedas">vedas</option>
                <option value="imd">imd</option>
                <option value="mosdac">mosdac</option>
                <option value="open_meteo">open_meteo</option>
                <option value="openaerialmap">openaerialmap</option>
                <option value="flood_inference">flood_inference</option>
                <option value="object_detection">object_detection</option>
                <option value="damage_inference">damage_inference</option>
                <option value="supabase">supabase</option>
              </select>
              <input
                type="password"
                placeholder="Admin API Key (or sign in as admin)"
                value={adminToken}
                onChange={(e) => setAdminToken(e.target.value)}
                className="md:col-span-2 rounded border border-slate-700 bg-slate-900 px-3 py-2 text-white"
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleAdminProviderTest}
                className="rounded bg-emerald-600 hover:bg-emerald-500 px-3 py-2 font-semibold text-white"
              >
                Run Admin Test
              </button>
            </div>
            {adminTestOutput && (
              <p className="font-mono text-[11px] text-cyan-200">{adminTestOutput}</p>
            )}
          </section>

          {/* Live Adapter Verification Probes */}
          <section className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-4 text-xs">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Globe className="h-4 w-4 text-cyan-400" />
              Adapter Verification Console ({selectedDistrict})
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Satellite */}
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 space-y-2">
                <div className="font-semibold text-white flex items-center gap-1.5">
                  <Satellite className="h-3.5 w-3.5 text-purple-400" />
                  Satellite Catalogues (CDSE/VEDAS/MOSDAC)
                </div>
                <select
                  value={satMission}
                  onChange={(e) =>
                    setSatMission(
                      e.target.value as "sentinel-1-grd" | "sentinel-2-l2a"
                    )
                  }
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
                >
                  <option value="sentinel-1-grd">Sentinel-1 SAR (Flood Priority)</option>
                  <option value="sentinel-2-l2a">Sentinel-2 Optical</option>
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => testSatellite(selectedDistrict)}
                  className="w-full rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 py-1.5 font-medium text-white"
                >
                  Query Satellite Providers
                </button>
                {satOutput && (
                  <p className="font-mono text-[11px] text-cyan-200">{satOutput}</p>
                )}
              </div>

              {/* Weather: IMD + Optional Open-Meteo */}
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 space-y-2">
                <div className="font-semibold text-white flex items-center gap-1.5">
                  <CloudSun className="h-3.5 w-3.5 text-cyan-400" />
                  IMD Official & Open-Meteo (Optional)
                </div>
                <p className="text-[11px] text-slate-400">
                  IMD warnings are kept strictly separate from optional Open-Meteo non-commercial forecasts.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => testImdAndOpenMeteo(selectedDistrict, false)}
                    className="flex-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 py-1.5 font-medium text-white"
                  >
                    Probe IMD
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => testImdAndOpenMeteo(selectedDistrict, true)}
                    className="flex-1 rounded bg-cyan-900/50 hover:bg-cyan-800/60 border border-cyan-700/60 py-1.5 font-medium text-cyan-200"
                  >
                    + Open-Meteo
                  </button>
                </div>
                {imdOutput && (
                  <p className="font-mono text-[11px] text-cyan-200">{imdOutput}</p>
                )}
                {openMeteoData && (
                  <div
                    data-testid="open-meteo-panel"
                    className="rounded border border-cyan-800/60 bg-slate-950 p-2 space-y-1 text-[11px]"
                  >
                    <div className="font-semibold text-cyan-300">
                      {openMeteoData.district} — {openMeteoData.attribution}
                    </div>
                    <div className="text-amber-300 text-[10px]">
                      {openMeteoData.nonCommercialNotice}
                    </div>
                    <div className="font-mono text-[10px] text-slate-300">
                      Obs: {openMeteoData.observationTime ?? "N/A"} | Forecast:{" "}
                      {openMeteoData.forecastWindow ?? "N/A"}
                    </div>
                    {openMeteoData.currentTemperatureC !== null && (
                      <div className="font-mono text-[10px] text-slate-400">
                        Temp: {openMeteoData.currentTemperatureC}°C • 24h Precip:{" "}
                        {openMeteoData.next24hPrecipitationMm ?? 0} mm
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* OpenAerialMap */}
              <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 space-y-2">
                <div className="font-semibold text-white">
                  OpenAerialMap UAV Catalog
                </div>
                <p className="text-[11px] text-slate-400">
                  Searches OpenAerialMap inside {selectedDistrict} bounds. Displays empty state if none available.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => testOam(selectedDistrict)}
                  className="w-full rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 py-1.5 font-medium text-white"
                >
                  Search OpenAerialMap
                </button>
                {oamResult && (
                  <div className="space-y-1.5 text-[11px]">
                    <p className="font-mono text-cyan-200">
                      [{oamResult.status}] {oamResult.emptyStateMessage ?? oamResult.message}
                    </p>
                    {oamResult.items.length === 0 ? (
                      <Link
                        href="/events"
                        className="inline-flex items-center gap-1 rounded bg-cyan-600/20 border border-cyan-500/40 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:bg-cyan-600/30"
                      >
                        <Upload className="h-3 w-3" />
                        Upload Your Own UAV Imagery
                      </Link>
                    ) : (
                      <div className="space-y-1 max-h-32 overflow-y-auto">
                        {oamResult.items.map((item) => (
                          <div
                            key={item.id}
                            className="rounded border border-slate-800 bg-slate-950 p-1.5 text-[10px]"
                          >
                            <div className="font-semibold text-white">{item.title}</div>
                            <div className="text-slate-400 font-mono">
                              Date: {item.acquisitionStart ?? "N/A"} • GSD:{" "}
                              {item.resolutionMeters ? `${item.resolutionMeters}m` : "N/A"} • Licence:{" "}
                              {item.license}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Local MAVLink / Companion Receiver Architecture */}
          <section className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-2 text-xs">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Radio className="h-4 w-4 text-amber-400" />
              Local MAVLink / MAVSDK Companion & Model Execution Log
            </h2>
            <p className="text-slate-400">
              Vercel serverless functions do not host persistent RTSP or MAVLink sockets. Run the optional local companion bridge (<code>scripts/local-mavlink-companion.mjs</code>) on a ground-station laptop to push telemetry snapshots to <code>POST /api/drones/telemetry</code>.
            </p>
            <div className="pt-2">
              <div className="text-slate-300 font-semibold flex items-center gap-1.5 mb-1.5">
                <Cpu className="h-3.5 w-3.5 text-cyan-400" />
                Recent Model Execution Records ({data.modelExecutions.length})
              </div>
              {data.modelExecutions.length === 0 ? (
                <p className="text-slate-500">No model executions recorded in current session yet.</p>
              ) : (
                <div className="space-y-1">
                  {data.modelExecutions.slice(0, 8).map((rec) => (
                    <div
                      key={rec.id}
                      className="flex items-center justify-between rounded border border-slate-800 bg-slate-900/50 px-3 py-1.5 font-mono text-[11px]"
                    >
                      <span>
                        {rec.modelType} — {rec.adapterName}
                      </span>
                      <span className="text-slate-400">
                        {rec.executionStatus} ({rec.executionTimeMs}ms)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </DashboardPageWrapper>
  );
}
