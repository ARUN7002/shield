import { z } from "zod";
import { TAMIL_NADU_BBOX } from "../../../config/tamil-nadu";
import { getServerEnv } from "@/lib/validation/env";
import { fetchWithTimeoutAndRetry } from "@/lib/utilities/http";
import type { DataSourceHealth } from "@/types";

export const MOSDAC_METEOROLOGICAL_DATASETS = [
  {
    datasetId: "3RIMG_L1B_STD4",
    title: "INSAT-3DR Imager Level-1B (IR / WV / VIS Cloud Observations)",
    cadenceMinutes: 30,
    productType: "weather_satellite_imagery",
  },
  {
    datasetId: "3DIMG_L2B_IMC",
    title: "INSAT-3D Hydro-Estimator Heavy Rainfall Product",
    cadenceMinutes: 30,
    productType: "rainfall_estimate",
  },
  {
    datasetId: "3RIMG_L2B_CTH",
    title: "INSAT-3DR Cloud Top Temperature & Height",
    cadenceMinutes: 30,
    productType: "cloud_analysis",
  },
] as const;

const mosdacTokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().optional(),
});

export interface MosdacSearchResult {
  status: "LIVE" | "RECENT" | "API_CREDENTIAL_REQUIRED" | "UNAVAILABLE";
  isContinuousVideoFeed: false;
  datasets: Array<{
    datasetId: string;
    title: string;
    acquisitionTimestamp?: string;
    bbox: [number, number, number, number];
    downloadAvailable: boolean;
  }>;
  message: string;
}

/**
 * MOSDAC INSAT meteorological satellite integration.
 * Treated strictly as a periodic weather satellite data source (NOT a continuous video feed).
 */
export async function searchMosdacWeatherProducts(params: {
  datasetId?: string;
  startDate: string;
  endDate: string;
}): Promise<MosdacSearchResult> {
  const env = getServerEnv();
  if (!env.MOSDAC_USERNAME || !env.MOSDAC_PASSWORD) {
    return {
      status: "API_CREDENTIAL_REQUIRED",
      isContinuousVideoFeed: false,
      datasets: [],
      message:
        "MOSDAC_USERNAME and MOSDAC_PASSWORD are required for authenticated INSAT product queries and downloads.",
    };
  }

  try {
    const tokenRes = await fetchWithTimeoutAndRetry(
      "MOSDAC Auth",
      `${env.MOSDAC_BASE_URL}/api/token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: env.MOSDAC_USERNAME,
          password: env.MOSDAC_PASSWORD,
        }),
        timeoutMs: 8000,
        retries: 1,
      }
    );

    if (!tokenRes.ok) {
      return {
        status: "UNAVAILABLE",
        isContinuousVideoFeed: false,
        datasets: [],
        message: `MOSDAC token endpoint returned HTTP ${tokenRes.status}`,
      };
    }

    const tokenJson = mosdacTokenSchema.parse(await tokenRes.json());
    const datasetId = params.datasetId ?? MOSDAC_METEOROLOGICAL_DATASETS[0].datasetId;
    const searchUrl = `${env.MOSDAC_BASE_URL}/api/search?dataset=${encodeURIComponent(datasetId)}&startTime=${encodeURIComponent(params.startDate)}&endTime=${encodeURIComponent(params.endDate)}&bbox=${TAMIL_NADU_BBOX.join(",")}`;

    const listRes = await fetchWithTimeoutAndRetry("MOSDAC Search", searchUrl, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      timeoutMs: 8000,
      retries: 1,
    });

    if (!listRes.ok) {
      return {
        status: "UNAVAILABLE",
        isContinuousVideoFeed: false,
        datasets: [],
        message: `MOSDAC search returned HTTP ${listRes.status}`,
      };
    }

    const items = (await listRes.json()) as Array<{
      id?: string;
      time?: string;
      timestamp?: string;
    }>;

    return {
      status: "RECENT",
      isContinuousVideoFeed: false,
      datasets: (Array.isArray(items) ? items : []).map((it) => ({
        datasetId,
        title:
          MOSDAC_METEOROLOGICAL_DATASETS.find((d) => d.datasetId === datasetId)?.title ??
          datasetId,
        acquisitionTimestamp: it.time ?? it.timestamp,
        bbox: TAMIL_NADU_BBOX,
        downloadAvailable: true,
      })),
      message: "MOSDAC INSAT meteorological products retrieved.",
    };
  } catch (err) {
    return {
      status: "UNAVAILABLE",
      isContinuousVideoFeed: false,
      datasets: [],
      message: err instanceof Error ? err.message : "MOSDAC query failed",
    };
  }
}

export async function checkMosdacHealth(): Promise<DataSourceHealth> {
  const env = getServerEnv();
  if (!env.MOSDAC_USERNAME || !env.MOSDAC_PASSWORD) {
    return {
      id: "mosdac",
      providerName: "MOSDAC (INSAT Meteorological Satellite)",
      category: "weather",
      status: "API_CREDENTIAL_REQUIRED",
      endpoint: env.MOSDAC_BASE_URL,
      lastCheckedAt: new Date().toISOString(),
      latencyMs: null,
      configured: false,
      message:
        "Set MOSDAC_USERNAME and MOSDAC_PASSWORD for INSAT cloud & rainfall satellite products.",
    };
  }

  return {
    id: "mosdac",
    providerName: "MOSDAC (INSAT Meteorological Satellite)",
    category: "weather",
    status: "RECENT",
    endpoint: env.MOSDAC_BASE_URL,
    lastCheckedAt: new Date().toISOString(),
    latencyMs: null,
    configured: true,
    message: "MOSDAC credentials configured for INSAT meteorological downloads.",
  };
}
