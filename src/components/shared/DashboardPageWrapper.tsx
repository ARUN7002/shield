"use client";

import React from "react";
import {
  AppShell,
  type DashboardPayload,
  useDashboardData,
} from "@/components/shared/AppShell";

export function DashboardPageWrapper({
  children,
}: {
  children: (ctx: {
    data: DashboardPayload;
    selectedDistrict: string;
    selectedEventId: string;
    refresh: () => void;
  }) => React.ReactNode;
}) {
  const {
    data,
    loading,
    error,
    selectedEventId,
    setSelectedEventId,
    selectedDistrict,
    setSelectedDistrict,
    refresh,
  } = useDashboardData();

  return (
    <AppShell
      activeEvent={data?.activeEvent}
      events={data?.events}
      districts={data?.districts}
      selectedEventId={selectedEventId}
      selectedDistrict={selectedDistrict}
      onSelectEvent={(id) => {
        setSelectedEventId(id);
        void refresh(id, selectedDistrict);
      }}
      onSelectDistrict={(dist) => {
        setSelectedDistrict(dist);
        void refresh(selectedEventId, dist);
      }}
      onRefresh={() => void refresh()}
      loading={loading}
    >
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200"
        >
          {error}
        </div>
      )}
      {!data ? (
        <div
          role="status"
          aria-live="polite"
          className="flex h-64 items-center justify-center text-xs text-slate-400"
        >
          Loading Tamil Nadu Disaster Intelligence Network...
        </div>
      ) : (
        children({
          data,
          selectedDistrict,
          selectedEventId,
          refresh: () => void refresh(),
        })
      )}
    </AppShell>
  );
}
