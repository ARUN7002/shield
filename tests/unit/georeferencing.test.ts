import { describe, expect, it } from "vitest";
import {
  evaluateGeoreferencingAccuracy,
  georeferencePixelDetection,
} from "@/analysis/georeferencing";

describe("UAV Real-World Georeferencing & 10m Accuracy Evaluator", () => {
  const sampleIntrinsics = {
    focalLengthMm: 24,
    sensorWidthMm: 35.9,
    sensorHeightMm: 24,
    imageWidthPx: 1920,
    imageHeightPx: 1080,
  };

  const chennaiTelemetry = {
    latitude: 12.9718,
    longitude: 80.2214,
    altitudeMeters: 100,
    headingDeg: 0,
    cameraPitchDeg: -90,
    cameraRollDeg: 0,
    flightTimestamp: "2023-12-05T07:15:00Z",
    source: "mavlink" as const,
  };

  it("never treats pixel coordinates as GPS when telemetry or intrinsics are missing", () => {
    const noTel = georeferencePixelDetection({
      bboxPx: [400, 300, 50, 80],
      telemetry: null,
      intrinsics: sampleIntrinsics,
    });
    expect(noTel.georeferenced).toBe(false);
    expect(noTel.coordinates).toBeUndefined();

    const noInt = georeferencePixelDetection({
      bboxPx: [400, 300, 50, 80],
      telemetry: chennaiTelemetry,
      intrinsics: null,
    });
    expect(noInt.georeferenced).toBe(false);
  });

  it("projects center pixel to UAV nadir GPS coordinate and offsets edge pixels accurately", () => {
    // Bounding box centered exactly at principal point (960, 540)
    const centerResult = georeferencePixelDetection({
      bboxPx: [940, 520, 40, 40],
      telemetry: chennaiTelemetry,
      intrinsics: sampleIntrinsics,
    });
    expect(centerResult.georeferenced).toBe(true);
    expect(centerResult.withinTamilNadu).toBe(true);
    expect(centerResult.district).toBe("Chennai");
    expect(centerResult.coordinates?.[0]).toBeCloseTo(80.2214, 5);
    expect(centerResult.coordinates?.[1]).toBeCloseTo(12.9718, 5);

    // Bounding box shifted right (east when heading=0) should increase longitude
    const rightResult = georeferencePixelDetection({
      bboxPx: [1500, 520, 40, 40],
      telemetry: chennaiTelemetry,
      intrinsics: sampleIntrinsics,
    });
    expect(rightResult.georeferenced).toBe(true);
    expect(rightResult.coordinates![0]).toBeGreaterThan(chennaiTelemetry.longitude);
  });

  it("rejects camera rays pointing at or above horizon", () => {
    const horizon = georeferencePixelDetection({
      bboxPx: [960, 100, 40, 40],
      telemetry: { ...chennaiTelemetry, cameraPitchDeg: 5 },
      intrinsics: sampleIntrinsics,
    });
    expect(horizon.georeferenced).toBe(false);
    expect(horizon.method).toBe("ray_above_horizon");
  });

  it("evaluates ground-truth pairs against the 10-metre mean positional error target", () => {
    const passReport = evaluateGeoreferencingAccuracy([
      {
        id: "gcp-1",
        predicted: [80.2214, 12.9718],
        groundTruth: [80.22143, 12.97182], // ~3.9m
      },
      {
        id: "gcp-2",
        predicted: [80.0812, 12.9185],
        groundTruth: [80.08124, 12.91846], // ~6.2m
      },
    ]);
    expect(passReport.evaluatedAgainstVerifiedGroundTruth).toBe(true);
    expect(passReport.meanPositionalErrorMeters).toBeLessThanOrEqual(10);
    expect(passReport.meetsTarget).toBe(true);

    const failReport = evaluateGeoreferencingAccuracy([
      {
        id: "gcp-bad",
        predicted: [80.2214, 12.9718],
        groundTruth: [80.2230, 12.9718], // > 170m
      },
    ]);
    expect(failReport.meanPositionalErrorMeters).toBeGreaterThan(10);
    expect(failReport.meetsTarget).toBe(false);
  });
});
