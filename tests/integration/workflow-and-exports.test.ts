import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as runAgentsPost } from "@/app/api/agents/run/route";
import { POST as detectPost } from "@/app/api/analysis/detect/route";
import { GET as dashboardGet } from "@/app/api/dashboard/route";
import { POST as uploadPost } from "@/app/api/drones/upload/route";
import { POST as createEventPost } from "@/app/api/events/route";
import { GET as exportGet } from "@/app/api/exports/route";
import { GET as healthGet } from "@/app/api/health/route";
import { PATCH as reviewRecPatch } from "@/app/api/recommendations/[id]/review/route";
import { resetInMemoryStoreForTests } from "@/lib/database/repository";
import { CHENNAI_HISTORICAL_EVENT_ID } from "@/lib/database/seed-data";
import { resetServerEnvCacheForTests } from "@/lib/validation/env";

describe("Complete Disaster Analysis API Workflow, Persistence & Exports", () => {
  beforeEach(() => {
    resetInMemoryStoreForTests();
    resetServerEnvCacheForTests();
  });

  it("executes full Chennai disaster workflow from event creation through LangGraph, human review, and GeoJSON/CSV export", async () => {
    // 1. Health endpoint reports honest credential/model status
    const healthRes = await healthGet();
    expect(healthRes.status).toBe(200);
    const healthBody = await healthRes.json();
    expect(healthBody.ok).toBe(true);
    expect(healthBody.region).toContain("Tamil Nadu");

    // 2. Reject invalid non-Tamil Nadu district on event creation
    const badEventRes = await createEventPost(
      new NextRequest("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Outside TN Event",
          district: "Bengaluru",
          aoiName: "Koramangala",
        }),
      })
    );
    expect(badEventRes.status).toBe(400);

    // 3. Create valid Tamil Nadu event
    const createRes = await createEventPost(
      new NextRequest("http://localhost/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Chennai Adyar Flood Assessment",
          district: "Chennai",
          aoiName: "Adyar Estuary",
          severity: "high",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const createdEvent = (await createRes.json()).event;
    expect(createdEvent.district).toBe("Chennai");

    // 4. Upload UAV metadata & georeferenced detection on historical Chennai scenario
    const uploadRes = await uploadPost(
      new NextRequest("http://localhost/api/drones/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: CHENNAI_HISTORICAL_EVENT_ID,
          fileName: "adyar_recon_frame.jpg",
          mimeType: "image/jpeg",
          fileSizeBytes: 185000,
          widthPx: 1920,
          heightPx: 1080,
          telemetry: {
            latitude: 13.014,
            longitude: 80.229,
            altitudeMeters: 90,
            headingDeg: 10,
            cameraPitchDeg: -85,
            cameraRollDeg: 0,
            flightTimestamp: "2023-12-05T07:30:00Z",
            source: "manual",
          },
          cameraIntrinsics: {
            focalLengthMm: 24,
            sensorWidthMm: 35.9,
            sensorHeightMm: 24,
            imageWidthPx: 1920,
            imageHeightPx: 1080,
          },
        }),
      })
    );
    expect(uploadRes.status).toBe(201);
    const uploadJson = await uploadRes.json();

    const detectRes = await detectPost(
      new NextRequest("http://localhost/api/analysis/detect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: CHENNAI_HISTORICAL_EVENT_ID,
          droneAssetId: uploadJson.assetDraft.id,
          imageUrlOrDataUri: uploadJson.storagePath,
          imageWidthPx: 1920,
          imageHeightPx: 1080,
          captureTimestamp: "2023-12-05T07:30:00Z",
          telemetry: uploadJson.assetDraft.telemetry,
          cameraIntrinsics: uploadJson.assetDraft.cameraIntrinsics,
          useDemoSample: true,
        }),
      })
    );
    expect(detectRes.status).toBe(200);
    const detectJson = await detectRes.json();
    expect(detectJson.georeferencedCount).toBeGreaterThan(0);

    // 5. Execute bounded LangGraph 8-node workflow
    const agentRes = await runAgentsPost(
      new NextRequest("http://localhost/api/agents/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: CHENNAI_HISTORICAL_EVENT_ID,
          districtFilter: "Chennai",
          useDemoSample: true,
        }),
      })
    );
    expect(agentRes.status).toBe(200);
    const agentJson = await agentRes.json();
    expect(agentJson.autoDispatchProhibited).toBe(true);
    expect(agentJson.recommendations.length).toBeGreaterThan(0);

    // 6. Human review sign-off on top recommendation
    const topRecId = agentJson.recommendations[0].id;
    const reviewRes = await reviewRecPatch(
      new NextRequest(`http://localhost/api/recommendations/${topRecId}/review`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reviewStatus: "accepted",
          reviewedBy: "TNSDMA Duty Officer",
          amendmentNotes: "Dispatch IRB team via OMR corridor after field check.",
        }),
      }),
      { params: Promise.resolve({ id: topRecId }) }
    );
    expect(reviewRes.status).toBe(200);
    const reviewJson = await reviewRes.json();
    expect(reviewJson.recommendation.reviewStatus).toBe("accepted");

    // 7. Verify dashboard persistence reflects updated records
    const dashRes = await dashboardGet(
      new NextRequest(
        `http://localhost/api/dashboard?eventId=${CHENNAI_HISTORICAL_EVENT_ID}&district=Chennai`
      )
    );
    expect(dashRes.status).toBe(200);
    const dashJson = await dashRes.json();
    expect(dashJson.events.some((e: { id: string }) => e.id === createdEvent.id)).toBe(
      true
    );
    expect(dashJson.recommendations[0].reviewStatus).toBe("accepted");

    // 8. Export EPSG:4326 GeoJSON & Safe CSV
    const geoRes = await exportGet(
      new NextRequest(
        `http://localhost/api/exports?eventId=${CHENNAI_HISTORICAL_EVENT_ID}&format=geojson`
      )
    );
    expect(geoRes.status).toBe(200);
    const geoJson = await geoRes.json();
    expect(geoJson.type).toBe("FeatureCollection");
    expect(geoJson.crs.properties.name).toBe("urn:ogc:def:crs:EPSG::4326");
    expect(geoJson.features.length).toBeGreaterThan(0);

    const csvRes = await exportGet(
      new NextRequest(
        `http://localhost/api/exports?eventId=${CHENNAI_HISTORICAL_EVENT_ID}&format=csv`
      )
    );
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain("record_type");
    expect(csvText).toContain("TN-CHN-2023-MICHAUNG");
  });
});
