import { computeMultiTemporalFloodChange } from "@/analysis/flood/change-detection";
import { runFloodSegmentationAdapter } from "@/analysis/flood/flood-adapter";
import { repository } from "@/lib/database/repository";
import { searchCopernicusCatalogue } from "@/lib/integrations/copernicus";
import { collectAllSourceHealth } from "@/lib/integrations/health";
import { fetchImdTamilNaduWeather } from "@/lib/integrations/imd";
import { searchOpenAerialMap } from "@/lib/integrations/openaerialmap";
import type { WorkflowStateType } from "@/agents/state";

/**
 * Agent 1 — Data Collection Agent
 * Determines target AOI/district, checks source availability & timestamps,
 * queries Copernicus, IMD weather, and OpenAerialMap (with graceful fallback to stored historical data).
 */
export async function dataCollectionNode(
  state: WorkflowStateType
): Promise<Partial<WorkflowStateType>> {
  const event = await repository.getEventById(state.eventId);
  if (!event) {
    throw new Error(`Disaster event '${state.eventId}' not found.`);
  }

  const district =
    state.districtFilter !== "All" ? state.districtFilter : event.district;

  const [sourceStatuses, imdResult, copernicusResult, oamResult, storedWeather] =
    await Promise.all([
      collectAllSourceHealth(),
      fetchImdTamilNaduWeather(district),
      searchCopernicusCatalogue({
        mission: "sentinel-1-grd",
        district,
        startDate: event.startedAt,
        endDate: event.endedAt ?? new Date().toISOString(),
      }),
      searchOpenAerialMap(district),
      repository.listWeather(district),
    ]);

  const storedProducts = await repository.listSatelliteProducts();
  const satelliteProducts =
    copernicusResult.products.length > 0
      ? copernicusResult.products
      : storedProducts;

  const weatherObservations =
    imdResult.observations.length > 0 ? imdResult.observations : storedWeather;

  return {
    event,
    sourceStatuses,
    satelliteProducts,
    weatherObservations,
    traceLog: [
      `[Agent 1: DataCollection] Event='${event.eventCode}' District='${district}' | SatelliteProducts=${satelliteProducts.length} (${copernicusResult.status}) | Weather=${weatherObservations.length} (${imdResult.status}) | OAM=${oamResult.items.length}`,
    ],
  };
}

/**
 * Agent 2 — Satellite Analysis Agent
 * Runs Sentinel-1 SAR flood inference (or explicit demo polygons when unconfigured),
 * computes multi-temporal change comparison, and preserves georeferenced flood polygons.
 */
export async function satelliteAnalysisNode(
  state: WorkflowStateType
): Promise<Partial<WorkflowStateType>> {
  const primarySar =
    state.satelliteProducts.find((p) => p.mission.includes("Sentinel-1")) ??
    state.satelliteProducts[0];

  let floodPolygons = await repository.listFloodPolygons(
    state.eventId,
    state.districtFilter === "All" ? undefined : state.districtFilter
  );

  let adapterNote = "Using stored validated flood polygons";
  if (primarySar) {
    const inferenceRes = await runFloodSegmentationAdapter({
      eventId: state.eventId,
      productId: primarySar.productId,
      sensorType: "SAR",
      polarizations: primarySar.polarisation
        ? primarySar.polarisation.split("+")
        : ["VV", "VH"],
      acquisitionTimestamp: primarySar.acquisitionTimestamp,
      bbox: primarySar.bbox,
      useDemoSample: state.useDemoSample,
    });

    if (inferenceRes.polygons.length > 0) {
      floodPolygons =
        state.districtFilter === "All"
          ? inferenceRes.polygons
          : inferenceRes.polygons.filter(
              (fp) =>
                fp.district.toLowerCase() === state.districtFilter.toLowerCase()
            );
    }
    adapterNote = `${inferenceRes.status}: ${inferenceRes.message}`;
  }

  const changeComparison = computeMultiTemporalFloodChange({
    products: state.satelliteProducts,
    preFloodPolygons: [],
    postFloodPolygons: floodPolygons,
  });

  return {
    floodPolygons,
    changeComparison,
    traceLog: [
      `[Agent 2: SatelliteAnalysis] FloodPolygons=${floodPolygons.length} | TotalArea=${floodPolygons.reduce((s, f) => s + f.areaSqKm, 0).toFixed(2)} sq km | ${adapterNote}`,
    ],
  };
}
