import { z } from "zod";
import { findTamilNaduDistrict } from "../../../config/tamil-nadu";
import { fetchWithTimeoutAndRetry, TtlCache } from "@/lib/utilities/http";
import type { DataSourceHealth } from "@/types";

export const OPEN_METEO_ATTRIBUTION = "Weather data by Open-Meteo.com";
export const OPEN_METEO_TERMS_URL = "https://open-meteo.com/en/terms";
export const OPEN_METEO_NON_COMMERCIAL_NOTICE =
  "Non-commercial use only under Open-Meteo terms (open-meteo.com/en/terms). Do not use free tier for commercial operations without a commercial license. NOT an official IMD warning.";

const openMeteoResponseSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  generationtime_ms: z.number().optional(),
  timezone: z.string().optional(),
  current: z
    .object({
      time: z.string(),
      temperature_2m: z.number().optional(),
      precipitation: z.number().optional(),
      rain: z.number().optional(),
      wind_speed_10m: z.number().optional(),
    })
    .optional(),
  hourly: z
    .object({
      time: z.array(z.string()),
      precipitation: z.array(z.number().nullable()).optional(),
      temperature_2m: z.array(z.number().nullable()).optional(),
    })
    .optional(),
});

export interface OpenMeteoForecastResult {
  status: "connected" | "optional" | "error";
  provider: "open_meteo";
  district: string;
  coordinates: [number, number];
  attribution: string;
  termsUrl: string;
  nonCommercialNotice: string;
  isOfficialImdWarning: false;
  observationTime: string | null;
  forecastWindow: string | null;
  currentTemperatureC: number | null;
  currentRainMm: number | null;
  currentWindKmh: number | null;
  next24hPrecipitationMm: number | null;
  cached: boolean;
  message: string;
}

const openMeteoCache = new TtlCache<OpenMeteoForecastResult>();
const requestTimestamps: number[] = [];

export function resetOpenMeteoStateForTests(): void {
  openMeteoCache.clear();
  requestTimestamps.length = 0;
}

function isWithinOpenMeteoRateBudget(): boolean {
  const oneMinuteAgo = Date.now() - 60_000;
  while (requestTimestamps.length > 0 && requestTimestamps[0] < oneMinuteAgo) {
    requestTimestamps.shift();
  }
  // Respect published non-commercial API limits conservatively (max 20/min)
  return requestTimestamps.length < 20;
}

/**
 * Optional Open-Meteo weather integration for Tamil Nadu districts.
 * Always caches responses for 15 minutes, displays required attribution and
 * non-commercial notice, and NEVER presents Open-Meteo data as official IMD warnings.
 */
export async function fetchOpenMeteoDistrictWeather(
  districtName: string = "Chennai"
): Promise<OpenMeteoForecastResult> {
  const district =
    findTamilNaduDistrict(districtName) ?? findTamilNaduDistrict("Chennai")!;
  const cacheKey = district.code;
  const cached = openMeteoCache.get(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  if (!isWithinOpenMeteoRateBudget()) {
    return {
      status: "error",
      provider: "open_meteo",
      district: district.name,
      coordinates: district.centroid,
      attribution: OPEN_METEO_ATTRIBUTION,
      termsUrl: OPEN_METEO_TERMS_URL,
      nonCommercialNotice: OPEN_METEO_NON_COMMERCIAL_NOTICE,
      isOfficialImdWarning: false,
      observationTime: null,
      forecastWindow: null,
      currentTemperatureC: null,
      currentRainMm: null,
      currentWindKmh: null,
      next24hPrecipitationMm: null,
      cached: false,
      message: "Open-Meteo client-side request limit reached; wait before retrying.",
    };
  }

  try {
    requestTimestamps.push(Date.now());
    const [lng, lat] = district.centroid;
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation,rain,wind_speed_10m&hourly=temperature_2m,precipitation&forecast_days=2&timezone=Asia%2FKolkata`;

    const res = await fetchWithTimeoutAndRetry("Open-Meteo", url, {
      timeoutMs: 7000,
      retries: 1,
    });

    if (!res.ok) {
      return {
        status: "error",
        provider: "open_meteo",
        district: district.name,
        coordinates: district.centroid,
        attribution: OPEN_METEO_ATTRIBUTION,
        termsUrl: OPEN_METEO_TERMS_URL,
        nonCommercialNotice: OPEN_METEO_NON_COMMERCIAL_NOTICE,
        isOfficialImdWarning: false,
        observationTime: null,
        forecastWindow: null,
        currentTemperatureC: null,
        currentRainMm: null,
        currentWindKmh: null,
        next24hPrecipitationMm: null,
        cached: false,
        message: `Open-Meteo returned HTTP ${res.status}`,
      };
    }

    const parsed = openMeteoResponseSchema.parse(await res.json());
    const hourlyPrecip = (parsed.hourly?.precipitation ?? []).slice(0, 24);
    const next24hPrecipitationMm =
      hourlyPrecip.length > 0
        ? Number(
            hourlyPrecip
              .reduce<number>((sum, val) => sum + (val ?? 0), 0)
              .toFixed(2)
          )
        : null;

    const times = parsed.hourly?.time ?? [];
    const forecastWindow =
      times.length > 1
        ? `${times[0]} to ${times[Math.min(23, times.length - 1)]} (IST)`
        : null;

    const result: OpenMeteoForecastResult = {
      status: "connected",
      provider: "open_meteo",
      district: district.name,
      coordinates: district.centroid,
      attribution: OPEN_METEO_ATTRIBUTION,
      termsUrl: OPEN_METEO_TERMS_URL,
      nonCommercialNotice: OPEN_METEO_NON_COMMERCIAL_NOTICE,
      isOfficialImdWarning: false,
      observationTime: parsed.current?.time
        ? `${parsed.current.time} (IST)`
        : null,
      forecastWindow,
      currentTemperatureC: parsed.current?.temperature_2m ?? null,
      currentRainMm: parsed.current?.rain ?? parsed.current?.precipitation ?? null,
      currentWindKmh: parsed.current?.wind_speed_10m ?? null,
      next24hPrecipitationMm,
      cached: false,
      message: `Weather forecast loaded for ${district.name}. ${OPEN_METEO_ATTRIBUTION}`,
    };

    // Cache for 15 minutes to respect API limits
    openMeteoCache.set(cacheKey, result, 15 * 60_000);
    return result;
  } catch (err) {
    return {
      status: "error",
      provider: "open_meteo",
      district: district.name,
      coordinates: district.centroid,
      attribution: OPEN_METEO_ATTRIBUTION,
      termsUrl: OPEN_METEO_TERMS_URL,
      nonCommercialNotice: OPEN_METEO_NON_COMMERCIAL_NOTICE,
      isOfficialImdWarning: false,
      observationTime: null,
      forecastWindow: null,
      currentTemperatureC: null,
      currentRainMm: null,
      currentWindKmh: null,
      next24hPrecipitationMm: null,
      cached: false,
      message: err instanceof Error ? err.message : "Open-Meteo request failed",
    };
  }
}

export function getOpenMeteoHealthSummary(): DataSourceHealth {
  return {
    id: "open_meteo",
    providerName: "Open-Meteo (Optional Non-Commercial Forecast)",
    category: "weather",
    status: "RECENT",
    endpoint: "https://api.open-meteo.com/v1/forecast",
    lastCheckedAt: new Date().toISOString(),
    latencyMs: null,
    configured: true,
    message: `${OPEN_METEO_ATTRIBUTION} — Optional non-commercial forecast source (NOT official IMD warnings).`,
  };
}
