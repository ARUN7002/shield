import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyAdminRequest } from "@/lib/auth/admin";
import {
  upsertIntegrationStatusRecord,
  type IntegrationStatusRecord,
  type IntegrationStatusValue,
} from "@/lib/database/integration-status";
import { getSupabaseServerClient } from "@/lib/database/supabase";
import { queryBhuvanGeocodingOrHospitals } from "@/lib/integrations/bhuvan";
import { testCopernicusConnection } from "@/lib/integrations/copernicus";
import { fetchImdTamilNaduWeather } from "@/lib/integrations/imd";
import { searchMosdacWeatherProducts } from "@/lib/integrations/mosdac";
import { fetchOpenMeteoDistrictWeather } from "@/lib/integrations/open-meteo";
import { searchOpenAerialMap } from "@/lib/integrations/openaerialmap";
import { fetchWithTimeoutAndRetry, redactSensitiveText } from "@/lib/utilities/http";
import { enforcePersistentRateLimit } from "@/lib/utilities/rate-limit";
import { getServerEnv } from "@/lib/validation/env";

const ALLOWED_TEST_PROVIDERS = [
  "copernicus",
  "bhuvan",
  "vedas",
  "imd",
  "mosdac",
  "open_meteo",
  "openaerialmap",
  "flood_inference",
  "object_detection",
  "damage_inference",
  "supabase",
] as const;

type AllowedTestProvider = (typeof ALLOWED_TEST_PROVIDERS)[number];

/**
 * Strictly validates ONLY the allowlisted provider name.
 * Rejects arbitrary URLs or extra fields via `.strict()`.
 */
const testRequestSchema = z
  .object({
    provider: z.enum(ALLOWED_TEST_PROVIDERS),
  })
  .strict();

function categoryForProvider(
  provider: AllowedTestProvider
): IntegrationStatusRecord["category"] {
  switch (provider) {
    case "copernicus":
    case "bhuvan":
    case "vedas":
      return "satellite";
    case "imd":
    case "mosdac":
    case "open_meteo":
      return "weather";
    case "openaerialmap":
      return "drone";
    case "flood_inference":
    case "object_detection":
    case "damage_inference":
      return "ai_model";
    case "supabase":
      return "database";
  }
}

async function testExternalInferenceEndpoint(
  name: string,
  url: string | undefined,
  token: string | undefined
): Promise<{
  status: IntegrationStatusValue;
  latencyMs: number;
  errorCode?: string;
  message: string;
}> {
  const start = Date.now();
  if (!url) {
    return {
      status: "not_configured",
      latencyMs: Date.now() - start,
      errorCode: "NOT_CONFIGURED",
      message: `${name} inference endpoint URL is not configured.`,
    };
  }

  try {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetchWithTimeoutAndRetry(name, url, {
      method: "GET",
      headers,
      timeoutMs: 5000,
      retries: 0,
    });
    if (res.ok) {
      return {
        status: "connected",
        latencyMs: Date.now() - start,
        message: `${name} inference service responded with HTTP ${res.status}.`,
      };
    }
    return {
      status: "error",
      latencyMs: Date.now() - start,
      errorCode: `HTTP_${res.status}`,
      message: `${name} inference endpoint returned HTTP ${res.status}.`,
    };
  } catch (err) {
    return {
      status: "error",
      latencyMs: Date.now() - start,
      errorCode: "CONNECTION_ERROR",
      message: err instanceof Error ? redactSensitiveText(err.message) : "Connection error",
    };
  }
}

export async function POST(request: NextRequest) {
  // 1. Mandatory Admin Authentication
  const auth = await verifyAdminRequest(request);
  if (!auth.authenticated) {
    return NextResponse.json(
      { error: "Unauthorized", detail: auth.reason },
      { status: 401 }
    );
  }
  if (!auth.isAdmin) {
    return NextResponse.json(
      { error: "Forbidden", detail: auth.reason },
      { status: 403 }
    );
  }

  // 2. Persistent Rate Limiting (compatible with Vercel serverless)
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const rate = await enforcePersistentRateLimit({
    key: `admin-int-test:${auth.actorId ?? ip}`,
    windowSeconds: 60,
    maxRequests: 10,
  });

  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: "Rate limit exceeded",
        retryAfterSeconds: rate.retryAfterSeconds,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      }
    );
  }

  // 3. Strict Schema Validation (rejects arbitrary URLs or unknown fields)
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = testRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid provider test request (only allowlisted provider names accepted; arbitrary URLs prohibited).",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const { provider } = parsed.data;
  const env = getServerEnv();
  const start = Date.now();

  let testResult: {
    status: IntegrationStatusValue;
    latencyMs: number;
    errorCode?: string;
    message: string;
  };

  switch (provider) {
    case "copernicus": {
      testResult = await testCopernicusConnection();
      break;
    }
    case "bhuvan": {
      if (!env.BHUVAN_API_TOKEN) {
        testResult = {
          status: "missing_credentials",
          latencyMs: Date.now() - start,
          errorCode: "MISSING_CREDENTIALS",
          message: "Missing credentials: BHUVAN_API_TOKEN is not configured.",
        };
      } else {
        const res = await queryBhuvanGeocodingOrHospitals("Chennai");
        testResult = {
          status: res.status === "LIVE" ? "connected" : "error",
          latencyMs: Date.now() - start,
          errorCode: res.status === "LIVE" ? undefined : "BHUVAN_ERROR",
          message: res.message,
        };
      }
      break;
    }
    case "vedas": {
      testResult = !env.VEDAS_API_KEY
        ? {
            status: "missing_credentials",
            latencyMs: Date.now() - start,
            errorCode: "MISSING_CREDENTIALS",
            message: "Missing credentials: VEDAS_API_KEY is not configured.",
          }
        : {
            status: "awaiting_approval",
            latencyMs: Date.now() - start,
            message: "VEDAS API key configured; WMS endpoint verification ready.",
          };
      break;
    }
    case "imd": {
      const res = await fetchImdTamilNaduWeather("Chennai");
      testResult = {
        status: res.status === "LIVE" || res.status === "RECENT" ? "connected" : "error",
        latencyMs: Date.now() - start,
        errorCode: res.status === "UNAVAILABLE" ? "IMD_UNAVAILABLE" : undefined,
        message: res.message,
      };
      break;
    }
    case "mosdac": {
      if (!env.MOSDAC_USERNAME || !env.MOSDAC_PASSWORD) {
        testResult = {
          status: "missing_credentials",
          latencyMs: Date.now() - start,
          errorCode: "MISSING_CREDENTIALS",
          message: "Missing credentials: MOSDAC_USERNAME and MOSDAC_PASSWORD required.",
        };
      } else {
        const res = await searchMosdacWeatherProducts({
          startDate: new Date(Date.now() - 86400_000).toISOString(),
          endDate: new Date().toISOString(),
        });
        testResult = {
          status: res.status === "RECENT" || res.status === "LIVE" ? "connected" : "error",
          latencyMs: Date.now() - start,
          errorCode: res.status === "UNAVAILABLE" ? "MOSDAC_ERROR" : undefined,
          message: res.message,
        };
      }
      break;
    }
    case "open_meteo": {
      const res = await fetchOpenMeteoDistrictWeather("Chennai");
      testResult = {
        status: res.status === "connected" ? "connected" : "error",
        latencyMs: Date.now() - start,
        errorCode: res.status === "error" ? "OPEN_METEO_ERROR" : undefined,
        message: res.message,
      };
      break;
    }
    case "openaerialmap": {
      const res = await searchOpenAerialMap("Chennai");
      testResult = {
        status: res.status === "LIVE" || res.status === "RECENT" ? "connected" : "error",
        latencyMs: Date.now() - start,
        errorCode: res.status === "UNAVAILABLE" ? "OAM_ERROR" : undefined,
        message: res.message,
      };
      break;
    }
    case "flood_inference": {
      testResult = await testExternalInferenceEndpoint(
        "Flood Segmentation",
        env.FLOOD_INFERENCE_URL,
        env.INFERENCE_API_TOKEN
      );
      break;
    }
    case "object_detection": {
      testResult = await testExternalInferenceEndpoint(
        "UAV Object Detection",
        env.OBJECT_DETECTION_URL,
        env.INFERENCE_API_TOKEN
      );
      break;
    }
    case "damage_inference": {
      testResult = await testExternalInferenceEndpoint(
        "Building Damage Assessment",
        env.DAMAGE_INFERENCE_URL,
        env.INFERENCE_API_TOKEN
      );
      break;
    }
    case "supabase": {
      const sb = getSupabaseServerClient();
      if (!sb) {
        testResult = {
          status: "not_configured",
          latencyMs: Date.now() - start,
          errorCode: "NOT_CONFIGURED",
          message: "Supabase URL/Key not configured.",
        };
      } else {
        const { error } = await sb.from("disaster_events").select("id").limit(1);
        testResult = error
          ? {
              status: "error",
              latencyMs: Date.now() - start,
              errorCode: error.code,
              message: error.message,
            }
          : {
              status: "connected",
              latencyMs: Date.now() - start,
              message: "Supabase PostgreSQL connection verified.",
            };
      }
      break;
    }
  }

  // Record safe non-secret result in public.integration_status
  const record = await upsertIntegrationStatusRecord({
    provider,
    category: categoryForProvider(provider),
    status: testResult.status,
    latencyMs: testResult.latencyMs,
    errorCode: testResult.errorCode ?? null,
    errorMessage: testResult.status === "connected" ? null : testResult.message,
  });

  return NextResponse.json(
    {
      provider,
      status: record.status,
      latencyMs: record.latencyMs,
      lastCheckedAt: record.lastCheckedAt,
      lastSuccessAt: record.lastSuccessAt,
      errorCode: record.errorCode,
      message: testResult.message,
      rateLimit: {
        remaining: rate.remaining,
        resetAt: rate.resetAtIso,
        backend: rate.backend,
      },
    },
    { status: 200 }
  );
}
