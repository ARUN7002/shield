import { z } from "zod";
import { TAMIL_NADU_BBOX, findTamilNaduDistrict } from "../../../config/tamil-nadu";
import { getStoredIntegrationStatus } from "@/lib/database/integration-status";
import { getServerEnv } from "@/lib/validation/env";
import { geoJsonPolygonOrMultiPolygonSchema } from "@/lib/validation/geojson";
import { fetchWithTimeoutAndRetry, TtlCache } from "@/lib/utilities/http";
import type { DataSourceHealth, SatelliteProduct } from "@/types";

const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
  token_type: z.string().optional(),
});

const stacSearchResponseSchema = z.object({
  features: z.array(
    z.object({
      id: z.string(),
      bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
      geometry: geoJsonPolygonOrMultiPolygonSchema,
      properties: z.object({
        datetime: z.string(),
        platform: z.string().optional(),
        constellation: z.string().optional(),
        "eo:cloud_cover": z.number().optional(),
        "sar:instrument_mode": z.string().optional(),
        "sar:polarizations": z.array(z.string()).optional(),
      }),
      assets: z
        .record(
          z.string(),
          z.object({
            href: z.string(),
            type: z.string().optional(),
          })
        )
        .optional(),
    })
  ),
});

let cachedToken: { token: string; expiresAtMs: number } | null = null;
const searchCache = new TtlCache<SatelliteProduct[]>();

export function resetCopernicusStateForTests(): void {
  cachedToken = null;
  searchCache.clear();
}

export async function getCopernicusAccessToken(): Promise<string> {
  const env = getServerEnv();
  if (!env.COPERNICUS_CLIENT_ID || !env.COPERNICUS_CLIENT_SECRET) {
    throw new Error("API_CREDENTIAL_REQUIRED: Copernicus client credentials are not configured.");
  }

  // Refresh 30 seconds before expiry
  if (cachedToken && Date.now() < cachedToken.expiresAtMs - 30_000) {
    return cachedToken.token;
  }

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: env.COPERNICUS_CLIENT_ID,
    client_secret: env.COPERNICUS_CLIENT_SECRET,
  }).toString();

  const res = await fetchWithTimeoutAndRetry("Copernicus Auth", env.COPERNICUS_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    timeoutMs: 8000,
    retries: 1,
  });

  if (!res.ok) {
    throw new Error(`Copernicus token exchange failed with HTTP ${res.status}`);
  }

  const json = await res.json();
  const parsed = tokenResponseSchema.parse(json);
  cachedToken = {
    token: parsed.access_token,
    expiresAtMs: Date.now() + parsed.expires_in * 1000,
  };
  return parsed.access_token;
}

export interface CopernicusSearchParams {
  mission: "sentinel-1-grd" | "sentinel-2-l2a";
  district?: string;
  startDate: string; // ISO date or datetime
  endDate: string;
  maxCloudCoverPct?: number;
  limit?: number;
}

export interface CopernicusSearchResult {
  status: "LIVE" | "RECENT" | "HISTORICAL" | "API_CREDENTIAL_REQUIRED" | "UNAVAILABLE";
  products: SatelliteProduct[];
  message: string;
  checkedAt: string;
}

export async function searchCopernicusCatalogue(
  params: CopernicusSearchParams
): Promise<CopernicusSearchResult> {
  const checkedAt = new Date().toISOString();
  const env = getServerEnv();

  if (!env.COPERNICUS_CLIENT_ID || !env.COPERNICUS_CLIENT_SECRET) {
    return {
      status: "API_CREDENTIAL_REQUIRED",
      products: [],
      message:
        "Copernicus Data Space credentials (COPERNICUS_CLIENT_ID / COPERNICUS_CLIENT_SECRET) are not configured.",
      checkedAt,
    };
  }

  const districtObj = params.district ? findTamilNaduDistrict(params.district) : null;
  const bbox = districtObj ? districtObj.bbox : TAMIL_NADU_BBOX;
  const cacheKey = JSON.stringify({ ...params, bbox });
  const cached = searchCache.get(cacheKey);
  if (cached) {
    return {
      status: "RECENT",
      products: cached,
      message: `Returned ${cached.length} cached ${params.mission} products for Tamil Nadu AOI.`,
      checkedAt,
    };
  }

  try {
    const token = await getCopernicusAccessToken();
    const stacPayload: Record<string, unknown> = {
      collections: [params.mission],
      bbox,
      datetime: `${params.startDate}/${params.endDate}`,
      limit: params.limit ?? 10,
    };

    if (
      params.mission === "sentinel-2-l2a" &&
      typeof params.maxCloudCoverPct === "number"
    ) {
      stacPayload.query = {
        "eo:cloud_cover": { lte: params.maxCloudCoverPct },
      };
    }

    const res = await fetchWithTimeoutAndRetry("Copernicus STAC", env.COPERNICUS_STAC_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(stacPayload),
      timeoutMs: 10_000,
      retries: 2,
    });

    if (!res.ok) {
      return {
        status: "UNAVAILABLE",
        products: [],
        message: `Copernicus STAC search returned HTTP ${res.status}`,
        checkedAt,
      };
    }

    const parsed = stacSearchResponseSchema.parse(await res.json());
    const ingestionTimestamp = new Date().toISOString();
    const products: SatelliteProduct[] = parsed.features.map((f) => {
      const acqTime = new Date(f.properties.datetime).getTime();
      const ageHours = (Date.now() - acqTime) / (1000 * 60 * 60);
      const provenanceMode = ageHours <= 72 ? "RECENT" : "HISTORICAL";
      return {
        id: `cdse-${f.id}`,
        provider: "copernicus",
        mission:
          params.mission === "sentinel-1-grd" ? "Sentinel-1 SAR" : "Sentinel-2 Optical",
        productId: f.id,
        sensorMode: f.properties["sar:instrument_mode"] ?? "MSI",
        polarisation: f.properties["sar:polarizations"]?.join("+"),
        cloudCoverPct: f.properties["eo:cloud_cover"] ?? null,
        acquisitionTimestamp: f.properties.datetime,
        ingestionTimestamp,
        bbox: f.bbox ?? bbox,
        footprint: f.geometry as SatelliteProduct["footprint"],
        crs: "EPSG:4326",
        assetUrl: f.assets?.data?.href ?? f.assets?.product?.href,
        previewUrl: f.assets?.thumbnail?.href ?? f.assets?.rendered_preview?.href,
        provenanceMode,
        metadata: {
          platform: f.properties.platform,
          constellation: f.properties.constellation,
        },
      };
    });

    searchCache.set(cacheKey, products, 5 * 60_000);
    return {
      status: products.some((p) => p.provenanceMode === "RECENT")
        ? "RECENT"
        : "HISTORICAL",
      products,
      message:
        products.length === 0
          ? `No ${params.mission} scenes matched the Tamil Nadu AOI and date window.`
          : `Retrieved ${products.length} ${params.mission} scenes from Copernicus Data Space.`,
      checkedAt,
    };
  } catch (error) {
    return {
      status: "UNAVAILABLE",
      products: [],
      message:
        error instanceof Error
          ? error.message
          : "Copernicus Data Space request failed",
      checkedAt,
    };
  }
}

/**
 * Performs a real server-side OAuth2 client-credentials authentication test
 * against Copernicus Data Space Ecosystem (force-refreshing token).
 * Never reports 'connected' merely from env var presence.
 */
export async function testCopernicusConnection(): Promise<{
  status: "connected" | "missing_credentials" | "error";
  latencyMs: number;
  errorCode?: string;
  message: string;
}> {
  const start = Date.now();
  const env = getServerEnv();
  if (!env.COPERNICUS_CLIENT_ID || !env.COPERNICUS_CLIENT_SECRET) {
    return {
      status: "missing_credentials",
      latencyMs: Date.now() - start,
      errorCode: "MISSING_CREDENTIALS",
      message: "Missing credentials: set both COPERNICUS_CLIENT_ID and COPERNICUS_CLIENT_SECRET.",
    };
  }

  // Force a live token exchange to verify credentials
  cachedToken = null;
  try {
    await getCopernicusAccessToken();
    return {
      status: "connected",
      latencyMs: Date.now() - start,
      message: "Copernicus OAuth2 client-credentials authentication verified.",
    };
  } catch (err) {
    return {
      status: "error",
      latencyMs: Date.now() - start,
      errorCode: "AUTH_FAILED",
      message: err instanceof Error ? err.message : "Copernicus auth check failed",
    };
  }
}

export async function checkCopernicusHealth(): Promise<DataSourceHealth> {
  const env = getServerEnv();
  if (!env.COPERNICUS_CLIENT_ID || !env.COPERNICUS_CLIENT_SECRET) {
    return {
      id: "copernicus",
      providerName: "Copernicus Data Space (Sentinel-1/2)",
      category: "satellite",
      status: "API_CREDENTIAL_REQUIRED",
      endpoint: env.COPERNICUS_STAC_URL,
      lastCheckedAt: new Date().toISOString(),
      latencyMs: null,
      configured: false,
      message: "Missing credentials: set COPERNICUS_CLIENT_ID and COPERNICUS_CLIENT_SECRET.",
    };
  }

  // Do NOT display Connected merely because env vars exist — require an actual verified test!
  const stored = getStoredIntegrationStatus("copernicus");
  if (stored?.status === "connected") {
    return {
      id: "copernicus",
      providerName: "Copernicus Data Space (Sentinel-1/2)",
      category: "satellite",
      status: "LIVE",
      endpoint: env.COPERNICUS_STAC_URL,
      lastCheckedAt: stored.lastCheckedAt ?? new Date().toISOString(),
      latencyMs: stored.latencyMs,
      configured: true,
      message: "Connected (verified via server-side OAuth2 client-credentials test).",
    };
  }

  return {
    id: "copernicus",
    providerName: "Copernicus Data Space (Sentinel-1/2)",
    category: "satellite",
    status: "API_CREDENTIAL_REQUIRED",
    endpoint: env.COPERNICUS_STAC_URL,
    lastCheckedAt: stored?.lastCheckedAt ?? new Date().toISOString(),
    latencyMs: stored?.latencyMs ?? null,
    configured: false,
    message:
      stored?.status === "error"
        ? `Authentication error: ${stored.errorMessage ?? "Verification failed"}`
        : "Missing credentials verification: credentials set but real OAuth2 test has not succeeded yet.",
  };
}
