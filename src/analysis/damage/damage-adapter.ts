import { z } from "zod";
import { repository } from "@/lib/database/repository";
import {
  calculateAreaSqMeters,
  validateGeometryInTamilNadu,
} from "@/lib/geospatial/tamil-nadu-aoi";
import { fetchWithTimeoutAndRetry } from "@/lib/utilities/http";
import { getServerEnv } from "@/lib/validation/env";
import type { DamageAssessmentRecord } from "@/types";

export const damageAssessmentInputSchema = z.object({
  eventId: z.string().min(1),
  preEvidenceRef: z.string().optional(),
  postEvidenceRef: z.string().min(1),
  buildingFootprints: z
    .array(
      z.object({
        buildingRef: z.string().optional(),
        locality: z.string().optional(),
        footprint: z.object({
          type: z.literal("Polygon"),
          coordinates: z.any(),
        }),
      })
    )
    .default([]),
  useDemoSample: z.boolean().default(false),
});

const damageProviderResponseSchema = z.object({
  modelName: z.string().default("xView2-Baseline-ResNet"),
  assessments: z.array(
    z.object({
      buildingRef: z.string().optional(),
      locality: z.string().optional(),
      damageClass: z.enum([
        "no-damage",
        "minor-damage",
        "major-damage",
        "destroyed",
        "unclassified",
      ]),
      confidence: z.number().min(0).max(1),
      uncertaintyReason: z.string().optional(),
      footprint: z.object({
        type: z.literal("Polygon"),
        coordinates: z.any(),
      }),
    })
  ),
});

export interface DamageAssessmentResult {
  status:
    | "LIVE"
    | "DEMO"
    | "not_configured"
    | "VALIDATION_ERROR"
    | "UNAVAILABLE";
  executionTimeMs: number;
  assessments: DamageAssessmentRecord[];
  message: string;
}

/**
 * xView2 pre/post-disaster building damage assessment adapter.
 */
export async function runBuildingDamageAssessmentAdapter(
  rawInput: unknown
): Promise<DamageAssessmentResult> {
  const start = Date.now();
  const parsedInput = damageAssessmentInputSchema.safeParse(rawInput);

  if (!parsedInput.success) {
    return {
      status: "VALIDATION_ERROR",
      executionTimeMs: Date.now() - start,
      assessments: [],
      message: `Invalid damage assessment input: ${parsedInput.error.issues.map((i) => i.message).join("; ")}`,
    };
  }

  const input = parsedInput.data;
  const env = getServerEnv();

  if (!env.DAMAGE_INFERENCE_URL) {
    const executionTimeMs = Date.now() - start;
    if (input.useDemoSample && env.ALLOW_DEMO_FALLBACK) {
      const existing = await repository.listDamageAssessments(input.eventId);
      await repository.recordModelExecution({
        id: crypto.randomUUID(),
        eventId: input.eventId,
        modelType: "damage_assessment",
        adapterName: "xView2-Siamese (Demo Sample)",
        executionStatus: "fallback_demo",
        executionTimeMs,
        executedAt: new Date().toISOString(),
      });
      return {
        status: "DEMO",
        executionTimeMs,
        assessments: existing,
        message:
          "DAMAGE_INFERENCE_URL is not configured; returning explicitly labelled DEMO damage records.",
      };
    }

    await repository.recordModelExecution({
      id: crypto.randomUUID(),
      eventId: input.eventId,
      modelType: "damage_assessment",
      adapterName: "xView2-Siamese",
      executionStatus: "external_inference_required",
      executionTimeMs,
      errorMessage: "DAMAGE_INFERENCE_URL not configured",
      executedAt: new Date().toISOString(),
    });
    return {
      status: "not_configured",
      executionTimeMs,
      assessments: [],
      message:
        "not_configured: Real building damage inference is not connected (set DAMAGE_INFERENCE_URL and INFERENCE_API_TOKEN).",
    };
  }

  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (env.INFERENCE_API_TOKEN) {
      headers.Authorization = `Bearer ${env.INFERENCE_API_TOKEN}`;
    }

    const res = await fetchWithTimeoutAndRetry(
      "Damage Assessment Inference",
      env.DAMAGE_INFERENCE_URL,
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
        assessments: [],
        message: `Damage inference endpoint returned HTTP ${res.status}`,
      };
    }

    const parsed = damageProviderResponseSchema.parse(await res.json());
    const validRecords: DamageAssessmentRecord[] = [];
    const now = new Date().toISOString();

    for (const item of parsed.assessments) {
      const aoi = validateGeometryInTamilNadu(item.footprint);
      if (!aoi.withinTamilNadu) continue;
      validRecords.push({
        id: crypto.randomUUID(),
        eventId: input.eventId,
        buildingRef: item.buildingRef,
        damageClass: item.damageClass,
        confidence: item.confidence,
        uncertaintyReason: item.uncertaintyReason,
        preEvidenceRef: input.preEvidenceRef,
        postEvidenceRef: input.postEvidenceRef,
        district: aoi.district ?? "Chennai",
        locality: item.locality,
        footprint: item.footprint,
        areaSqMeters: calculateAreaSqMeters(item.footprint),
        modelName: parsed.modelName,
        provenanceMode: "LIVE",
        assessedAt: now,
      });
    }

    await repository.addDamageAssessments(validRecords);
    const executionTimeMs = Date.now() - start;
    await repository.recordModelExecution({
      id: crypto.randomUUID(),
      eventId: input.eventId,
      modelType: "damage_assessment",
      adapterName: parsed.modelName,
      executionStatus: "success",
      executionTimeMs,
      confidenceAvg:
        validRecords.length > 0
          ? validRecords.reduce((s, r) => s + r.confidence, 0) /
            validRecords.length
          : null,
      executedAt: now,
    });

    return {
      status: "LIVE",
      executionTimeMs,
      assessments: validRecords,
      message: `Assessed ${validRecords.length} structure footprints inside Tamil Nadu.`,
    };
  } catch (err) {
    return {
      status: "UNAVAILABLE",
      executionTimeMs: Date.now() - start,
      assessments: [],
      message:
        err instanceof Error ? err.message : "Damage assessment inference failed",
    };
  }
}
