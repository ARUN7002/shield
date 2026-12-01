import { NextRequest, NextResponse } from "next/server";
import { repository } from "@/lib/database/repository";
import { collectAllSourceHealth } from "@/lib/integrations/health";
import {
  buildEventCsvExport,
  buildEventGeoJsonExport,
  buildMarkdownAssessmentReport,
} from "@/lib/utilities/export";

export async function GET(request: NextRequest) {
  const eventId = request.nextUrl.searchParams.get("eventId") ?? undefined;
  const format = request.nextUrl.searchParams.get("format") ?? "geojson";

  const events = await repository.listEvents();
  const event =
    (eventId
      ? events.find((e) => e.id === eventId || e.eventCode === eventId)
      : undefined) ?? events[0];

  if (!event) {
    return NextResponse.json({ error: "No disaster event found" }, { status: 404 });
  }

  const [floodPolygons, detections, damageAssessments, alerts, recommendations, sources] =
    await Promise.all([
      repository.listFloodPolygons(event.id),
      repository.listDetections(event.id),
      repository.listDamageAssessments(event.id),
      repository.listAlerts(event.id),
      repository.listRecommendations(event.id),
      collectAllSourceHealth(),
    ]);

  if (format === "csv") {
    const csv = buildEventCsvExport({
      event,
      floodPolygons,
      detections,
      damageAssessments,
      alerts,
    });
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${event.eventCode}-assessment.csv"`,
      },
    });
  }

  if (format === "report") {
    const md = buildMarkdownAssessmentReport({
      event,
      floodPolygons,
      detections,
      damageAssessments,
      recommendations,
      sources,
    });
    return new NextResponse(md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${event.eventCode}-report.md"`,
      },
    });
  }

  const geojson = buildEventGeoJsonExport({
    event,
    floodPolygons,
    detections,
    damageAssessments,
    alerts,
  });

  return new NextResponse(JSON.stringify(geojson, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/geo+json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${event.eventCode}-features.geojson"`,
    },
  });
}
