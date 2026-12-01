import { z } from "zod";
import { invokeExternalInference } from "@/analysis/shared/inference-client";
import { repository } from "@/lib/database/repository";
import {
  calculateAreaSqKm,
  validateGeometryInTamilNadu,
} from "@/lib/geospatial/tamil-nadu-aoi";
import { getServerEnv } from "@/lib/validation/env";
import { geoJsonPolygonOrMultiPolygonSchema } from "@/lib/validation/geojson";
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
      geometry: geoJsonPolygonOrMultiPolygonSchema,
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
  if (!env.FLOOD_INFERENCE_URL && input.useDemoSample && env.ALLOW_DEMO_FALLBACK) {
    const demoPolygons = await repository.listFloodPolygons(input.eventId);
    const totalAreaSqKm = Number(
      demoPolygons.reduce((s, p) => s + p.areaSqKm, 0).toFixed(4)
    );
    const executionTimeMs = Date.now() - start;
    await repository.recordModelExecution({
      id: crypto.randomUUID(),
      eventId: input.eventId,
      modelType: "flood_segmentation",
      adapterName: "Sentinel1-SAR-UNet (Demo Sample)",
      executionStatus: "fallback_demo",
      executionTimeMs,
      confidenceAvg:
        demoPolygons.length > 0
          ? demoPolygons.reduce((s, p) => s + p.confidence, 0) / demoPolygons.length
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

  const outcome = await invokeExternalInference({
    eventId: input.eventId,
    modelType: "flood_segmentation",
    adapterLabel: "Sentinel1-SAR-UNet",
    endpointUrl: env.FLOOD_INFERENCE_URL || undefined,
    payload: input,
    responseSchema: floodInferenceResponseSchema,
  });

  if (!outcome.ok || !outcome.data) {
    return {
      status: outcome.status,
      modelStatus: outcome.status === "not_configured" ? "not_configured" : "error",
      executionTimeMs: outcome.executionTimeMs,
      polygons: [],
      totalAreaSqKm: 0,
      message: outcome.message,
    };
  }

  const validPolygons: FloodPolygonFeature[] = [];
  for (const poly of outcome.data.polygons) {
    const aoi = validateGeometryInTamilNadu(poly.geometry);
    if (!aoi.withinTamilNadu) continue;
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
      source: `${outcome.data.modelName} (${input.productId})`,
      acquisitionTimestamp: input.acquisitionTimestamp,
      provenanceMode: "LIVE",
      geometry: poly.geometry,
    };
    validPolygons.push(feature);
    await repository.addFloodPolygon(feature);
  }

  const totalAreaSqKm = Number(
    validPolygons.reduce((s, p) => s + p.areaSqKm, 0).toFixed(4)
  );
  await repository.recordModelExecution({
    id: crypto.randomUUID(),
    eventId: input.eventId,
    modelType: "flood_segmentation",
    adapterName: outcome.data.modelName,
    executionStatus: "success",
    executionTimeMs: outcome.executionTimeMs,
    confidenceAvg:
      validPolygons.length > 0
        ? validPolygons.reduce((s, p) => s + p.confidence, 0) / validPolygons.length
        : null,
    executedAt: new Date().toISOString(),
  });

  return {
    status: "LIVE",
    modelStatus: "connected",
    executionTimeMs: outcome.executionTimeMs,
    polygons: validPolygons,
    totalAreaSqKm,
    message: `Generated ${validPolygons.length} Tamil Nadu flood polygons (${totalAreaSqKm} sq km).`,
  };
}
