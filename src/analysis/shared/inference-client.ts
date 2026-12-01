import type { z } from "zod";
import { repository } from "@/lib/database/repository";
import { fetchWithTimeoutAndRetry, redactSensitiveText } from "@/lib/utilities/http";
import { getServerEnv } from "@/lib/validation/env";
import type { ModelExecutionRecord } from "@/types";

export interface ExternalInferenceCallOutcome<T> {
  ok: boolean;
  status: "LIVE" | "not_configured" | "UNAVAILABLE";
  data?: T;
  executionTimeMs: number;
  message: string;
}

/**
 * Shared server-side client for external AI/ML inference endpoints.
 * Handles auth header attachment, timeouts, retries, Zod response validation,
 * secret redaction, and persistent ModelExecutionRecord logging.
 */
export async function invokeExternalInference<TResponse>(params: {
  eventId: string;
  modelType: ModelExecutionRecord["modelType"];
  adapterLabel: string;
  endpointUrl: string | undefined;
  payload: unknown;
  responseSchema: z.ZodType<TResponse>;
  timeoutMs?: number;
}): Promise<ExternalInferenceCallOutcome<TResponse>> {
  const start = Date.now();
  const env = getServerEnv();

  if (!params.endpointUrl) {
    const executionTimeMs = Date.now() - start;
    await repository.recordModelExecution({
      id: crypto.randomUUID(),
      eventId: params.eventId,
      modelType: params.modelType,
      adapterName: params.adapterLabel,
      executionStatus: "external_inference_required",
      executionTimeMs,
      errorMessage: `${params.adapterLabel} endpoint URL is not configured`,
      executedAt: new Date().toISOString(),
    });
    return {
      ok: false,
      status: "not_configured",
      executionTimeMs,
      message: `not_configured: ${params.adapterLabel} external inference endpoint is not configured.`,
    };
  }

  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (env.INFERENCE_API_TOKEN) {
      headers.Authorization = `Bearer ${env.INFERENCE_API_TOKEN}`;
    }

    const res = await fetchWithTimeoutAndRetry(
      params.adapterLabel,
      params.endpointUrl,
      {
        method: "POST",
        headers,
        body: JSON.stringify(params.payload),
        timeoutMs: params.timeoutMs ?? 20_000,
        retries: 1,
      }
    );

    if (!res.ok) {
      const executionTimeMs = Date.now() - start;
      const msg = `${params.adapterLabel} endpoint returned HTTP ${res.status}`;
      await repository.recordModelExecution({
        id: crypto.randomUUID(),
        eventId: params.eventId,
        modelType: params.modelType,
        adapterName: params.adapterLabel,
        executionStatus: "failed",
        executionTimeMs,
        errorMessage: msg,
        executedAt: new Date().toISOString(),
      });
      return { ok: false, status: "UNAVAILABLE", executionTimeMs, message: msg };
    }

    const parsed = params.responseSchema.safeParse(await res.json());
    if (!parsed.success) {
      const executionTimeMs = Date.now() - start;
      const msg = `${params.adapterLabel} returned invalid response schema`;
      await repository.recordModelExecution({
        id: crypto.randomUUID(),
        eventId: params.eventId,
        modelType: params.modelType,
        adapterName: params.adapterLabel,
        executionStatus: "validation_error",
        executionTimeMs,
        errorMessage: msg,
        executedAt: new Date().toISOString(),
      });
      return { ok: false, status: "UNAVAILABLE", executionTimeMs, message: msg };
    }

    return {
      ok: true,
      status: "LIVE",
      data: parsed.data,
      executionTimeMs: Date.now() - start,
      message: `${params.adapterLabel} inference succeeded.`,
    };
  } catch (err) {
    const executionTimeMs = Date.now() - start;
    const message =
      err instanceof Error
        ? redactSensitiveText(err.message)
        : `${params.adapterLabel} inference failed`;
    await repository.recordModelExecution({
      id: crypto.randomUUID(),
      eventId: params.eventId,
      modelType: params.modelType,
      adapterName: params.adapterLabel,
      executionStatus: "failed",
      executionTimeMs,
      errorMessage: message,
      executedAt: new Date().toISOString(),
    });
    return { ok: false, status: "UNAVAILABLE", executionTimeMs, message };
  }
}
