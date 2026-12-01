/**
 * Centralized Basemap Configuration for TN-DIN (Tamil Nadu Disaster Intelligence Network).
 *
 * Uses OpenFreeMap (keyless vector tiles) as the default basemap provider.
 * OpenFreeMap is a public volunteer/community-hosted service with NO SLA;
 * keep all basemap settings centralized here so the provider/style can be swapped
 * in one place without touching individual map components.
 *
 * Do NOT use tile.openstreetmap.org raster tiles for production traffic.
 */

export interface BasemapProviderConfig {
  id: string;
  name: string;
  styleUrl: string;
  requiresApiKey: boolean;
  hasSla: boolean;
  attribution: string;
  slaNotice: string;
}

export const OPENFREEMAP_LIBERTY_BASEMAP: BasemapProviderConfig = {
  id: "openfreemap-liberty",
  name: "OpenFreeMap Liberty Vector",
  styleUrl: "https://tiles.openfreemap.org/styles/liberty",
  requiresApiKey: false,
  hasSla: false,
  attribution:
    "Map style by OpenFreeMap • Vector tiles by OpenMapTiles • Data © OpenStreetMap contributors",
  slaNotice:
    "Public OpenFreeMap service has no SLA; replaceable via src/config/basemap.ts.",
};

export const BASEMAP_PROVIDERS: Record<string, BasemapProviderConfig> = {
  "openfreemap-liberty": OPENFREEMAP_LIBERTY_BASEMAP,
};

export function getActiveBasemapConfig(
  providerId: string = "openfreemap-liberty"
): BasemapProviderConfig {
  return BASEMAP_PROVIDERS[providerId] ?? OPENFREEMAP_LIBERTY_BASEMAP;
}

/**
 * Fallback inline blank dark canvas style used only if the remote vector style
 * is unreachable (e.g., offline environments) so GeoJSON layers still render.
 */
export const FALLBACK_VECTOR_CANVAS_STYLE = {
  version: 8 as const,
  sources: {},
  layers: [
    {
      id: "fallback-dark-canvas",
      type: "background" as const,
      paint: { "background-color": "#0b1222" },
    },
  ],
};
