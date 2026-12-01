"use client";

import React from "react";
import { OperationsOverview } from "@/components/dashboard/OperationsOverview";
import { DashboardPageWrapper } from "@/components/shared/DashboardPageWrapper";

export default function DashboardPage() {
  return (
    <DashboardPageWrapper>
      {({ data, selectedDistrict, refresh }) => (
        <OperationsOverview
          data={data}
          selectedDistrict={selectedDistrict}
          onRefresh={refresh}
        />
      )}
    </DashboardPageWrapper>
  );
}
