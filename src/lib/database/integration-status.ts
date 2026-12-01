import { getSupabaseServerClient } from "@/lib/database/supabase";
import { redactSensitiveText } from "@/lib/utilities/http";

export const ALLOWED_INTEGRATION_STATUS_VALUES = [
  "connected",
  "missing_credentials",
  "awaiting_approval",
  "error",
  "optional",
  "not_configured",
] as const;

export type IntegrationStatusValue =
  (typeof ALLOWED_INTEGRATION_STATUS_VALUES)[number];

export interface IntegrationStatusRecord {
  id: string;
  provider: string;
  category: "satellite" | "weather" | "drone" | "ai_model" | "database";
  status: IntegrationStatusValue;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  latencyMs: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  updatedAt: string;
}

const statusStore = new Map<string, IntegrationStatusRecord>();

export function resetIntegrationStatusStoreForTests(): void {
  statusStore.clear();
}

/**
 * Safely persists integration test status in `public.integration_status` via
 * server-only service role credentials. Redacts any accidental token/key text.
 */
export async function upsertIntegrationStatusRecord(input: {
  provider: string;
  category: IntegrationStatusRecord["category"];
  status: IntegrationStatusValue;
  latencyMs?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}): Promise<IntegrationStatusRecord> {
  const now = new Date().toISOString();
  const prev = statusStore.get(input.provider);
  const safeErrorMessage = input.errorMessage
    ? redactSensitiveText(input.errorMessage).slice(0, 500)
    : null;

  const record: IntegrationStatusRecord = {
    id: prev?.id ?? crypto.randomUUID(),
    provider: input.provider,
    category: input.category,
    status: input.status,
    lastCheckedAt: now,
    lastSuccessAt:
      input.status === "connected" ? now : (prev?.lastSuccessAt ?? null),
    latencyMs: input.latencyMs ?? null,
    errorCode: input.errorCode ?? null,
    errorMessage: safeErrorMessage,
    updatedAt: now,
  };

  statusStore.set(input.provider, record);

  const sb = getSupabaseServerClient();
  if (sb) {
    try {
      await sb.from("integration_status").upsert(
        {
          provider: record.provider,
          category: record.category,
          status: record.status,
          last_checked_at: record.lastCheckedAt,
          last_success_at: record.lastSuccessAt,
          latency_ms: record.latencyMs,
          error_code: record.errorCode,
          error_message: record.errorMessage,
          updated_at: record.updatedAt,
        },
        { onConflict: "provider" }
      );
    } catch {
      // Non-fatal if migration hasn't been applied yet
    }
  }

  return record;
}

export function getStoredIntegrationStatus(
  provider: string
): IntegrationStatusRecord | null {
  return statusStore.get(provider) ?? null;
}

export function listStoredIntegrationStatuses(): IntegrationStatusRecord[] {
  return Array.from(statusStore.values());
}
