import { z } from "zod";
import { TAMIL_NADU_DISTRICTS, findTamilNaduDistrict } from "../../../config/tamil-nadu";
import { getServerEnv } from "@/lib/validation/env";
import { fetchWithTimeoutAndRetry, TtlCache } from "@/lib/utilities/http";
import type { DataSourceHealth, WeatherObservation } from "@/types";

const imdWarningRecordSchema = z.object({
  District: z.string().optional(),
  district: z.string().optional(),
  Date: z.string().optional(),
  date: z.string().optional(),
  Warning: z.string().optional(),
  warning: z.string().optional(),
  Color: z.string().optional(),
  color: z.string().optional(),
  Rainfall: z.coerce.number().optional(),
  Station: z.string().optional(),
});

const imdCurrentRecordSchema = z.object({
  Station: z.string().optional(),
  station: z.string().optional(),
  District: z.string().optional(),
  Temp: z.coerce.number().optional(),
  Rainfall: z.coerce.number().optional(),
  Wind_Speed: z.coerce.number().optional(),
  Date_Time: z.string().optional(),
  date_of_obs: z.string().optional(),
});

const weatherCache = new TtlCache<WeatherObservation[]>();

export function resetImdCacheForTests(): void {
  weatherCache.clear();
}

function mapImdColorToLevel(color?: string): WeatherObservation["warningLevel"] {
  const c = (color ?? "").toLowerCase();
  if (c.includes("red") || c === "4") return "red";
  if (c.includes("orange") || c === "3") return "orange";
  if (c.includes("yellow") || c === "2") return "yellow";
  return "none";
}

/**
 * Ensures stale warnings (> 24 hours old) are NEVER presented as current warnings.
 */
export function isObservationStale(observationIso: string, maxAgeHours = 24): boolean {
  const ts = Date.parse(observationIso);
  if (Number.isNaN(ts)) return true;
  return Date.now() - ts > maxAgeHours * 60 * 60 * 1000;
}

export async function fetchImdTamilNaduWeather(districtFilter?: string): Promise<{
  status: "LIVE" | "RECENT" | "UNAVAILABLE";
  observations: WeatherObservation[];
  message: string;
  checkedAt: string;
}> {
  const checkedAt = new Date().toISOString();
  const env = getServerEnv();
  const cacheKey = `imd-${districtFilter ?? "all"}`;
  const cached = weatherCache.get(cacheKey);
  if (cached) {
    return {
      status: "RECENT",
      observations: cached,
      message: `Returning ${cached.length} cached IMD Tamil Nadu observations.`,
      checkedAt,
    };
  }

  try {
    const headers: Record<string, string> = {};
    if (env.IMD_API_KEY) {
      headers["x-api-key"] = env.IMD_API_KEY;
    }

    const warningUrl = `${env.IMD_API_BASE_URL}/api/district_warnings_api.php`;
    const currentUrl = `${env.IMD_API_BASE_URL}/api/current_wx_api.php`;

    const [warnRes, currRes] = await Promise.allSettled([
      fetchWithTimeoutAndRetry("IMD Warnings", warningUrl, {
        headers,
        timeoutMs: 7000,
        retries: 1,
      }),
      fetchWithTimeoutAndRetry("IMD Current Weather", currentUrl, {
        headers,
        timeoutMs: 7000,
        retries: 1,
      }),
    ]);

    const tnDistrictSet = new Set(
      TAMIL_NADU_DISTRICTS.flatMap((d) => [
        d.name.toLowerCase(),
        ...d.aliases.map((a) => a.toLowerCase()),
      ])
    );

    const observations: WeatherObservation[] = [];
    const ingestionTime = new Date().toISOString();

    if (warnRes.status === "fulfilled" && warnRes.value.ok) {
      const rawJson = await warnRes.value.json();
      const arr = Array.isArray(rawJson) ? rawJson : rawJson?.data ?? [];
      for (const item of arr) {
        const parsed = imdWarningRecordSchema.safeParse(item);
        if (!parsed.success) continue;
        const dName = parsed.data.District ?? parsed.data.district ?? "";
        if (!tnDistrictSet.has(dName.trim().toLowerCase())) continue;

        const canonicalDistrict = findTamilNaduDistrict(dName)?.name ?? dName;
        if (
          districtFilter &&
          districtFilter !== "All" &&
          canonicalDistrict.toLowerCase() !== districtFilter.toLowerCase()
        ) {
          continue;
        }

        const obsTime =
          parsed.data.Date ?? parsed.data.date ?? new Date(0).toISOString();
        const stale = isObservationStale(obsTime, 24);
        observations.push({
          district: canonicalDistrict,
          stationName: parsed.data.Station ?? `${canonicalDistrict} District IMD`,
          source: "India Meteorological Department (api.imd.gov.in)",
          observationTime: obsTime,
          forecastPeriod: stale ? "Expired / Historical IMD Bulletin" : "Current 24h IMD Warning",
          ingestionTime,
          rainfallMm24h: parsed.data.Rainfall ?? null,
          warningLevel: stale ? "none" : mapImdColorToLevel(parsed.data.Color ?? parsed.data.color),
          warningText: stale
            ? `Stale warning from ${obsTime} (not active): ${parsed.data.Warning ?? parsed.data.warning ?? "No details"}`
            : (parsed.data.Warning ?? parsed.data.warning ?? "No active severe weather warning"),
          isStaleWarning: stale,
          provenanceMode: stale ? "HISTORICAL" : "LIVE",
        });
      }
    }

    if (currRes.status === "fulfilled" && currRes.value.ok) {
      const rawJson = await currRes.value.json();
      const arr = Array.isArray(rawJson) ? rawJson : rawJson?.data ?? [];
      for (const item of arr) {
        const parsed = imdCurrentRecordSchema.safeParse(item);
        if (!parsed.success) continue;
        const dName = parsed.data.District ?? parsed.data.Station ?? parsed.data.station ?? "";
        const matched = findTamilNaduDistrict(dName);
        if (!matched) continue;
        if (
          districtFilter &&
          districtFilter !== "All" &&
          matched.name.toLowerCase() !== districtFilter.toLowerCase()
        ) {
          continue;
        }
        const obsTime =
          parsed.data.Date_Time ?? parsed.data.date_of_obs ?? ingestionTime;
        observations.push({
          district: matched.name,
          stationName: parsed.data.Station ?? parsed.data.station ?? matched.headquarters,
          source: "India Meteorological Department (api.imd.gov.in)",
          observationTime: obsTime,
          forecastPeriod: "Current Station Observation",
          ingestionTime,
          temperatureC: parsed.data.Temp ?? null,
          rainfallMm24h: parsed.data.Rainfall ?? null,
          windSpeedKmh: parsed.data.Wind_Speed ?? null,
          warningLevel: "none",
          warningText: "Current station telemetry (no warning attached).",
          isStaleWarning: isObservationStale(obsTime, 24),
          provenanceMode: "LIVE",
        });
      }
    }

    if (observations.length > 0) {
      weatherCache.set(cacheKey, observations, 5 * 60_000);
      return {
        status: "LIVE",
        observations,
        message: `Fetched ${observations.length} Tamil Nadu records from IMD public API.`,
        checkedAt,
      };
    }

    return {
      status: "UNAVAILABLE",
      observations: [],
      message:
        "IMD public endpoints did not return Tamil Nadu records (upstream unreachable, IP-restricted, or empty).",
      checkedAt,
    };
  } catch (err) {
    return {
      status: "UNAVAILABLE",
      observations: [],
      message: err instanceof Error ? err.message : "IMD API fetch failed",
      checkedAt,
    };
  }
}

export async function checkImdHealth(): Promise<DataSourceHealth> {
  const start = Date.now();
  const env = getServerEnv();
  const res = await fetchImdTamilNaduWeather("Chennai");
  return {
    id: "imd",
    providerName: "India Meteorological Department (IMD)",
    category: "weather",
    status: res.status === "LIVE" || res.status === "RECENT" ? res.status : "UNAVAILABLE",
    endpoint: env.IMD_API_BASE_URL,
    lastCheckedAt: res.checkedAt,
    lastObservationAt: res.observations[0]?.observationTime ?? null,
    latencyMs: Date.now() - start,
    configured: true,
    message: res.message,
  };
}
