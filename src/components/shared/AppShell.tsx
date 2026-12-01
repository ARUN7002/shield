"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  FileBarChart2,
  History,
  LayoutDashboard,
  Map as MapIcon,
  Plug,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import type { Polygon } from "geojson";
import type {
  AlertRecord,
  DamageAssessmentRecord,
  DataSourceHealth,
  DetectionRecord,
  DisasterEvent,
  DroneAssetRecord,
  FloodPolygonFeature,
  GeoFacility,
  ModelExecutionRecord,
  ObservationRecord,
  ResponseRecommendation,
  SatelliteProduct,
  TamilNaduDistrict,
  WeatherObservation,
} from "@/types";
import { ProvenanceBadge } from "@/components/shared/StatusBadge";

export interface DashboardPayload {
  generatedAt: string;
  databaseMode: string;
  tamilNaduBoundary: Polygon;
  districts: TamilNaduDistrict[];
  events: DisasterEvent[];
  activeEvent: DisasterEvent;
  floodPolygons: FloodPolygonFeature[];
  facilities: GeoFacility[];
  detections: DetectionRecord[];
  damageAssessments: DamageAssessmentRecord[];
  weather: WeatherObservation[];
  alerts: AlertRecord[];
  recommendations: ResponseRecommendation[];
  satelliteProducts: SatelliteProduct[];
  droneAssets: DroneAssetRecord[];
  observations: ObservationRecord[];
  modelExecutions: ModelExecutionRecord[];
  sources: DataSourceHealth[];
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Operations", icon: LayoutDashboard },
  { href: "/map", label: "Geospatial Map", icon: MapIcon },
  { href: "/incidents", label: "Alerts & Review", icon: AlertTriangle },
  { href: "/events", label: "Events & UAV", icon: History },
  { href: "/reports", label: "Reports & Export", icon: FileBarChart2 },
  { href: "/integrations", label: "Data & Models", icon: Plug },
];

export function useDashboardData() {
  const [selectedEventId, setSelectedEventId] = useState<string>("");
  const [selectedDistrict, setSelectedDistrict] = useState<string>("Chennai");
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    async (overrideEventId?: string, overrideDistrict?: string) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        const ev = overrideEventId ?? selectedEventId;
        const dist = overrideDistrict ?? selectedDistrict;
        if (ev) params.set("eventId", ev);
        if (dist) params.set("district", dist);

        const res = await fetch(`/api/dashboard?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error(`Dashboard API error: HTTP ${res.status}`);
        }
        const json = (await res.json()) as DashboardPayload;
        setData(json);
        if (!ev && json.activeEvent?.id) {
          setSelectedEventId(json.activeEvent.id);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load dashboard");
      } finally {
        setLoading(false);
      }
    },
    [selectedEventId, selectedDistrict]
  );

  useEffect(() => {
    let cancelled = false;
    async function loadInitial() {
      try {
        const params = new URLSearchParams();
        if (selectedEventId) params.set("eventId", selectedEventId);
        if (selectedDistrict) params.set("district", selectedDistrict);
        const res = await fetch(`/api/dashboard?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`Dashboard API error: HTTP ${res.status}`);
        const json = (await res.json()) as DashboardPayload;
        if (cancelled) return;
        setData(json);
        if (!selectedEventId && json.activeEvent?.id) {
          setSelectedEventId(json.activeEvent.id);
        }
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load dashboard");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [selectedEventId, selectedDistrict]);

  return {
    data,
    loading,
    error,
    selectedEventId,
    setSelectedEventId,
    selectedDistrict,
    setSelectedDistrict,
    refresh,
  };
}

export function AppShell({
  children,
  activeEvent,
  events,
  districts,
  selectedEventId,
  selectedDistrict,
  onSelectEvent,
  onSelectDistrict,
  onRefresh,
  loading,
}: {
  children: React.ReactNode;
  activeEvent?: DisasterEvent | null;
  events?: DisasterEvent[];
  districts?: TamilNaduDistrict[];
  selectedEventId: string;
  selectedDistrict: string;
  onSelectEvent: (id: string) => void;
  onSelectDistrict: (district: string) => void;
  onRefresh: () => void;
  loading?: boolean;
}) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen flex flex-col bg-[#070b14] text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-cyan-600 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      {/* Top Command Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#0b1120]/95 backdrop-blur px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-300">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold tracking-tight text-sm md:text-base text-white">
                TN-DIN
              </span>
              <span className="hidden sm:inline text-xs text-slate-400">
                Tamil Nadu Disaster Intelligence Network
              </span>
              {activeEvent && <ProvenanceBadge status={activeEvent.mode} />}
            </div>
            <p className="text-[11px] text-slate-400 font-mono">
              AOI: TAMIL NADU STATE (EPSG:4326) • NO AUTO-DISPATCH
            </p>
          </div>
        </div>

        {/* Global District & Event Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-slate-400">
            <span>District:</span>
            <select
              aria-label="District Filter"
              value={selectedDistrict}
              onChange={(e) => onSelectDistrict(e.target.value)}
              className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              <option value="All">All Tamil Nadu (38 Districts)</option>
              {(districts ?? []).map((d) => (
                <option key={d.code} value={d.name}>
                  {d.name} ({d.code})
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-xs text-slate-400">
            <span>Event:</span>
            <select
              aria-label="Disaster Event Selector"
              value={selectedEventId}
              onChange={(e) => onSelectEvent(e.target.value)}
              className="max-w-[260px] rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              {(events ?? []).map((ev) => (
                <option key={ev.id} value={ev.id}>
                  [{ev.mode}] {ev.title}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row">
        {/* Sidebar Navigation */}
        <aside className="md:w-56 border-b md:border-b-0 md:border-r border-slate-800/80 bg-[#0a0f1d] p-2 md:p-3 flex md:flex-col gap-1 overflow-x-auto">
          <nav aria-label="Primary navigation" className="flex md:flex-col gap-1 w-full">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                pathname === item.href ||
                (pathname === "/" && item.href === "/dashboard");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium whitespace-nowrap transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                    active
                      ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30"
                      : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="hidden md:block mt-auto pt-4 border-t border-slate-800/80 text-[11px] text-slate-500 space-y-1.5 px-2">
            <div className="flex items-center gap-1.5 text-slate-400 font-medium">
              <Activity className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
              <span>Operational Guardrails</span>
            </div>
            <p>Strictly Tamil Nadu AOI. Pixel coords never shown as GPS.</p>
            <p>Human review required before any dispatch.</p>
          </div>
        </aside>

        {/* Main Workspace */}
        <main id="main-content" className="flex-1 p-4 md:p-6 overflow-x-hidden">
          {children}
        </main>
      </div>
    </div>
  );
}
