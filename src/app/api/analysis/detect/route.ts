import { NextRequest, NextResponse } from "next/server";
import { runObjectDetectionAdapter } from "@/analysis/detection/object-detection-adapter";
import { repository } from "@/lib/database/repository";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const result = await runObjectDetectionAdapter(body);

    const createdAlerts = [];
    for (const det of result.detections) {
      if (
        det.georeferenced &&
        det.withinTamilNadu &&
        det.coordinates &&
        (det.objectClass === "person" ||
          det.objectClass === "damaged_structure" ||
          det.objectClass === "affected_road")
      ) {
        const { alert } = await repository.upsertAlertWithDeduplication({
          eventId: det.eventId,
          severity: det.objectClass === "person" ? "high" : "moderate",
          detectionType: `UAV ${det.objectClass} detection (${det.provenanceMode})`,
          coordinates: det.coordinates,
          district: det.district ?? "Chennai",
          observedAt: det.detectedAt,
          source: det.modelName,
          confidence: det.confidence,
          evidenceRef: det.id,
        });
        createdAlerts.push(alert);
      }
    }

    const statusCode =
      result.status === "VALIDATION_ERROR"
        ? 400
        : result.status === "UNAVAILABLE"
          ? 503
          : 200;
    return NextResponse.json({ ...result, generatedAlerts: createdAlerts }, { status: statusCode });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Object detection failed" },
      { status: 500 }
    );
  }
}
