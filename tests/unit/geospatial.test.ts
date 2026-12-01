import { describe, expect, it } from "vitest";
import { TAMIL_NADU_DISTRICTS, findTamilNaduDistrict } from "../../config/tamil-nadu";
import {
  analyzeRoadFloodIntersections,
  buildEpsg4326FeatureCollection,
  calculateAreaSqKm,
  calculateDistanceKm,
  findNearestFacilities,
  isPointInTamilNadu,
  resolveDistrictForPoint,
  validateGeometryInTamilNadu,
  validatePointInTamilNadu,
} from "@/lib/geospatial/tamil-nadu-aoi";
import { SEED_FLOOD_POLYGONS, SEED_GEO_FACILITIES } from "@/lib/database/seed-data";

describe("Tamil Nadu Geospatial & AOI Validation", () => {
  it("contains all 38 official Tamil Nadu districts", () => {
    expect(TAMIL_NADU_DISTRICTS).toHaveLength(38);
    expect(findTamilNaduDistrict("Chennai")?.code).toBe("TN-CH");
    expect(findTamilNaduDistrict("Trichy")?.name).toBe("Tiruchirappalli");
    expect(findTamilNaduDistrict("Chengalpattu")?.name).toBe("Chengalpattu");
  });

  it("accepts points inside Tamil Nadu and rejects outside/invalid coordinates", () => {
    expect(isPointInTamilNadu(80.2214, 12.9718)).toBe(true); // Velachery, Chennai
    expect(isPointInTamilNadu(76.96, 10.92)).toBe(true); // Coimbatore
    expect(isPointInTamilNadu(77.54, 8.18)).toBe(true); // Kanniyakumari

    expect(isPointInTamilNadu(77.5946, 12.9716)).toBe(false); // Bengaluru (Karnataka)
    expect(isPointInTamilNadu(72.8777, 19.076)).toBe(false); // Mumbai
    expect(isPointInTamilNadu(999, 13.0)).toBe(false); // Invalid longitude
    expect(isPointInTamilNadu(Number.NaN, 13.0)).toBe(false);

    const out = validatePointInTamilNadu(77.5946, 12.9716);
    expect(out.valid).toBe(false);
    expect(out.withinTamilNadu).toBe(false);
  });

  it("resolves Chennai district for Chennai coordinates", () => {
    expect(resolveDistrictForPoint(80.237, 13.035)).toBe("Chennai");
    expect(resolveDistrictForPoint(77.5946, 12.9716)).toBeNull();
  });

  it("validates GeoJSON geometries against Tamil Nadu AOI", () => {
    const inside = validateGeometryInTamilNadu(SEED_FLOOD_POLYGONS[0].geometry);
    expect(inside.withinTamilNadu).toBe(true);
    expect(inside.district).toBe("Chennai");

    const outside = validateGeometryInTamilNadu({
      type: "Point",
      coordinates: [78.4867, 17.385], // Hyderabad
    });
    expect(outside.withinTamilNadu).toBe(false);
  });

  it("calculates polygon area, nearest hospitals/shelters, and road-flood conflicts", () => {
    const area = calculateAreaSqKm(SEED_FLOOD_POLYGONS[0].geometry);
    expect(area).toBeGreaterThan(10);

    const dist = calculateDistanceKm([80.2214, 12.9718], [80.2764, 13.0815]);
    expect(dist).toBeGreaterThan(10);
    expect(dist).toBeLessThan(18);

    const nearestHosp = findNearestFacilities(
      [80.2214, 12.9718],
      SEED_GEO_FACILITIES,
      "hospital",
      2
    );
    expect(nearestHosp).toHaveLength(2);
    expect(nearestHosp[0].distanceKm).toBeLessThanOrEqual(nearestHosp[1].distanceKm);

    const roadChecks = analyzeRoadFloodIntersections(
      SEED_GEO_FACILITIES,
      SEED_FLOOD_POLYGONS
    );
    const velacheryRoad = roadChecks.find((r) => r.roadId === "road-velachery-main");
    expect(velacheryRoad?.roadStatus).toBe("hazard_conflict");

    const annaSalai = roadChecks.find((r) => r.roadId === "road-anna-salai");
    expect(annaSalai?.roadStatus).toBe("hazard_conflict");

    const gstRoad = roadChecks.find((r) => r.roadId === "road-gst-tambaram");
    expect(gstRoad?.roadStatus).toBe("uncertain_unverified");
  });

  it("emits EPSG:4326 GeoJSON FeatureCollection with attribution", () => {
    const fc = buildEpsg4326FeatureCollection([]);
    expect(fc.crs.properties.name).toBe("urn:ogc:def:crs:EPSG::4326");
    expect(fc.attribution).toContain("OpenStreetMap");
  });
});
