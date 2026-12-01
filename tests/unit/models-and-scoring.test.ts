import { beforeEach, describe, expect, it } from "vitest";
import { runDisasterAssessmentWorkflow } from "@/agents/graph";
import { calculateDeterministicRiskScore } from "@/agents/risk-scoring";
import { runBuildingDamageAssessmentAdapter } from "@/analysis/damage/damage-adapter";
import { runObjectDetectionAdapter } from "@/analysis/detection/object-detection-adapter";
import { runFloodSegmentationAdapter } from "@/analysis/flood/flood-adapter";
import { repository, resetInMemoryStoreForTests } from "@/lib/database/repository";
import { CHENNAI_HISTORICAL_EVENT_ID } from "@/lib/database/seed-data";
import { buildEventCsvExport, sanitizeCsvCell } from "@/lib/utilities/export";
import { resetServerEnvCacheForTests } from "@/lib/validation/env";

describe("AI Model Adapters, Risk Scoring, Alerts, CSV Safety & LangGraph Workflow", () => {
  beforeEach(() => {
    resetInMemoryStoreForTests();
    resetServerEnvCacheForTests();
    delete process.env.FLOOD_INFERENCE_URL;
    delete process.env.OBJECT_DETECTION_URL;
    delete process.env.DAMAGE_INFERENCE_URL;
    delete process.env.GEMINI_API_KEY;
  });

  it("rejects ordinary RGB imagery in the Sentinel-1 SAR flood adapter", async () => {
    const res = await runFloodSegmentationAdapter({
      eventId: CHENNAI_HISTORICAL_EVENT_ID,
      productId: "IMG_RGB_DRONE",
      sensorType: "RGB",
      polarizations: [],
      acquisitionTimestamp: "2023-12-05T00:32:11Z",
      bbox: [80.1, 12.9, 80.3, 13.1],
    });
    expect(res.status).toBe("VALIDATION_ERROR");
    expect(res.message).toContain("RGB");
  });

  it("reports not_configured when model endpoints are unconfigured and demo fallback is disabled", async () => {
    const floodRes = await runFloodSegmentationAdapter({
      eventId: CHENNAI_HISTORICAL_EVENT_ID,
      productId: "S1A_TEST",
      sensorType: "SAR",
      polarizations: ["VV", "VH"],
      acquisitionTimestamp: "2023-12-05T00:32:11Z",
      bbox: [80.1, 12.9, 80.3, 13.1],
      useDemoSample: false,
    });
    expect(floodRes.status).toBe("not_configured");

    const detRes = await runObjectDetectionAdapter({
      eventId: CHENNAI_HISTORICAL_EVENT_ID,
      droneAssetId: "uav-1",
      imageUrlOrDataUri: "demo/test.jpg",
      imageWidthPx: 1280,
      imageHeightPx: 720,
      captureTimestamp: "2023-12-05T07:15:00Z",
      useDemoSample: false,
    });
    expect(detRes.status).toBe("not_configured");

    const dmgRes = await runBuildingDamageAssessmentAdapter({
      eventId: CHENNAI_HISTORICAL_EVENT_ID,
      postEvidenceRef: "sat-1",
      useDemoSample: false,
    });
    expect(dmgRes.status).toBe("not_configured");
  });

  it("computes transparent deterministic risk scores with caveats and no entrapment claims", () => {
    const score = calculateDeterministicRiskScore({
      floodAreaSqKm: 14.8,
      depthMeasured: false,
      estimatedDepthMeters: null,
      personDetectionsRequiringVerification: 2,
      vehicleDetections: 1,
      maxDamageClass: "major-damage",
      nearestHospitalDistanceKm: 4.5,
      allCandidateRoadsBlockedOrUncertain: true,
      observationAgeHours: 3,
      avgConfidence: 0.88,
    });
    expect(score.totalScore).toBeGreaterThan(50);
    expect(score.factors).toHaveLength(6);
    expect(score.caveats.some((c) => c.includes("not proof of entrapment"))).toBe(true);
    expect(score.caveats.some((c) => c.includes("depth was not directly measured"))).toBe(
      true
    );
  });

  it("deduplicates repeated alerts at the same coordinates and rejects alerts outside Tamil Nadu", async () => {
    const first = await repository.upsertAlertWithDeduplication({
      eventId: CHENNAI_HISTORICAL_EVENT_ID,
      severity: "high",
      detectionType: "UAV person detection",
      coordinates: [80.2214, 12.9718],
      district: "Chennai",
      observedAt: "2023-12-05T07:15:00Z",
      source: "RT-DETR",
      confidence: 0.85,
      evidenceRef: "det-1",
    });
    expect(first.deduplicated).toBe(false);

    const second = await repository.upsertAlertWithDeduplication({
      eventId: CHENNAI_HISTORICAL_EVENT_ID,
      severity: "high",
      detectionType: "UAV person detection",
      coordinates: [80.22141, 12.97181],
      district: "Chennai",
      observedAt: "2023-12-05T07:16:00Z",
      source: "RT-DETR",
      confidence: 0.91,
      evidenceRef: "det-2",
    });
    expect(second.deduplicated).toBe(true);
    expect(second.alert.occurrenceCount).toBe(2);

    await expect(
      repository.upsertAlertWithDeduplication({
        eventId: CHENNAI_HISTORICAL_EVENT_ID,
        severity: "high",
        detectionType: "UAV person detection",
        coordinates: [77.5946, 12.9716], // Bengaluru
        district: "Bengaluru",
        observedAt: "2023-12-05T07:16:00Z",
        source: "RT-DETR",
        confidence: 0.9,
        evidenceRef: "det-out",
      })
    ).rejects.toThrow(/outside Tamil Nadu/);
  });

  it("sanitizes CSV cells against spreadsheet formula injection", () => {
    expect(sanitizeCsvCell("=CMD('calc')")).toBe(`"'=CMD('calc')"`);
    expect(sanitizeCsvCell("+1+2")).toBe(`"'+1+2"`);
    expect(sanitizeCsvCell("-10")).toBe(`"'-10"`);
    expect(sanitizeCsvCell("@SUM(A1)")).toBe(`"'@SUM(A1)"`);
    expect(sanitizeCsvCell("  =1+1")).toBe(`"'  =1+1"`);
    expect(sanitizeCsvCell('Velachery "South"')).toBe(`"Velachery ""South"""`);

    const csv = buildEventCsvExport({
      event: {
        id: "ev-1",
        eventCode: "=EV1",
        title: "Test",
        disasterType: "flood",
        mode: "DEMO",
        district: "Chennai",
        aoiName: "Velachery",
        status: "active",
        severity: "high",
        startedAt: "2023-12-05T00:00:00Z",
        bbox: [80.1, 12.9, 80.3, 13.1],
        summary: "",
        metadata: {},
      },
      floodPolygons: [],
      detections: [],
      damageAssessments: [],
      alerts: [],
    });
    expect(csv).toContain("record_type");
  });

  it("executes the bounded 8-node LangGraph workflow deterministically without Gemini key", async () => {
    const finalState = await runDisasterAssessmentWorkflow({
      eventId: CHENNAI_HISTORICAL_EVENT_ID,
      districtFilter: "Chennai",
      useDemoSample: true,
    });

    expect(finalState.event?.district).toBe("Chennai");
    expect(finalState.floodPolygons.length).toBeGreaterThan(0);
    expect(finalState.recommendations.length).toBeGreaterThan(0);
    expect(finalState.recommendations[0].reviewStatus).toBe("pending_review");
    expect(finalState.recommendations[0].autoDispatchProhibited).toBe(true);
    expect(finalState.traceLog.length).toBeGreaterThanOrEqual(6);
    expect(finalState.executiveBrief).toContain("human review");
  });
});
