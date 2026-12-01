import { readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as adminTestPost } from "@/app/api/admin/integrations/test/route";
import { getActiveBasemapConfig } from "@/config/basemap";
import { isTrustedAdminUser } from "@/lib/auth/admin";
import { resetIntegrationStatusStoreForTests } from "@/lib/database/integration-status";
import { resetSupabaseClientForTests } from "@/lib/database/supabase";
import {
  checkCopernicusHealth,
  resetCopernicusStateForTests,
} from "@/lib/integrations/copernicus";
import {
  OPEN_METEO_ATTRIBUTION,
  fetchOpenMeteoDistrictWeather,
  resetOpenMeteoStateForTests,
} from "@/lib/integrations/open-meteo";
import {
  resetOamCacheForTests,
  searchOpenAerialMap,
} from "@/lib/integrations/openaerialmap";
import { resetRateLimiterForTests } from "@/lib/utilities/rate-limit";
import { resetServerEnvCacheForTests } from "@/lib/validation/env";

describe("Final Engineering Additions Verification", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetServerEnvCacheForTests();
    resetSupabaseClientForTests();
    resetIntegrationStatusStoreForTests();
    resetRateLimiterForTests();
    resetCopernicusStateForTests();
    resetOpenMeteoStateForTests();
    resetOamCacheForTests();
    delete process.env.ADMIN_API_KEY;
    delete process.env.COPERNICUS_CLIENT_ID;
    delete process.env.COPERNICUS_CLIENT_SECRET;
    delete process.env.FLOOD_INFERENCE_URL;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("1. Basemap: uses OpenFreeMap Liberty vector style with required attribution and no tile.openstreetmap.org", () => {
    const cfg = getActiveBasemapConfig();
    expect(cfg.styleUrl).toBe("https://tiles.openfreemap.org/styles/liberty");
    expect(cfg.requiresApiKey).toBe(false);
    expect(cfg.hasSla).toBe(false);
    expect(cfg.attribution).toContain("OpenFreeMap");
    expect(cfg.attribution).toContain("OpenMapTiles");
    expect(cfg.attribution).toContain("OpenStreetMap");

    const mapSource = readFileSync(
      path.join(process.cwd(), "src/components/map/TamilNaduMap.tsx"),
      "utf8"
    );
    expect(mapSource).not.toContain("tile.openstreetmap.org");
  });

  it("2. Integration Status RLS & Admin Auth: rejects user_metadata admin spoofing and verifies RLS SQL", () => {
    expect(
      isTrustedAdminUser({
        id: "user-1",
        app_metadata: {},
        user_metadata: { role: "admin" }, // user-editable, MUST be rejected
      })
    ).toBe(false);

    expect(
      isTrustedAdminUser({
        id: "admin-1",
        app_metadata: { role: "admin" },
        user_metadata: {},
      })
    ).toBe(true);

    const migrationSql = readFileSync(
      path.join(
        process.cwd(),
        "supabase/migrations/0002_integration_status_and_rate_limits.sql"
      ),
      "utf8"
    );
    expect(migrationSql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(migrationSql).toContain("'app_metadata'");
    expect(migrationSql).not.toContain("'user_metadata'");
    expect(migrationSql).toContain("FOR SELECT");
  });

  it("3. Admin Test Endpoint: enforces 401 unauthenticated, 400 allowlist/URL rejection, and 429 rate limiting", async () => {
    // Unauthenticated -> 401
    const unauthReq = new NextRequest("http://localhost/api/admin/integrations/test", {
      method: "POST",
      body: JSON.stringify({ provider: "copernicus" }),
    });
    const unauthRes = await adminTestPost(unauthReq);
    expect(unauthRes.status).toBe(401);

    // Authenticated Admin via server-only ADMIN_API_KEY
    process.env.ADMIN_API_KEY = "super-secret-admin-test-key";

    // Reject arbitrary URLs / extra fields -> 400
    const badUrlReq = new NextRequest("http://localhost/api/admin/integrations/test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-admin-api-key": "super-secret-admin-test-key",
      },
      body: JSON.stringify({
        provider: "copernicus",
        url: "https://evil.example.com/ssrf",
      }),
    });
    const badUrlRes = await adminTestPost(badUrlReq);
    expect(badUrlRes.status).toBe(400);

    // Valid allowlisted test for unconfigured inference -> returns not_configured
    const infReq = new NextRequest("http://localhost/api/admin/integrations/test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-admin-api-key": "super-secret-admin-test-key",
      },
      body: JSON.stringify({ provider: "flood_inference" }),
    });
    const infRes = await adminTestPost(infReq);
    expect(infRes.status).toBe(200);
    const infBody = await infRes.json();
    expect(infBody.status).toBe("not_configured");

    // Exhaust rate limit (10 reqs/min -> 11th returns 429)
    for (let i = 0; i < 9; i++) {
      await adminTestPost(
        new NextRequest("http://localhost/api/admin/integrations/test", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-admin-api-key": "super-secret-admin-test-key",
          },
          body: JSON.stringify({ provider: "vedas" }),
        })
      );
    }
    const rateLimitedRes = await adminTestPost(
      new NextRequest("http://localhost/api/admin/integrations/test", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-api-key": "super-secret-admin-test-key",
        },
        body: JSON.stringify({ provider: "vedas" }),
      })
    );
    expect(rateLimitedRes.status).toBe(429);
  });

  it("4. Copernicus: never claims Connected from env vars alone without real auth test", async () => {
    process.env.COPERNICUS_CLIENT_ID = "id-set";
    process.env.COPERNICUS_CLIENT_SECRET = "secret-set";
    resetServerEnvCacheForTests();

    const preTestHealth = await checkCopernicusHealth();
    expect(preTestHealth.status).toBe("API_CREDENTIAL_REQUIRED");
    expect(preTestHealth.configured).toBe(false);

    // Now run real admin test against mocked OAuth2 endpoint
    process.env.ADMIN_API_KEY = "admin-key-2";
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ access_token: "live-tok", expires_in: 600 }), {
        status: 200,
      })
    );

    const testRes = await adminTestPost(
      new NextRequest("http://localhost/api/admin/integrations/test", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-api-key": "admin-key-2",
        },
        body: JSON.stringify({ provider: "copernicus" }),
      })
    );
    const body = await testRes.json();
    expect(body.status).toBe("connected");

    const postTestHealth = await checkCopernicusHealth();
    expect(postTestHealth.status).toBe("LIVE");
  });

  it("5. Open-Meteo: enforces attribution, non-commercial notice, caching, and never IMD warnings", async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          latitude: 13.04,
          longitude: 80.24,
          current: {
            time: "2026-12-01T11:30",
            temperature_2m: 28.5,
            rain: 1.2,
            wind_speed_10m: 14,
          },
          hourly: {
            time: ["2026-12-01T11:00", "2026-12-01T12:00"],
            precipitation: [1.2, 0.8],
          },
        }),
        { status: 200 }
      )
    );

    const first = await fetchOpenMeteoDistrictWeather("Chennai");
    expect(first.status).toBe("connected");
    expect(first.attribution).toBe(OPEN_METEO_ATTRIBUTION);
    expect(first.nonCommercialNotice).toContain("Non-commercial");
    expect(first.isOfficialImdWarning).toBe(false);
    expect(first.cached).toBe(false);

    const second = await fetchOpenMeteoDistrictWeather("Chennai");
    expect(second.cached).toBe(true);
  });

  it("6. OpenAerialMap: displays 'No imagery available for this area' on empty response", async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ results: [] }), { status: 200 }));

    const res = await searchOpenAerialMap("Chennai");
    expect(res.items).toHaveLength(0);
    expect(res.emptyStateMessage).toBe("No imagery available for this area");
  });
});
