import { NextRequest, NextResponse } from "next/server";
import {
  TAMIL_NADU_BOUNDARY_POLYGON,
  TAMIL_NADU_DISTRICTS,
} from "../../../../config/tamil-nadu";
import { repository } from "@/lib/database/repository";
import { collectAllSourceHealth } from "@/lib/integrations/health";

export async function GET(request: NextRequest) {
  const eventIdParam = request.nextUrl.searchParams.get("eventId") ?? undefined;
  const districtParam = request.nextUrl.searchParams.get("district") ?? undefined;

  const events = await repository.listEvents();
  const activeEvent =
    (eventIdParam
      ? events.find((e) => e.id === eventIdParam || e.eventCode === eventIdParam)
      : undefined) ?? events[0];

  const activeEventId = activeEvent?.id;
  const districtFilter =
    districtParam && districtParam !== "All" ? districtParam : undefined;

  const [
    floodPolygons,
    facilities,
    detections,
    damageAssessments,
    weather,
    alerts,
    recommendations,
    satelliteProducts,
    droneAssets,
    observations,
    modelExecutions,
    sources,
  ] = await Promise.all([
    repository.listFloodPolygons(activeEventId, districtFilter),
    repository.listFacilities(districtFilter),
    repository.listDetections(activeEventId),
    repository.listDamageAssessments(activeEventId),
    repository.listWeather(districtFilter),
    repository.listAlerts(activeEventId),
    repository.listRecommendations(activeEventId),
    repository.listSatelliteProducts(),
    repository.listDroneAssets(activeEventId),
    repository.listObservations(activeEventId),
    repository.listModelExecutions(),
    collectAllSourceHealth(),
  ]);

  const filteredDetections = districtFilter
    ? detections.filter(
        (d) => (d.district ?? "").toLowerCase() === districtFilter.toLowerCase()
      )
    : detections;
  const filteredDamage = districtFilter
    ? damageAssessments.filter(
        (d) => d.district.toLowerCase() === districtFilter.toLowerCase()
      )
    : damageAssessments;
  const filteredAlerts = districtFilter
    ? alerts.filter(
        (a) => a.district.toLowerCase() === districtFilter.toLowerCase()
      )
    : alerts;

  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    databaseMode: repository.isDatabaseLive() ? "SUPABASE_LIVE" : "DEMO_PERSISTENT_FALLBACK",
    tamilNaduBoundary: TAMIL_NADU_BOUNDARY_POLYGON,
    districts: TAMIL_NADU_DISTRICTS,
    events,
    activeEvent,
    floodPolygons,
    facilities,
    detections: filteredDetections,
    damageAssessments: filteredDamage,
    weather,
    alerts: filteredAlerts,
    recommendations,
    satelliteProducts,
    droneAssets,
    observations,
    modelExecutions,
    sources,
  });
}
