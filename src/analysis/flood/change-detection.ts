import * as turf from "@turf/turf";
import type { FloodPolygonFeature, SatelliteProduct } from "@/types";

export interface ChangeComparisonSummary {
  baselineProductId: string | null;
  postEventProductId: string | null;
  baselineAreaSqKm: number;
  postEventAreaSqKm: number;
  netChangeSqKm: number;
  newInundationZones: Array<{
    locality: string;
    district: string;
    areaSqKm: number;
  }>;
  methodReference: string;
  note: string;
}

/**
 * Multi-temporal satellite before-and-after comparison helper
 * (referencing rschange multi-temporal methodology without bundling CUDA/Mamba weights).
 */
export function computeMultiTemporalFloodChange(params: {
  products: SatelliteProduct[];
  preFloodPolygons: FloodPolygonFeature[];
  postFloodPolygons: FloodPolygonFeature[];
}): ChangeComparisonSummary {
  const sorted = [...params.products].sort(
    (a, b) =>
      Date.parse(a.acquisitionTimestamp) - Date.parse(b.acquisitionTimestamp)
  );
  const baseline = sorted[0] ?? null;
  const postEvent = sorted.length > 1 ? sorted[sorted.length - 1] : sorted[0] ?? null;

  const baselineAreaSqKm = Number(
    params.preFloodPolygons.reduce((s, p) => s + p.areaSqKm, 0).toFixed(4)
  );
  const postEventAreaSqKm = Number(
    params.postFloodPolygons.reduce((s, p) => s + p.areaSqKm, 0).toFixed(4)
  );

  const newInundationZones: ChangeComparisonSummary["newInundationZones"] = [];
  for (const post of params.postFloodPolygons) {
    const overlapsBaseline = params.preFloodPolygons.some((pre) =>
      turf.booleanIntersects(turf.feature(post.geometry), turf.feature(pre.geometry))
    );
    if (!overlapsBaseline) {
      newInundationZones.push({
        locality: post.locality,
        district: post.district,
        areaSqKm: post.areaSqKm,
      });
    }
  }

  return {
    baselineProductId: baseline?.productId ?? null,
    postEventProductId: postEvent?.productId ?? null,
    baselineAreaSqKm,
    postEventAreaSqKm,
    netChangeSqKm: Number((postEventAreaSqKm - baselineAreaSqKm).toFixed(4)),
    newInundationZones,
    methodReference: "Multi-temporal SAR/Optical Change Comparison (RSChange reference)",
    note:
      params.preFloodPolygons.length === 0
        ? "No standing water polygons in pre-event baseline; post-event inundation represents net expansion."
        : "Compared pre-event standing water mask against post-event inundation extent.",
  };
}
