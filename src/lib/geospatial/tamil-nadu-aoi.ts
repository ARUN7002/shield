import * as turf from "@turf/turf";
import type {
  Feature,
  FeatureCollection,
  Geometry,
  LineString,
  MultiPolygon,
  Polygon,
} from "geojson";
import {
  TAMIL_NADU_BBOX,
  TAMIL_NADU_BOUNDARY_POLYGON,
  TAMIL_NADU_DISTRICTS,
} from "../../../config/tamil-nadu";
import type { FloodPolygonFeature, GeoFacility } from "@/types";

export interface AoiValidationResult {
  valid: boolean;
  withinTamilNadu: boolean;
  district: string | null;
  reason?: string;
}

export function isValidWgs84Coordinate(lng: number, lat: number): boolean {
  return (
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= -180 &&
    lng <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

export function isPointInTamilNadu(lng: number, lat: number): boolean {
  if (!isValidWgs84Coordinate(lng, lat)) return false;
  const [minLng, minLat, maxLng, maxLat] = TAMIL_NADU_BBOX;
  if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) {
    return false;
  }
  const pt = turf.point([lng, lat]);
  return turf.booleanPointInPolygon(pt, TAMIL_NADU_BOUNDARY_POLYGON);
}

export function resolveDistrictForPoint(lng: number, lat: number): string | null {
  if (!isPointInTamilNadu(lng, lat)) return null;
  const pt = turf.point([lng, lat]);

  for (const district of TAMIL_NADU_DISTRICTS) {
    if (turf.booleanPointInPolygon(pt, district.polygon)) {
      return district.name;
    }
  }

  // Fallback within Tamil Nadu to nearest district headquarters/centroid
  let nearestName: string | null = null;
  let minDist = Infinity;
  for (const district of TAMIL_NADU_DISTRICTS) {
    const d = turf.distance(pt, turf.point(district.centroid), { units: "kilometers" });
    if (d < minDist) {
      minDist = d;
      nearestName = district.name;
    }
  }
  return nearestName;
}

export function validatePointInTamilNadu(
  lng: number,
  lat: number
): AoiValidationResult {
  if (!isValidWgs84Coordinate(lng, lat)) {
    return {
      valid: false,
      withinTamilNadu: false,
      district: null,
      reason: `Invalid WGS84 coordinates [${lng}, ${lat}]`,
    };
  }

  const inside = isPointInTamilNadu(lng, lat);
  if (!inside) {
    return {
      valid: false,
      withinTamilNadu: false,
      district: null,
      reason: `Coordinates [${lng.toFixed(4)}, ${lat.toFixed(4)}] fall outside Tamil Nadu AOI`,
    };
  }

  return {
    valid: true,
    withinTamilNadu: true,
    district: resolveDistrictForPoint(lng, lat),
  };
}

export function validateGeometryInTamilNadu(
  geometry: Geometry
): AoiValidationResult {
  try {
    const feature = turf.feature(geometry);
    const tnFeature = turf.feature(TAMIL_NADU_BOUNDARY_POLYGON);

    if (geometry.type === "Point") {
      const [lng, lat] = geometry.coordinates;
      return validatePointInTamilNadu(lng, lat);
    }

    const intersects = turf.booleanIntersects(feature, tnFeature);
    if (!intersects) {
      return {
        valid: false,
        withinTamilNadu: false,
        district: null,
        reason: "Geometry does not intersect Tamil Nadu state boundary AOI",
      };
    }

    const centroid = turf.centroid(feature);
    const [cLng, cLat] = centroid.geometry.coordinates;
    const district = resolveDistrictForPoint(cLng, cLat);

    return {
      valid: true,
      withinTamilNadu: true,
      district,
    };
  } catch (error) {
    return {
      valid: false,
      withinTamilNadu: false,
      district: null,
      reason:
        error instanceof Error
          ? `Invalid GeoJSON geometry: ${error.message}`
          : "Invalid GeoJSON geometry",
    };
  }
}

export function calculateAreaSqMeters(geometry: Polygon | MultiPolygon): number {
  return Number(turf.area(geometry).toFixed(2));
}

export function calculateAreaSqKm(geometry: Polygon | MultiPolygon): number {
  return Number((turf.area(geometry) / 1_000_000).toFixed(4));
}

export function calculateDistanceKm(
  from: [number, number],
  to: [number, number]
): number {
  return Number(
    turf.distance(turf.point(from), turf.point(to), { units: "kilometers" }).toFixed(3)
  );
}

export function calculateDistanceMeters(
  from: [number, number],
  to: [number, number]
): number {
  return Number(
    (turf.distance(turf.point(from), turf.point(to), { units: "kilometers" }) * 1000).toFixed(2)
  );
}

export function findNearestFacilities(
  targetPoint: [number, number],
  facilities: GeoFacility[],
  typeFilter?: "hospital" | "shelter",
  limit = 5
): Array<{
  facility: GeoFacility;
  distanceKm: number;
  coordinates: [number, number];
}> {
  const origin = turf.point(targetPoint);
  const candidates = facilities
    .filter((f) => (typeFilter ? f.featureType === typeFilter : f.featureType === "hospital" || f.featureType === "shelter"))
    .map((facility) => {
      const pt =
        facility.geometry.type === "Point"
          ? (facility.geometry.coordinates as [number, number])
          : (turf.centroid(facility.geometry).geometry.coordinates as [number, number]);
      const distanceKm = Number(
        turf.distance(origin, turf.point(pt), { units: "kilometers" }).toFixed(2)
      );
      return { facility, distanceKm, coordinates: pt };
    })
    .sort((a, b) => a.distanceKm - b.distanceKm);

  return candidates.slice(0, limit);
}

export function analyzeRoadFloodIntersections(
  roads: GeoFacility[],
  floodPolygons: FloodPolygonFeature[]
): Array<{
  roadId: string;
  roadName: string;
  district: string;
  intersectingFloodIds: string[];
  roadStatus: "verified_passable" | "hazard_conflict" | "uncertain_unverified";
  reason: string;
}> {
  return roads
    .filter((r) => r.featureType === "road" && r.geometry.type === "LineString")
    .map((road) => {
      const roadFeature = turf.feature(road.geometry as LineString);
      const conflicts: string[] = [];

      for (const flood of floodPolygons) {
        const floodFeature = turf.feature(flood.geometry);
        if (turf.booleanIntersects(roadFeature, floodFeature)) {
          conflicts.push(flood.id);
        }
      }

      if (conflicts.length > 0) {
        return {
          roadId: road.id,
          roadName: road.name,
          district: road.district,
          intersectingFloodIds: conflicts,
          roadStatus: "hazard_conflict" as const,
          reason: `Intersects ${conflicts.length} validated flood polygon(s)`,
        };
      }

      if (road.passabilityVerified && road.isPassable === true) {
        return {
          roadId: road.id,
          roadName: road.name,
          district: road.district,
          intersectingFloodIds: [],
          roadStatus: "verified_passable" as const,
          reason: "Verified passable by field/telemetry check",
        };
      }

      return {
        roadId: road.id,
        roadName: road.name,
        district: road.district,
        intersectingFloodIds: [],
        roadStatus: "uncertain_unverified" as const,
        reason: "No flood polygon intersection detected, but field road conditions are not verified",
      };
    });
}

export function buildEpsg4326FeatureCollection(
  features: Array<Feature<Geometry>>
): FeatureCollection<Geometry> & {
  crs: { type: "name"; properties: { name: string } };
  attribution: string;
} {
  return {
    type: "FeatureCollection",
    crs: {
      type: "name",
      properties: {
        name: "urn:ogc:def:crs:EPSG::4326",
      },
    },
    attribution:
      "© OpenStreetMap contributors | Tamil Nadu Disaster Intelligence Network (TN-DIN)",
    features,
  };
}
