import type { FeatureCollection, Geometry, Polygon } from "geojson";
import type {
  DamageAssessmentRecord,
  DetectionRecord,
  FloodPolygonFeature,
  GeoFacility,
  SatelliteProduct,
  TamilNaduDistrict,
} from "@/types";

export interface MapGeoCollections {
  tnBoundaryFc: FeatureCollection<Geometry>;
  districtsFc: FeatureCollection<Geometry>;
  satelliteFc: FeatureCollection<Geometry>;
  floodFc: FeatureCollection<Geometry>;
  detectionsFc: FeatureCollection<Geometry>;
  damageFc: FeatureCollection<Geometry>;
  roadsFc: FeatureCollection<Geometry>;
  hospitalsFc: FeatureCollection<Geometry>;
  sheltersFc: FeatureCollection<Geometry>;
}

export function buildMapGeoCollections(params: {
  tamilNaduBoundary: Polygon;
  districts: TamilNaduDistrict[];
  satelliteProducts: SatelliteProduct[];
  floodPolygons: FloodPolygonFeature[];
  detections: DetectionRecord[];
  damageAssessments: DamageAssessmentRecord[];
  facilities: GeoFacility[];
}): MapGeoCollections {
  return {
    tnBoundaryFc: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: params.tamilNaduBoundary,
          properties: { name: "Tamil Nadu State AOI" },
        },
      ],
    },
    districtsFc: {
      type: "FeatureCollection",
      features: params.districts.map((d) => ({
        type: "Feature",
        geometry: d.polygon,
        properties: {
          name: d.name,
          code: d.code,
          floodProneness: d.floodProneness,
        },
      })),
    },
    satelliteFc: {
      type: "FeatureCollection",
      features: params.satelliteProducts.map((s) => ({
        type: "Feature",
        geometry: s.footprint,
        properties: {
          title: `${s.mission} (${s.productId})`,
          provider: s.provider,
          acquisitionTimestamp: s.acquisitionTimestamp,
          provenanceMode: s.provenanceMode,
        },
      })),
    },
    floodFc: {
      type: "FeatureCollection",
      features: params.floodPolygons.map((f) => ({
        type: "Feature",
        id: f.id,
        geometry: f.geometry,
        properties: {
          id: f.id,
          title: f.locality,
          district: f.district,
          areaSqKm: f.areaSqKm,
          confidence: f.confidence,
          source: f.source,
          acquisitionTimestamp: f.acquisitionTimestamp,
          provenanceMode: f.provenanceMode,
        },
      })),
    },
    detectionsFc: {
      type: "FeatureCollection",
      features: params.detections
        .filter((d) => d.georeferenced && d.coordinates)
        .map((d) => ({
          type: "Feature",
          id: d.id,
          geometry: { type: "Point", coordinates: d.coordinates! },
          properties: {
            id: d.id,
            title: `UAV ${d.objectClass} (${Math.round(d.confidence * 100)}%)`,
            objectClass: d.objectClass,
            confidence: d.confidence,
            uncertaintyMeters: d.uncertaintyMeters,
            district: d.district,
            detectedAt: d.detectedAt,
            provenanceMode: d.provenanceMode,
          },
        })),
    },
    damageFc: {
      type: "FeatureCollection",
      features: params.damageAssessments.map((d) => ({
        type: "Feature",
        id: d.id,
        geometry: d.footprint,
        properties: {
          id: d.id,
          title: d.buildingRef ?? "Assessed Structure",
          damageClass: d.damageClass,
          confidence: d.confidence,
          district: d.district,
          uncertaintyReason: d.uncertaintyReason,
          assessedAt: d.assessedAt,
        },
      })),
    },
    roadsFc: {
      type: "FeatureCollection",
      features: params.facilities
        .filter((f) => f.featureType === "road")
        .map((r) => ({
          type: "Feature",
          id: r.id,
          geometry: r.geometry,
          properties: {
            id: r.id,
            title: r.name,
            district: r.district,
            isPassable: r.isPassable,
            passabilityVerified: r.passabilityVerified,
          },
        })),
    },
    hospitalsFc: {
      type: "FeatureCollection",
      features: params.facilities
        .filter((f) => f.featureType === "hospital")
        .map((h) => ({
          type: "Feature",
          id: h.id,
          geometry: h.geometry,
          properties: {
            id: h.id,
            title: h.name,
            district: h.district,
            locality: h.locality,
            source: h.source,
          },
        })),
    },
    sheltersFc: {
      type: "FeatureCollection",
      features: params.facilities
        .filter((f) => f.featureType === "shelter")
        .map((s) => ({
          type: "Feature",
          id: s.id,
          geometry: s.geometry,
          properties: {
            id: s.id,
            title: s.name,
            district: s.district,
            locality: s.locality,
            capacity: s.properties?.capacity,
          },
        })),
    },
  };
}
