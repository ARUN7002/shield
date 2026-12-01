import { z } from "zod";
import { repository } from "@/lib/database/repository";
import {
  calculateAreaSqKm,
  validateGeometryInTamilNadu,
} from "@/lib/geospatial/tamil-nadu-aoi";
import { fetchWithTimeoutAndRetry } from "@/lib/utilities/http";
import { getServerEnv } from "@/lib/validation/env";
import type { FloodPolygonFeature } from "@/types";

export const floodInferenceInputSchema = z.object({
  eventId: z.string().min(1),
  productId: z.string().min(1),
  sensorType: z.enum(["SAR", "RGB", "OPTICAL"]),
  polarizations: z.array(z.string()).default([]),
  acquisitionTimestamp: z.string().datetime(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  georeferencingTransform: z
    .object({
      crs: z.string().default("EPSG:4326"),
      pixelSizeMeters: z.number().positive(),
    })
    .optional(),
  imageBase64OrUrl: z.string().optional(),
  useDemoSample: z.boolean().default(false),
});

export type FloodInferenceInput = z.infer<typeof floodInferenceInputSchema>;

const floodInferenceResponseSchema = z.object({
  modelName: z.string().default("Kerala-Flood-UNet-SAR"),
  polygons: z.array(
    z.object({
      locality: z.string().default("Mapped Flood Zone"),
      confidence: z.number().min(0).max(1),
      estimatedDepthMeters: z.number().nonnegative().nullable().optional(),
      geometry: z.object({
        type: z.enum(["Polygon", "MultiPolygon"]),
        coordinates: z.any(),
      }),
    })
  ),
});

export interface FloodInferenceResult {
  status:
    | "LIVE"
    | "DEMO"
    | "not_configured"
    | "VALIDATION_ERROR"
    | "UNAVAILABLE";
  modelStatus: "connected" | "not_configured" | "error";
  executionTimeMs: number;
  polygons: FloodPolygonFeature[];
  totalAreaSqKm: number;
  message: string;
}

/**
 * Sentinel-1 SAR VV/VH flood segmentation adapter (referencing Kerala_flood_mapping U-Net).
 * Strictly rejects ordinary RGB imagery as invalid SAR input.
 */
export async function runFloodSegmentationAdapter(
  rawInput: unknown
): Promise<FloodInferenceResult> {
  const start = Date.now();
  const parsedInput = floodInferenceInputSchema.safeParse(rawInput);

  if (!parsedInput.success) {
    return {
      status: "VALIDATION_ERROR",
      modelStatus: "error",
      executionTimeMs: Date.now() - start,
      polygons: [],
      totalAreaSqKm: 0,
      message: `Invalid flood input: ${parsedInput.error.issues.map((i) => i.message).join("; ")}`,
    };
  }

  const input = parsedInput.data;

  // Reject ordinary RGB or non-SAR images
  if (input.sensorType !== "SAR") {
    const executionTimeMs = Date.now() - start;
    await repository.recordModelExecution({
      id: crypto.randomUUID(),
      eventId: input.eventId,
      modelType: "flood_segmentation",
      adapterName: "Sentinel1-SAR-UNet",
      executionStatus: "validation_error",
      executionTimeMs,
      errorMessage: `Rejected ${input.sensorType} input: Sentinel-1 SAR (VV/VH) required.`,
      executedAt: new Date().toISOString(),
    });
    return {
      status: "VALIDATION_ERROR",
      modelStatus: "error",
      executionTimeMs,
      polygons: [],
      totalAreaSqKm: 0,
      message:
        "Invalid sensor input: Ordinary RGB/Optical images cannot be processed as Sentinel-1 SAR VV/VH flood segmentation input.",
    };
  }

  const hasValidPolarization = input.polarizations.some((p) =>
    ["VV", "VH"].includes(p.toUpperCase())
  );
  if (!hasValidPolarization) {
    return {
      status: "VALIDATION_ERROR",
      modelStatus: "error",
      executionTimeMs: Date.now() - start,
      polygons: [],
      totalAreaSqKm: 0,
      message:
        "Sentinel-1 SAR input must include VV or VH polarisation metadata.",
    };
  }

  const env = getServerEnv();
  if (!env.FLOOD_INFERENCE_URL) {
    const executionTimeMs = Date.now() - start;
    if (input.useDemoSample && env.ALLOW_DEMO_FALLBACK) {
      const demoPolygons = await repository.listFloodPolygons(input.eventId);
      const totalAreaSqKm = Number(
        demoPolygons.reduce((s, p) => s + p.areaSqKm, 0).toFixed(4)
      );
      await repository.recordModelExecution({
        id: crypto.randomUUID(),
        eventId: input.eventId,
        modelType: "flood_segmentation",
        adapterName: "Sentinel1-SAR-UNet (Demo Sample)",
        executionStatus: "fallback_demo",
        executionTimeMs,
        confidenceAvg:
          demoPolygons.length > 0
            ? demoPolygons.reduce((s, p) => s + p.confidence, 0) /
              demoPolygons.length
            : null,
        executedAt: new Date().toISOString(),
      });
      return {
        status: "DEMO",
        modelStatus: "not_configured",
        executionTimeMs,
        polygons: demoPolygons,
        totalAreaSqKm,
        message:
          "FLOOD_INFERENCE_URL is not configured; returning explicitly labelled DEMO historical sample polygons (not live model predictions).",
      };
    }

    await repository.recordModelExecution({
      id: crypto.randomUUID(),
      eventId: input.eventId,
      modelType: "flood_segmentation",
      adapterName: "Sentinel1-SAR-UNet",
      executionStatus: "external_inference_required",
      executionTimeMs,
      errorMessage: "FLOOD_INFERENCE_URL not configured",
      executedAt: new Date().toISOString(),
    });
    return {
      status: "not_configured",
      modelStatus: "not_configured",
      executionTimeMs,
      polygons: [],
      totalAreaSqKm: 0,
      message:
        "not_configured: Real flood segmentation inference is not connected (set FLOOD_INFERENCE_URL and INFERENCE_API_TOKEN).",
    };
  }

  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (env.INFERENCE_API_TOKEN) {
      headers.Authorization = `Bearer ${env.INFERENCE_API_TOKEN}`;
    }

    const res = await fetchWithTimeoutAndRetry(
      "Flood Inference",
      env.FLOOD_INFERENCE_URL,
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
        modelStatus: "error",
        executionTimeMs: Date.now() - start,
        polygons: [],
        totalAreaSqKm: 0,
        message: `Flood inference endpoint returned HTTP ${res.status}`,
      };
    }

    const parsed = floodInferenceResponseSchema.parse(await res.json());
    const validPolygons: FloodPolygonFeature[] = [];

    for (const poly of parsed.polygons) {
      const aoi = validateGeometryInTamilNadu(poly.geometry);
      if (!aoi.withinTamilNadu) continue; // Reject detections outside Tamil Nadu
      const areaSqKm = calculateAreaSqKm(poly.geometry);
      const feature: FloodPolygonFeature = {
        id: crypto.randomUUID(),
        eventId: input.eventId,
        district: aoi.district ?? "Chennai",
        locality: poly.locality,
        areaSqKm,
        estimatedDepthMeters: poly.estimatedDepthMeters ?? null,
        depthMeasured: typeof poly.estimatedDepthMeters === "number",
        confidence: poly.confidence,
        source: `${parsed.modelName} (${input.productId})`,
        acquisitionTimestamp: input.acquisitionTimestamp,
        provenanceMode: "LIVE",
        geometry: poly.geometry,
      };
      validPolygons.push(feature);
      await repository.addFloodPolygon(feature);
    }

    const executionTimeMs = Date.now() - start;
    const totalAreaSqKm = Number(
      validPolygons.reduce((s, p) => s + p.areaSqKm, 0).toFixed(4)
    );
    await repository.recordModelExecution({
      id: crypto.randomUUID(),
      eventId: input.eventId,
      modelType: "flood_segmentation",
      adapterName: parsed.modelName,
      executionStatus: "success",
      executionTimeMs,
      confidenceAvg:
        validPolygons.length > 0
          ? validPolygons.reduce((s, p) => s + p.confidence, 0) /
            validPolygons.length
          : null,
      executedAt: new Date().toISOString(),
    });

    return {
      status: "LIVE",
      modelStatus: "connected",
      executionTimeMs,
      polygons: validPolygons,
      totalAreaSqKm,
      message: `Generated ${validPolygons.length} Tamil Nadu flood polygons (${totalAreaSqKm} sq km).`,
    };
  } catch (err) {
    const executionTimeMs = Date.now() - start;
    const message = err instanceof Error ? err.message : "Flood inference error";
    await repository.recordModelExecution({
      id: crypto.randomUUID(),
      eventId: input.eventId,
      modelType: "flood_segmentation",
      adapterName: "Sentinel1-SAR-UNet",
      executionStatus: "failed",
      executionTimeMs,
      errorMessage: message,
      executedAt: new Date().toISOString(),
    });
    return {
      status: "UNAVAILABLE",
      modelStatus: "error",
      executionTimeMs,
      polygons: [],
      totalAreaSqKm: 0,
      message,
    };
  }
}
