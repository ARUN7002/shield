import { NextRequest, NextResponse } from "next/server";
import { repository } from "@/lib/database/repository";
import { validatePointInTamilNadu } from "@/lib/geospatial/tamil-nadu-aoi";
import {
  createDirectUavUploadSession,
  createUploadSessionSchema,
} from "@/lib/integrations/drone-upload";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = createUploadSessionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid UAV upload metadata", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (parsed.data.telemetry) {
      const aoi = validatePointInTamilNadu(
        parsed.data.telemetry.longitude,
        parsed.data.telemetry.latitude
      );
      if (!aoi.withinTamilNadu) {
        return NextResponse.json(
          {
            error: "UAV GNSS position lies outside the Tamil Nadu AOI.",
            details: aoi.reason,
          },
          { status: 400 }
        );
      }
    }

    const session = await createDirectUavUploadSession(parsed.data);
    await repository.addDroneAsset(session.assetDraft);

    await repository.addObservation({
      id: crypto.randomUUID(),
      eventId: parsed.data.eventId,
      source: `UAV Upload (${session.assetDraft.fileName})`,
      dataType: session.assetDraft.mediaType === "video" ? "uav_video" : "uav_image",
      observationTimestamp: session.assetDraft.captureTimestamp,
      acquisitionTimestamp: session.assetDraft.captureTimestamp,
      ingestionTimestamp: session.assetDraft.ingestionTimestamp,
      processingStatus: "ingested",
      evidenceRef: session.assetDraft.id,
      provenanceMode: session.uploadMode === "supabase_signed_url" ? "RECENT" : "DEMO",
    });

    return NextResponse.json(session, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Upload session creation failed" },
      { status: 500 }
    );
  }
}
