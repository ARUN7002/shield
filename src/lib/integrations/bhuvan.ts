import { z } from "zod";
import { getServerEnv } from "@/lib/validation/env";
import { fetchWithTimeoutAndRetry } from "@/lib/utilities/http";
import type { DataSourceHealth } from "@/types";

const bhuvanPoiSchema = z.array(
  z.object({
    name: z.string(),
    lat: z.coerce.number(),
    lon: z.coerce.number(),
    type: z.string().optional(),
  })
);

export interface BhuvanLayerCatalogItem {
  layerId: string;
  title: string;
  category: "flood" | "lulc" | "infrastructure" | "reference";
  wmsUrl: string;
  requiresToken: boolean;
}

export function getBhuvanDocumentedLayers(): BhuvanLayerCatalogItem[] {
  const env = getServerEnv();
  const base = env.BHUVAN_BASE_URL.replace(/\/api\/?$/, "");
  return [
    {
      layerId: "flood:tn_inundation",
      title: "NRSC Bhuvan Flood Inundation Reference WMS",
      category: "flood",
      wmsUrl: `${base}/bhuvan/wms`,
      requiresToken: true,
    },
    {
      layerId: "lulc:tn_50k",
      title: "NRSC Land Use / Land Cover (1:50,000)",
      category: "lulc",
      wmsUrl: `${base}/bhuvan/wms`,
      requiresToken: true,
    },
  ];
}

export async function queryBhuvanGeocodingOrHospitals(query: string): Promise<{
  status: "LIVE" | "API_CREDENTIAL_REQUIRED" | "UNAVAILABLE";
  results: Array<{ name: string; coordinates: [number, number]; type?: string }>;
  message: string;
}> {
  const env = getServerEnv();
  if (!env.BHUVAN_API_TOKEN) {
    return {
      status: "API_CREDENTIAL_REQUIRED",
      results: [],
      message: "BHUVAN_API_TOKEN is not configured; Bhuvan NRSC API queries require an authorised token.",
    };
  }

  try {
    const url = `${env.BHUVAN_BASE_URL}/geoi/search?q=${encodeURIComponent(query)}&state=Tamil%20Nadu&token=${encodeURIComponent(env.BHUVAN_API_TOKEN)}`;
    const res = await fetchWithTimeoutAndRetry("NRSC Bhuvan", url, {
      timeoutMs: 8000,
      retries: 1,
    });

    if (!res.ok) {
      return {
        status: "UNAVAILABLE",
        results: [],
        message: `Bhuvan API returned HTTP ${res.status}`,
      };
    }

    const parsed = bhuvanPoiSchema.safeParse(await res.json());
    if (!parsed.success) {
      return {
        status: "UNAVAILABLE",
        results: [],
        message: "Bhuvan API returned an unexpected payload format.",
      };
    }

    return {
      status: "LIVE",
      results: parsed.data.map((item) => ({
        name: item.name,
        coordinates: [item.lon, item.lat],
        type: item.type,
      })),
      message: `Retrieved ${parsed.data.length} Bhuvan location records in Tamil Nadu.`,
    };
  } catch (err) {
    return {
      status: "UNAVAILABLE",
      results: [],
      message: err instanceof Error ? err.message : "Bhuvan API request failed",
    };
  }
}

export async function checkBhuvanHealth(): Promise<DataSourceHealth> {
  const env = getServerEnv();
  if (!env.BHUVAN_API_TOKEN) {
    return {
      id: "bhuvan",
      providerName: "NRSC Bhuvan (Flood / LULC / POI)",
      category: "satellite",
      status: "API_CREDENTIAL_REQUIRED",
      endpoint: env.BHUVAN_BASE_URL,
      lastCheckedAt: new Date().toISOString(),
      latencyMs: null,
      configured: false,
      message: "Set BHUVAN_API_TOKEN from bhuvan-app1.nrsc.gov.in to enable documented Bhuvan services.",
    };
  }

  return {
    id: "bhuvan",
    providerName: "NRSC Bhuvan (Flood / LULC / POI)",
    category: "satellite",
    status: "RECENT",
    endpoint: env.BHUVAN_BASE_URL,
    lastCheckedAt: new Date().toISOString(),
    latencyMs: null,
    configured: true,
    message: "Bhuvan API token configured; documented WMS/geocoding endpoints ready.",
  };
}
