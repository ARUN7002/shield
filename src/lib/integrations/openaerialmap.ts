import { z } from "zod";
import { TAMIL_NADU_BBOX, findTamilNaduDistrict } from "../../../config/tamil-nadu";
import { getServerEnv } from "@/lib/validation/env";
import { fetchWithTimeoutAndRetry, TtlCache } from "@/lib/utilities/http";
import type { DataSourceHealth } from "@/types";

const oamResponseSchema = z.object({
  results: z.array(
    z.object({
      _id: z.string(),
      title: z.string().optional(),
      bbox: z.array(z.number()).length(4).optional(),
      acquisition_start: z.string().optional(),
      acquisition_end: z.string().optional(),
      gsd: z.number().optional(),
      properties: z
        .object({
          license: z.string().optional(),
          sensor: z.string().optional(),
          thumbnail: z.string().optional(),
        })
        .optional(),
      uuid: z.string().optional(),
    })
  ),
});

export interface OpenAerialMapItem {
  id: string;
  title: string;
  bbox: [number, number, number, number];
  acquisitionStart?: string;
  acquisitionEnd?: string;
  resolutionMeters?: number;
  license: string;
  previewUrl?: string;
  accessUrl?: string;
}

const oamCache = new TtlCache<OpenAerialMapItem[]>();

export function resetOamCacheForTests(): void {
  oamCache.clear();
}

export async function searchOpenAerialMap(district?: string): Promise<{
  status: "LIVE" | "RECENT" | "UNAVAILABLE";
  items: OpenAerialMapItem[];
  emptyStateMessage?: string;
  message: string;
  checkedAt: string;
}> {
  const checkedAt = new Date().toISOString();
  const env = getServerEnv();
  const dist = district ? findTamilNaduDistrict(district) : null;
  const bbox = dist ? dist.bbox : TAMIL_NADU_BBOX;

  const cacheKey = bbox.join(",");
  const cached = oamCache.get(cacheKey);
  if (cached) {
    return {
      status: "RECENT",
      items: cached,
      emptyStateMessage:
        cached.length === 0
          ? "No imagery available for this area"
          : undefined,
      message:
        cached.length === 0
          ? "No imagery available for this area"
          : `Returned ${cached.length} cached OpenAerialMap record(s).`,
      checkedAt,
    };
  }

  try {
    const url = `${env.OPENAERIALMAP_API_URL}/meta?bbox=${bbox.join(",")}&limit=10`;
    const res = await fetchWithTimeoutAndRetry("OpenAerialMap", url, {
      timeoutMs: 8000,
      retries: 1,
    });

    if (!res.ok) {
      return {
        status: "UNAVAILABLE",
        items: [],
        message: `OpenAerialMap API returned HTTP ${res.status}`,
        checkedAt,
      };
    }

    const parsed = oamResponseSchema.parse(await res.json());
    const items: OpenAerialMapItem[] = parsed.results.map((r) => ({
      id: r._id,
      title: r.title ?? `OAM Aerial Scene ${r._id}`,
      bbox: (r.bbox as [number, number, number, number]) ?? bbox,
      acquisitionStart: r.acquisition_start,
      acquisitionEnd: r.acquisition_end,
      resolutionMeters: r.gsd,
      license: r.properties?.license ?? "Unspecified / See OAM Catalog",
      previewUrl: r.properties?.thumbnail,
      accessUrl: r.uuid,
    }));

    oamCache.set(cacheKey, items, 10 * 60_000);
    return {
      status: "LIVE",
      items,
      emptyStateMessage:
        items.length === 0
          ? "No imagery available for this area"
          : undefined,
      message:
        items.length === 0
          ? "No imagery available for this area"
          : `Found ${items.length} OpenAerialMap scene(s) in ${dist?.name ?? "Tamil Nadu"}.`,
      checkedAt,
    };
  } catch (err) {
    return {
      status: "UNAVAILABLE",
      items: [],
      message: err instanceof Error ? err.message : "OpenAerialMap lookup failed",
      checkedAt,
    };
  }
}

export async function checkOpenAerialMapHealth(): Promise<DataSourceHealth> {
  const start = Date.now();
  const env = getServerEnv();
  const res = await searchOpenAerialMap("Chennai");
  return {
    id: "openaerialmap",
    providerName: "OpenAerialMap (HOTOSM UAV Catalog)",
    category: "drone",
    status: res.status === "LIVE" || res.status === "RECENT" ? res.status : "UNAVAILABLE",
    endpoint: env.OPENAERIALMAP_API_URL,
    lastCheckedAt: res.checkedAt,
    latencyMs: Date.now() - start,
    configured: true,
    message: res.message,
  };
}
