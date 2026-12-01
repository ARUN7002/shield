import * as turf from "@turf/turf";
import { repository } from "@/lib/database/repository";
import {
  analyzeRoadFloodIntersections,
  findNearestFacilities,
  validateGeometryInTamilNadu,
} from "@/lib/geospatial/tamil-nadu-aoi";
import type { SpatialHazardZoneSummary, WorkflowStateType } from "@/agents/state";
import type { DamageClass } from "@/types";

const DAMAGE_ORDER: Record<DamageClass, number> = {
  "no-damage": 0,
  unclassified: 1,
  "minor-damage": 2,
  "major-damage": 3,
  destroyed: 4,
};

/**
 * Agent 5 — Geospatial Intelligence Agent
 * Validates Tamil Nadu AOI boundaries, computes nearest hospitals/shelters,
 * analyzes road-flood spatial intersections, and aggregates spatial hazard zones.
 */
export async function geospatialIntelligenceNode(
  state: WorkflowStateType
): Promise<Partial<WorkflowStateType>> {
  const facilities = await repository.listFacilities();
  const roadIntersections = analyzeRoadFloodIntersections(
    facilities,
    state.floodPolygons
  );

  const zones: SpatialHazardZoneSummary[] = [];

  for (const fp of state.floodPolygons) {
    const aoi = validateGeometryInTamilNadu(fp.geometry);
    if (!aoi.withinTamilNadu) continue;

    const centroid = turf.centroid(fp.geometry).geometry.coordinates as [
      number,
      number,
    ];
    const nearestHospitals = findNearestFacilities(centroid, facilities, "hospital", 3).map(
      (h) => ({
        id: h.facility.id,
        name: h.facility.name,
        distanceKm: h.distanceKm,
        coordinates: h.coordinates,
      })
    );
    const nearestShelters = findNearestFacilities(centroid, facilities, "shelter", 3).map(
      (s) => ({
        id: s.facility.id,
        name: s.facility.name,
        distanceKm: s.distanceKm,
        coordinates: s.coordinates,
      })
    );

    // Match detections inside or within 2.5km of this flood zone
    const nearbyDetections = state.detections.filter((det) => {
      if (!det.georeferenced || !det.coordinates) return false;
      const distKm = turf.distance(turf.point(centroid), turf.point(det.coordinates), {
        units: "kilometers",
      });
      return (
        turf.booleanPointInPolygon(turf.point(det.coordinates), fp.geometry) ||
        distKm <= 2.5
      );
    });

    // Match damage assessments inside or within 2.5km
    const nearbyDamage = state.damageAssessments.filter((dmg) => {
      const dmgCentroid = turf.centroid(dmg.footprint).geometry.coordinates as [
        number,
        number,
      ];
      const distKm = turf.distance(turf.point(centroid), turf.point(dmgCentroid), {
        units: "kilometers",
      });
      return (
        turf.booleanIntersects(turf.feature(dmg.footprint), turf.feature(fp.geometry)) ||
        distKm <= 2.5
      );
    });

    let maxDamageClass: DamageClass = "no-damage";
    for (const d of nearbyDamage) {
      if (DAMAGE_ORDER[d.damageClass] > DAMAGE_ORDER[maxDamageClass]) {
        maxDamageClass = d.damageClass;
      }
    }

    const districtRoads = roadIntersections.filter(
      (r) =>
        r.district.toLowerCase() === fp.district.toLowerCase() ||
        r.intersectingFloodIds.includes(fp.id)
    );

    const confidences = [
      fp.confidence,
      ...nearbyDetections.map((d) => d.confidence),
      ...nearbyDamage.map((d) => d.confidence),
    ];
    const avgConfidence =
      confidences.reduce((s, c) => s + c, 0) / confidences.length;

    zones.push({
      zoneId: fp.id,
      locality: fp.locality,
      district: fp.district,
      center: centroid,
      floodAreaSqKm: fp.areaSqKm,
      depthMeasured: fp.depthMeasured,
      estimatedDepthMeters: fp.estimatedDepthMeters ?? null,
      personDetections: nearbyDetections.filter((d) => d.objectClass === "person")
        .length,
      vehicleDetections: nearbyDetections.filter((d) => d.objectClass === "vehicle")
        .length,
      maxDamageClass,
      nearestHospitals,
      nearestShelters,
      roadAssessments: districtRoads.map((r) => ({
        roadName: r.roadName,
        roadStatus: r.roadStatus,
        reason: r.reason,
      })),
      observationTimestamp: fp.acquisitionTimestamp,
      avgConfidence: Number(avgConfidence.toFixed(3)),
      evidenceRefs: [
        fp.id,
        ...nearbyDetections.map((d) => d.id),
        ...nearbyDamage.map((d) => d.id),
      ],
    });
  }

  return {
    facilities,
    spatialZones: zones,
    traceLog: [
      `[Agent 5: GeospatialIntelligence] Analyzed ${zones.length} Tamil Nadu hazard zones | RoadIntersections=${roadIntersections.filter((r) => r.roadStatus === "hazard_conflict").length} conflicts`,
    ],
  };
}
