import type { Feature } from "geojson";
import { buildEpsg4326FeatureCollection } from "@/lib/geospatial/tamil-nadu-aoi";
import type {
  AlertRecord,
  DamageAssessmentRecord,
  DataSourceHealth,
  DetectionRecord,
  DisasterEvent,
  FloodPolygonFeature,
  ResponseRecommendation,
} from "@/types";

const FORMULA_INJECTION_PREFIXES = ["=", "+", "-", "@", "\t", "\r"];

/**
 * Sanitizes a single CSV cell value to prevent spreadsheet-formula injection (CSV/DDE attacks)
 * and properly escapes quotes and commas per RFC 4180.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '""';
  }
  let str = String(value);
  // Neutralize formula prefixes (including leading whitespace before formula char)
  const trimmedStart = str.replace(/^\s+/, "");
  if (
    FORMULA_INJECTION_PREFIXES.some((prefix) => str.startsWith(prefix)) ||
    FORMULA_INJECTION_PREFIXES.some((prefix) => trimmedStart.startsWith(prefix))
  ) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function rowsToSafeCsv(
  headers: string[],
  rows: Array<Array<unknown>>
): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(",");
  const bodyLines = rows.map((row) =>
    row.map((cell) => sanitizeCsvCell(cell)).join(",")
  );
  return [headerLine, ...bodyLines].join("\r\n");
}

export function buildEventCsvExport(params: {
  event: DisasterEvent;
  floodPolygons: FloodPolygonFeature[];
  detections: DetectionRecord[];
  damageAssessments: DamageAssessmentRecord[];
  alerts: AlertRecord[];
}): string {
  const headers = [
    "record_type",
    "id",
    "event_code",
    "district",
    "label_or_class",
    "severity_or_damage",
    "confidence",
    "lng",
    "lat",
    "area_sq_km",
    "timestamp",
    "provenance_mode",
    "source_or_model",
    "review_status",
  ];

  const rows: Array<Array<unknown>> = [];

  for (const fp of params.floodPolygons) {
    rows.push([
      "flood_polygon",
      fp.id,
      params.event.eventCode,
      fp.district,
      fp.locality,
      fp.depthMeasured ? `${fp.estimatedDepthMeters ?? 0}m` : "depth_unmeasured",
      fp.confidence,
      "",
      "",
      fp.areaSqKm,
      fp.acquisitionTimestamp,
      fp.provenanceMode,
      fp.source,
      "validated",
    ]);
  }

  for (const det of params.detections) {
    rows.push([
      "uav_detection",
      det.id,
      params.event.eventCode,
      det.district ?? params.event.district,
      det.objectClass,
      det.georeferenced ? "georeferenced" : "pixel_only",
      det.confidence,
      det.coordinates?.[0] ?? "",
      det.coordinates?.[1] ?? "",
      "",
      det.detectedAt,
      det.provenanceMode,
      `${det.modelName} (${det.modelVersion})`,
      det.withinTamilNadu === false ? "rejected_outside_aoi" : "active",
    ]);
  }

  for (const dmg of params.damageAssessments) {
    rows.push([
      "damage_assessment",
      dmg.id,
      params.event.eventCode,
      dmg.district,
      dmg.buildingRef ?? dmg.locality ?? "structure",
      dmg.damageClass,
      dmg.confidence,
      "",
      "",
      Number((dmg.areaSqMeters / 1_000_000).toFixed(5)),
      dmg.assessedAt,
      dmg.provenanceMode,
      dmg.modelName,
      "assessed",
    ]);
  }

  for (const alert of params.alerts) {
    rows.push([
      "alert",
      alert.id,
      params.event.eventCode,
      alert.district,
      alert.detectionType,
      alert.severity,
      alert.confidence,
      alert.coordinates[0],
      alert.coordinates[1],
      "",
      alert.observedAt,
      params.event.mode,
      alert.source,
      alert.reviewStatus,
    ]);
  }

  return rowsToSafeCsv(headers, rows);
}

export function buildEventGeoJsonExport(params: {
  event: DisasterEvent;
  floodPolygons: FloodPolygonFeature[];
  detections: DetectionRecord[];
  damageAssessments: DamageAssessmentRecord[];
  alerts: AlertRecord[];
}) {
  const features: Feature[] = [];

  for (const fp of params.floodPolygons) {
    features.push({
      type: "Feature",
      id: fp.id,
      geometry: fp.geometry,
      properties: {
        featureCategory: "flood_extent",
        eventCode: params.event.eventCode,
        district: fp.district,
        locality: fp.locality,
        areaSqKm: fp.areaSqKm,
        estimatedDepthMeters: fp.estimatedDepthMeters ?? null,
        depthMeasured: fp.depthMeasured,
        confidence: fp.confidence,
        source: fp.source,
        acquisitionTimestamp: fp.acquisitionTimestamp,
        provenanceMode: fp.provenanceMode,
      },
    });
  }

  for (const det of params.detections) {
    if (!det.georeferenced || !det.coordinates) continue;
    features.push({
      type: "Feature",
      id: det.id,
      geometry: {
        type: "Point",
        coordinates: det.coordinates,
      },
      properties: {
        featureCategory: "uav_detection",
        objectClass: det.objectClass,
        confidence: det.confidence,
        georeferencingMethod: det.georeferencingMethod,
        uncertaintyMeters: det.uncertaintyMeters ?? null,
        withinTamilNadu: det.withinTamilNadu ?? true,
        district: det.district ?? null,
        modelName: det.modelName,
        detectedAt: det.detectedAt,
        provenanceMode: det.provenanceMode,
      },
    });
  }

  for (const dmg of params.damageAssessments) {
    features.push({
      type: "Feature",
      id: dmg.id,
      geometry: dmg.footprint,
      properties: {
        featureCategory: "damage_assessment",
        buildingRef: dmg.buildingRef ?? null,
        damageClass: dmg.damageClass,
        confidence: dmg.confidence,
        uncertaintyReason: dmg.uncertaintyReason ?? null,
        district: dmg.district,
        areaSqMeters: dmg.areaSqMeters,
        assessedAt: dmg.assessedAt,
        provenanceMode: dmg.provenanceMode,
      },
    });
  }

  for (const alert of params.alerts) {
    features.push({
      type: "Feature",
      id: alert.id,
      geometry: {
        type: "Point",
        coordinates: alert.coordinates,
      },
      properties: {
        featureCategory: "alert",
        severity: alert.severity,
        detectionType: alert.detectionType,
        district: alert.district,
        confidence: alert.confidence,
        reviewStatus: alert.reviewStatus,
        occurrenceCount: alert.occurrenceCount,
        observedAt: alert.observedAt,
      },
    });
  }

  return buildEpsg4326FeatureCollection(features);
}

export function buildMarkdownAssessmentReport(params: {
  event: DisasterEvent;
  floodPolygons: FloodPolygonFeature[];
  detections: DetectionRecord[];
  damageAssessments: DamageAssessmentRecord[];
  recommendations: ResponseRecommendation[];
  sources: DataSourceHealth[];
}): string {
  const totalFloodSqKm = params.floodPolygons.reduce(
    (sum, f) => sum + f.areaSqKm,
    0
  );
  const georefCount = params.detections.filter((d) => d.georeferenced).length;

  const lines: string[] = [
    `# TN-DIN Disaster Assessment Report: ${params.event.title}`,
    "",
    `- **Event Code**: ${params.event.eventCode}`,
    `- **Operational Mode / Provenance**: ${params.event.mode}`,
    `- **District / AOI**: ${params.event.district} — ${params.event.aoiName}`,
    `- **Disaster Type**: ${params.event.disasterType}`,
    `- **Severity**: ${params.event.severity.toUpperCase()}`,
    `- **Observation Window**: ${params.event.startedAt} to ${params.event.endedAt ?? "Ongoing"}`,
    `- **Report Generated**: ${new Date().toISOString()}`,
    "",
    "## 1. Affected-Area Assessment",
    `- Validated flood polygons: **${params.floodPolygons.length}**`,
    `- Total mapped inundation area: **${totalFloodSqKm.toFixed(2)} sq km**`,
    ...params.floodPolygons.map(
      (fp) =>
        `  - **${fp.locality} (${fp.district})**: ${fp.areaSqKm.toFixed(2)} sq km | Depth: ${fp.depthMeasured ? `${fp.estimatedDepthMeters} m` : "Not directly measured"} | Confidence: ${(fp.confidence * 100).toFixed(0)}% | Source: ${fp.source} (${fp.provenanceMode})`
    ),
    "",
    "## 2. UAV Detection Summary",
    `- Total detections: **${params.detections.length}** (${georefCount} georeferenced to EPSG:4326)`,
    `- *Note*: Object detections identify visual presence only and do not establish medical injury or entrapment without field confirmation.`,
    "",
    "## 3. Structural Damage Assessment",
    `- Assessed structures: **${params.damageAssessments.length}**`,
    ...params.damageAssessments.map(
      (d) =>
        `  - **${d.buildingRef ?? d.id}** (${d.district}): \`${d.damageClass}\` | Confidence: ${(d.confidence * 100).toFixed(0)}% | ${d.uncertaintyReason ?? "Standard pre/post comparison"}`
    ),
    "",
    "## 4. Emergency Response Recommendations (Human Review Required)",
    "> **Governance Notice**: No automated emergency dispatch is performed. Authorised human operators must accept, reject, or amend every recommendation.",
    ...params.recommendations.map(
      (r) =>
        `### ${r.targetArea} (${r.district}) — Priority Score: ${r.priorityScore.toFixed(1)}/100 [${r.reviewStatus}]\n- Explanation: ${r.explanation}\n- Route Warning: ${r.routeUncertaintyWarning}\n- Nearest Facilities: ${r.recommendedFacilities.map((f) => `${f.name} (${f.distanceKm} km)`).join(", ")}`
    ),
    "",
    "## 5. Data Source Provenance & Status",
    ...params.sources.map(
      (s) =>
        `- **${s.providerName}** (${s.category}): \`${s.status}\` — ${s.message}`
    ),
  ];

  return lines.join("\n");
}
