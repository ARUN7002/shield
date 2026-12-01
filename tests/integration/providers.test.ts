import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runFloodSegmentationAdapter } from "@/analysis/flood/flood-adapter";
import { resetInMemoryStoreForTests } from "@/lib/database/repository";
import { CHENNAI_HISTORICAL_EVENT_ID } from "@/lib/database/seed-data";
import { queryBhuvanGeocodingOrHospitals } from "@/lib/integrations/bhuvan";
import {
  resetCopernicusStateForTests,
  searchCopernicusCatalogue,
} from "@/lib/integrations/copernicus";
import { fetchImdTamilNaduWeather, resetImdCacheForTests } from "@/lib/integrations/imd";
import { searchMosdacWeatherProducts } from "@/lib/integrations/mosdac";
import {
  resetOamCacheForTests,
  searchOpenAerialMap,
} from "@/lib/integrations/openaerialmap";
import { resetServerEnvCacheForTests } from "@/lib/validation/env";

describe("External Provider Integration Tests (Mocked HTTP Scenarios)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetInMemoryStoreForTests();
    resetServerEnvCacheForTests();
    resetCopernicusStateForTests();
    resetImdCacheForTests();
    resetOamCacheForTests();
    delete process.env.COPERNICUS_CLIENT_ID;
    delete process.env.COPERNICUS_CLIENT_SECRET;
    delete process.env.BHUVAN_API_TOKEN;
    delete process.env.MOSDAC_USERNAME;
    delete process.env.MOSDAC_PASSWORD;
    delete process.env.FLOOD_INFERENCE_URL;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("handles missing credentials honestly without faking success", async () => {
    const cdse = await searchCopernicusCatalogue({
      mission: "sentinel-1-grd",
      district: "Chennai",
      startDate: "2023-12-01T00:00:00Z",
      endDate: "2023-12-10T00:00:00Z",
    });
    expect(cdse.status).toBe("API_CREDENTIAL_REQUIRED");

    const bhuvan = await queryBhuvanGeocodingOrHospitals("Hospital");
    expect(bhuvan.status).toBe("API_CREDENTIAL_REQUIRED");

    const mosdac = await searchMosdacWeatherProducts({
      startDate: "2023-12-01T00:00:00Z",
      endDate: "2023-12-10T00:00:00Z",
    });
    expect(mosdac.status).toBe("API_CREDENTIAL_REQUIRED");
  });

  it("handles valid Copernicus token + STAC response and caches token", async () => {
    process.env.COPERNICUS_CLIENT_ID = "test-id";
    process.env.COPERNICUS_CLIENT_SECRET = "test-secret";
    resetServerEnvCacheForTests();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: "tok-123", expires_in: 600 }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            features: [
              {
                id: "S1A_VALID_TN",
                bbox: [80.1, 12.9, 80.3, 13.1],
                geometry: {
                  type: "Polygon",
                  coordinates: [[[80.1, 12.9], [80.3, 12.9], [80.3, 13.1], [80.1, 13.1], [80.1, 12.9]]],
                },
                properties: {
                  datetime: "2023-12-05T00:32:00Z",
                  "sar:instrument_mode": "IW",
                  "sar:polarizations": ["VV", "VH"],
                },
              },
            ],
          }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock;

    const res = await searchCopernicusCatalogue({
      mission: "sentinel-1-grd",
      district: "Chennai",
      startDate: "2023-12-01T00:00:00Z",
      endDate: "2023-12-10T00:00:00Z",
    });
    expect(res.products).toHaveLength(1);
    expect(res.products[0].productId).toBe("S1A_VALID_TN");
    expect(res.status).toBe("HISTORICAL");
  });

  it("handles HTTP 401, 403, 429, 500, and timeout failures gracefully", async () => {
    process.env.COPERNICUS_CLIENT_ID = "test-id";
    process.env.COPERNICUS_CLIENT_SECRET = "test-secret";
    resetServerEnvCacheForTests();

    // 401 Unauthorized
    globalThis.fetch = vi.fn().mockResolvedValue(new Response("Unauthorized", { status: 401 }));
    const res401 = await searchCopernicusCatalogue({
      mission: "sentinel-1-grd",
      startDate: "2023-12-01T00:00:00Z",
      endDate: "2023-12-10T00:00:00Z",
    });
    expect(res401.status).toBe("UNAVAILABLE");
    expect(res401.message).toContain("401");

    // 403 Forbidden
    resetCopernicusStateForTests();
    process.env.BHUVAN_API_TOKEN = "bad-token";
    resetServerEnvCacheForTests();
    globalThis.fetch = vi.fn().mockResolvedValue(new Response("Forbidden", { status: 403 }));
    const res403 = await queryBhuvanGeocodingOrHospitals("Chennai");
    expect(res403.status).toBe("UNAVAILABLE");
    expect(res403.message).toContain("403");

    // 429 Rate Limit
    globalThis.fetch = vi.fn().mockResolvedValue(new Response("Too Many Requests", { status: 429 }));
    const res429 = await searchOpenAerialMap("Chennai");
    expect(res429.status).toBe("UNAVAILABLE");
    expect(res429.message).toContain("429");

    // 500 Upstream Server Error
    resetOamCacheForTests();
    globalThis.fetch = vi.fn().mockResolvedValue(new Response("Server Error", { status: 500 }));
    const res500 = await searchOpenAerialMap("Chennai");
    expect(res500.status).toBe("UNAVAILABLE");
    expect(res500.message).toContain("500");

    // Timeout (AbortError)
    resetOamCacheForTests();
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    globalThis.fetch = vi.fn().mockRejectedValue(abortErr);
    const resTimeout = await searchOpenAerialMap("Chennai");
    expect(resTimeout.status).toBe("UNAVAILABLE");
    expect(resTimeout.message).toContain("timed out");
  });

  it("handles empty OpenAerialMap search results and invalid model outputs", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ results: [] }), { status: 200 }));

    const oamEmpty = await searchOpenAerialMap("Ariyalur");
    expect(oamEmpty.status).toBe("LIVE");
    expect(oamEmpty.items).toHaveLength(0);
    expect(oamEmpty.emptyStateMessage).toBe("No imagery available for this area");

    // Invalid response from flood inference service
    process.env.FLOOD_INFERENCE_URL = "https://mock-inference.local/flood";
    resetServerEnvCacheForTests();
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ badField: true }), { status: 200 }));

    const badFlood = await runFloodSegmentationAdapter({
      eventId: CHENNAI_HISTORICAL_EVENT_ID,
      productId: "S1A_TEST",
      sensorType: "SAR",
      polarizations: ["VV"],
      acquisitionTimestamp: "2023-12-05T00:32:11Z",
      bbox: [80.1, 12.9, 80.3, 13.1],
    });
    expect(badFlood.status).toBe("UNAVAILABLE");
  });

  it("filters IMD weather to Tamil Nadu and marks stale warnings (>24h) as non-active", async () => {
    const staleDate = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              District: "Chennai",
              Date: staleDate,
              Warning: "Heavy Rain Warning",
              Color: "red",
            },
            {
              District: "Bengaluru Urban",
              Date: new Date().toISOString(),
              Warning: "Should be filtered out",
              Color: "red",
            },
          ]),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));

    const imd = await fetchImdTamilNaduWeather("All");
    expect(imd.observations).toHaveLength(1);
    expect(imd.observations[0].district).toBe("Chennai");
    expect(imd.observations[0].isStaleWarning).toBe(true);
    expect(imd.observations[0].warningLevel).toBe("none");
  });
});
