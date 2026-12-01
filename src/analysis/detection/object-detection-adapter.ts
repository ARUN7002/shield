import { z } from "zod";
import { georeferencePixelDetection } from "@/analysis/georeferencing";
import { repository } from "@/lib/database/repository";
import { fetchWithTimeoutAndRetry } from "@/lib/utilities/http";
import { getServerEnv } from "@/lib/validation/env";
import type {
  CameraIntrinsics,
  DetectionRecord,
  UavTelemetry,
} from "@/types";

export const objectDetectionInputSchema = z.object({
  eventId: z.string().min(1),
  droneAssetId: z.string().min(1),
  imageUrlOrDataUri: z.string().min(1),
  imageWidthPx: z.number().int().positive(),
  imageHeightPx: z.number().int().positive(),
  frameIndex: z.number().int().nonnegative().optional(),
  frameTimestampSec: z.number().nonnegative().optional(),
  captureTimestamp: z.string().datetime(),
  telemetry: z
    .object({
      latitude: z.number(),
      longitude: z.number(),
      altitudeMeters: z.number(),
      headingDeg: z.number(),
      cameraPitchDeg: z.number(),
      cameraRollDeg: z.number(),
      flightTimestamp: z.string(),
      batteryPct: z.number().optional(),
      source: z.enum(["exif", "mavlink", "manual", "demo"]),
    })
    .optional()
    .nullable(),
  cameraIntrinsics: z
    .object({
      focalLengthMm: z.number().positive(),
      sensorWidthMm: z.number().positive(),
      sensorHeightMm: z.number().positive(),
      imageWidthPx: z.number().int().positive(),
      imageHeightPx: z.number().int().positive(),
    })
    .optional()
    .nullable(),
  useDemoSample: z.boolean().default(false),
});

const detectionProviderResponseSchema = z.object({
  modelName: z.string().default("RT-DETR-Aerial"),
  modelVersion: z.string().default("1.0.0"),
  detections: z.array(
    z.object({
      objectClass: z.enum([
        "person",
        "vehicle",
        "building",
        "flooded_region",
        "damaged_structure",
        "affected_road",
      ]),
      confidence: z.number().min(0).max(1),
      bboxPx: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    })
  ),
});

export interface ObjectDetectionResult {
  status:
    | "LIVE"
    | "DEMO"
    | "not_configured"
    | "VALIDATION_ERROR"
    | "UNAVAILABLE";
  executionTimeMs: number;
  detections: DetectionRecord[];
  georeferencedCount: number;
  rejectedOutsideTamilNaduCount: number;
  message: string;
}

/**
 * RT-DETR UAV object detection adapter.
 * Converts bounding boxes into WGS84 coordinates ONLY when valid UAV telemetry + camera intrinsics exist.
 */
export async function runObjectDetectionAdapter(
  rawInput: unknown
): Promise<ObjectDetectionResult> {
  const start = Date.now();
  const parsedInput = objectDetectionInputSchema.safeParse(rawInput);

  if (!parsedInput.success) {
    return {
      status: "VALIDATION_ERROR",
      executionTimeMs: Date.now() - start,
      detections: [],
      georeferencedCount: 0,
      rejectedOutsideTamilNaduCount: 0,
      message: `Invalid detection request: ${parsedInput.error.issues.map((i) => i.message).join("; ")}`,
    };
  }

  const input = parsedInput.data;
  const env = getServerEnv();

  const applyGeoreferencing = (
    rawDetections: Array<{
      objectClass: DetectionRecord["objectClass"];
      confidence: number;
      bboxPx: [number, number, number, number];
    }>,
    modelName: string,
    modelVersion: string,
    provenanceMode: DetectionRecord["provenanceMode"]
  ): {
    records: DetectionRecord[];
    georeferencedCount: number;
    rejectedOutsideTamilNaduCount: number;
  } => {
    let georeferencedCount = 0;
    let rejectedOutsideTamilNaduCount = 0;
    const records: DetectionRecord[] = [];

    for (const det of rawDetections) {
      const geo = georeferencePixelDetection({
        bboxPx: det.bboxPx,
        telemetry: input.telemetry as UavTelemetry | null | undefined,
        intrinsics: input.cameraIntrinsics as CameraIntrinsics | null | undefined,
      });

      if (geo.georeferenced) {
        if (geo.withinTamilNadu === false) {
          rejectedOutsideTamilNaduCount += 1;
        } else {
          georeferencedCount += 1;
        }
      }

      records.push({
        id: crypto.randomUUID(),
        eventId: input.eventId,
        droneAssetId: input.droneAssetId,
        objectClass: det.objectClass,
        confidence: det.confidence,
        bboxPx: det.bboxPx,
        frameIndex: input.frameIndex,
        frameTimestampSec: input.frameTimestampSec,
        imageWidthPx: input.imageWidthPx,
        imageHeightPx: input.imageHeightPx,
        georeferenced: geo.georeferenced,
        georeferencingMethod: geo.method,
        uncertaintyMeters: geo.uncertaintyMeters,
        coordinates: geo.coordinates,
        withinTamilNadu: geo.withinTamilNadu,
        district: geo.district,
        modelName,
        modelVersion,
        provenanceMode,
        detectedAt: input.captureTimestamp,
      });
    }

    return { records, georeferencedCount, rejectedOutsideTamilNaduCount };
  };

  if (!env.OBJECT_DETECTION_URL) {
    const executionTimeMs = Date.now() - start;

    if (input.useDemoSample && env.ALLOW_DEMO_FALLBACK) {
      const sampleRaw = [
        {
          objectClass: "person" as const,
          confidence: 0.86,
          bboxPx: [
            Math.round(input.imageWidthPx * 0.25),
            Math.round(input.imageHeightPx * 0.35),
            44,
            82,
          ] as [number, number, number, number],
        },
        {
          objectClass: "vehicle" as const,
          confidence: 0.91,
          bboxPx: [
            Math.round(input.imageWidthPx * 0.58),
            Math.round(input.imageHeightPx * 0.52),
            105,
            68,
          ] as [number, number, number, number],
        },
      ];

      const { records, georeferencedCount, rejectedOutsideTamilNaduCount } =
        applyGeoreferencing(
          sampleRaw,
          "RT-DETR-L-Aerial (Explicit Demo Sample)",
          "demo-1.0",
          "DEMO"
        );

      await repository.addDetections(records);
      await repository.recordModelExecution({
        id: crypto.randomUUID(),
        eventId: input.eventId,
        modelType: "object_detection",
        adapterName: "RT-DETR-L-Aerial (Demo Sample)",
        executionStatus: "fallback_demo",
        executionTimeMs,
        confidenceAvg: 0.885,
        executedAt: new Date().toISOString(),
      });

      return {
        status: "DEMO",
        executionTimeMs,
        detections: records,
        georeferencedCount,
        rejectedOutsideTamilNaduCount,
        message:
          "OBJECT_DETECTION_URL is not configured; generated explicitly labelled DEMO detections. Georeferencing applied only where valid UAV telemetry & intrinsics were provided.",
      };
    }

    await repository.recordModelExecution({
      id: crypto.randomUUID(),
      eventId: input.eventId,
      modelType: "object_detection",
      adapterName: "RT-DETR-Aerial",
      executionStatus: "external_inference_required",
      executionTimeMs,
      errorMessage: "OBJECT_DETECTION_URL not configured",
      executedAt: new Date().toISOString(),
    });

    return {
      status: "not_configured",
      executionTimeMs,
      detections: [],
      georeferencedCount: 0,
      rejectedOutsideTamilNaduCount: 0,
      message:
        "not_configured: Real UAV object detection inference is not connected (set OBJECT_DETECTION_URL and INFERENCE_API_TOKEN).",
    };
  }

  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (env.INFERENCE_API_TOKEN) {
      headers.Authorization = `Bearer ${env.INFERENCE_API_TOKEN}`;
    }

    const res = await fetchWithTimeoutAndRetry(
      "Object Detection Inference",
      env.OBJECT_DETECTION_URL,
      {
        method: "POST",
        headers,
        body: JSON.stringify(input),
        timeoutMs: 20_000,
        retries: 1,
      }
    );

    if (!res.ok) {
      return {
        status: "UNAVAILABLE",
        executionTimeMs: Date.now() - start,
        detections: [],
        georeferencedCount: 0,
        rejectedOutsideTamilNaduCount: 0,
        message: `Object detection endpoint returned HTTP ${res.status}`,
      };
    }

    const parsed = detectionProviderResponseSchema.parse(await res.json());
    const { records, georeferencedCount, rejectedOutsideTamilNaduCount } =
      applyGeoreferencing(
        parsed.detections,
        parsed.modelName,
        parsed.modelVersion,
        "LIVE"
      );

    await repository.addDetections(records);
    const executionTimeMs = Date.now() - start;
    await repository.recordModelExecution({
      id: crypto.randomUUID(),
      eventId: input.eventId,
      modelType: "object_detection",
      adapterName: parsed.modelName,
      executionStatus: "success",
      executionTimeMs,
      confidenceAvg:
        records.length > 0
          ? records.reduce((s, r) => s + r.confidence, 0) / records.length
          : null,
      executedAt: new Date().toISOString(),
    });

    return {
      status: "LIVE",
      executionTimeMs,
      detections: records,
      georeferencedCount,
      rejectedOutsideTamilNaduCount,
      message: `Detected ${records.length} object(s); ${georeferencedCount} georeferenced within Tamil Nadu.`,
    };
  } catch (err) {
    const executionTimeMs = Date.now() - start;
    const message =
      err instanceof Error ? err.message : "Object detection inference failed";
    await repository.recordModelExecution({
      id: crypto.randomUUID(),
      eventId: input.eventId,
      modelType: "object_detection",
      adapterName: "RT-DETR-Aerial",
      executionStatus: "failed",
      executionTimeMs,
      errorMessage: message,
      executedAt: new Date().toISOString(),
    });
    return {
      status: "UNAVAILABLE",
      executionTimeMs,
      detections: [],
      georeferencedCount: 0,
      rejectedOutsideTamilNaduCount: 0,
      message,
    };
  }
}
