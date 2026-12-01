"use client";

import React from "react";
import { AlertsAndReviewPanel } from "@/components/alerts/AlertsAndReviewPanel";
import { DashboardPageWrapper } from "@/components/shared/DashboardPageWrapper";

export default function IncidentsPage() {
  return (
    <DashboardPageWrapper>
      {({ data, refresh }) => (
        <AlertsAndReviewPanel
          alerts={data.alerts}
          recommendations={data.recommendations}
          onRefresh={refresh}
        />
      )}
    </DashboardPageWrapper>
  );
}
