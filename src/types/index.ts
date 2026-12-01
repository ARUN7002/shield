import type { Feature, FeatureCollection, Geometry, MultiPolygon, Point, Polygon } from "geojson";

export type ProvenanceMode = "LIVE" | "RECENT" | "HISTORICAL" | "DEMO" | "UNAVAILABLE";

export type SourceStatusState =
  | ProvenanceMode
  | "API_CREDENTIAL_REQUIRED"
  | "EXTERNAL_INFERENCE_REQUIRED";

export type DisasterType =
  | "flood"
  | "cyclone"
  | "heavy_rainfall"
  | "urban_inundation"
  | "infrastructure_damage"
  | "landslide";

export type SeverityLevel = "low" | "moderate" | "high" | "critical";

export type AlertReviewStatus =
  | "New"
  | "Under review"
  | "Verified"
  | "Rejected"
  | "Resolved";

export type RecommendationReviewStatus =
  | "pending_review"
  | "accepted"
  | "rejected"
  | "amended";

export type DetectionClass =
  | "person"
  | "vehicle"
  | "building"
  | "flooded_region"
  | "damaged_structure"
  | "affected_road";

export type DamageClass =
  | "no-damage"
  | "minor-damage"
  | "major-damage"
  | "destroyed"
  | "unclassified";

export interface TamilNaduDistrict {
  code: string;
  name: string;
  aliases: string[];
  headquarters: string;
  centroid: [number, number]; // [lng, lat]
  bbox: [number, number, number, number]; // [minLng, minLat, maxLng, maxLat]
  polygon: Polygon;
  coastal: boolean;
  floodProneness: "high" | "moderate" | "low";
}

export interface DisasterEvent {
  id: string;
  eventCode: string;
  title: string;
  disasterType: DisasterType;
  mode: "HISTORICAL" | "RECENT" | "LIVE" | "DEMO";
  district: string;
  aoiName: string;
  status: "active" | "monitoring" | "archived" | "resolved";
  severity: SeverityLevel;
  startedAt: string;
  endedAt?: string | null;
  bbox: [number, number, number, number];
  summary: string;
  metadata: Record<string, unknown>;
}

export interface ObservationRecord {
  id: string;
  eventId: string;
  source: string;
  dataType:
    | "satellite_sar"
    | "satellite_optical"
    | "weather"
    | "weather_satellite"
    | "uav_image"
    | "uav_video"
    | "telemetry"
    | "geospatial_feature"
    | "model_output";
  observationTimestamp: string;
  acquisitionTimestamp?: string | null;
  ingestionTimestamp: string;
  geographicExtent?: [number, number, number, number] | null;
  geometry?: Geometry | null;
  modelInfo?: {
    name: string;
    version: string;
    endpoint?: string;
  } | null;
  confidence?: number | null;
  processingStatus:
    | "ingested"
    | "queued"
    | "processing"
    | "completed"
    | "failed"
    | "rejected_outside_aoi";
  evidenceRef: string;
  provenanceMode: ProvenanceMode;
  rawMetadata?: Record<string, unknown>;
}

export interface SatelliteProduct {
  id: string;
  provider: "copernicus" | "bhuvan" | "vedas" | "mosdac";
  mission: string;
  productId: string;
  sensorMode?: string;
  polarisation?: string;
  cloudCoverPct?: number | null;
  acquisitionTimestamp: string;
  ingestionTimestamp: string;
  bbox: [number, number, number, number];
  footprint: Polygon | MultiPolygon;
  crs: string;
  assetUrl?: string;
  previewUrl?: string;
  provenanceMode: ProvenanceMode;
  metadata?: Record<string, unknown>;
}

export interface UavTelemetry {
  latitude: number;
  longitude: number;
  altitudeMeters: number; // AGL altitude above ground plane
  headingDeg: number; // yaw relative to true north (0 = N, 90 = E)
  cameraPitchDeg: number; // -90 = nadir straight down, 0 = horizon
  cameraRollDeg: number;
  flightTimestamp: string;
  batteryPct?: number;
  source: "exif" | "mavlink" | "manual" | "demo";
}

export interface CameraIntrinsics {
  focalLengthMm: number;
  sensorWidthMm: number;
  sensorHeightMm: number;
  imageWidthPx: number;
  imageHeightPx: number;
}

export interface GeoreferenceResult {
  georeferenced: boolean;
  coordinates?: [number, number]; // [lng, lat] EPSG:4326
  method: string;
  uncertaintyMeters?: number;
  withinTamilNadu?: boolean;
  district?: string | null;
  reasonIfUnavailable?: string;
}

export interface GroundTruthPair {
  id: string;
  predicted: [number, number]; // [lng, lat]
  groundTruth: [number, number]; // [lng, lat]
  label?: string;
}

export interface GeoreferencingEvaluationReport {
  sampleCount: number;
  meanPositionalErrorMeters: number;
  rmseMeters: number;
  maxErrorMeters: number;
  minErrorMeters: number;
  targetThresholdMeters: number;
  meetsTarget: boolean;
  evaluatedAgainstVerifiedGroundTruth: boolean;
  errors: Array<{
    id: string;
    label?: string;
    errorMeters: number;
  }>;
}

export interface DetectionRecord {
  id: string;
  eventId: string;
  droneAssetId?: string;
  objectClass: DetectionClass;
  confidence: number;
  bboxPx: [number, number, number, number]; // [x, y, width, height]
  frameIndex?: number;
  frameTimestampSec?: number;
  imageWidthPx: number;
  imageHeightPx: number;
  georeferenced: boolean;
  georeferencingMethod: string;
  uncertaintyMeters?: number;
  coordinates?: [number, number]; // [lng, lat]
  withinTamilNadu?: boolean;
  district?: string | null;
  modelName: string;
  modelVersion: string;
  provenanceMode: ProvenanceMode;
  detectedAt: string;
}

export interface DamageAssessmentRecord {
  id: string;
  eventId: string;
  buildingRef?: string;
  damageClass: DamageClass;
  confidence: number;
  uncertaintyReason?: string;
  preEvidenceRef?: string;
  postEvidenceRef: string;
  district: string;
  locality?: string;
  footprint: Polygon;
  areaSqMeters: number;
  modelName: string;
  provenanceMode: ProvenanceMode;
  assessedAt: string;
}

export interface FloodPolygonFeature {
  id: string;
  eventId: string;
  district: string;
  locality: string;
  areaSqKm: number;
  estimatedDepthMeters?: number | null;
  depthMeasured: boolean;
  confidence: number;
  source: string;
  acquisitionTimestamp: string;
  provenanceMode: ProvenanceMode;
  geometry: Polygon | MultiPolygon;
}

export interface GeoFacility {
  id: string;
  featureType: "hospital" | "shelter" | "road" | "building";
  name: string;
  district: string;
  locality?: string;
  source: string;
  attribution: string;
  geometry: Point | Polygon | GeoJSON.LineString;
  isPassable?: boolean | null;
  passabilityVerified?: boolean;
  properties: Record<string, unknown>;
}

export interface WeatherObservation {
  district: string;
  stationName: string;
  source: string;
  observationTime: string;
  forecastPeriod?: string;
  ingestionTime: string;
  temperatureC?: number | null;
  rainfallMm24h?: number | null;
  windSpeedKmh?: number | null;
  warningLevel: "none" | "yellow" | "orange" | "red";
  warningText: string;
  isStaleWarning: boolean;
  provenanceMode: ProvenanceMode;
}

export interface RiskScoreExplanation {
  totalScore: number; // 0-100
  severity: SeverityLevel;
  factors: Array<{
    factor: string;
    weight: number;
    rawValue: string | number;
    contribution: number;
    rationale: string;
  }>;
  caveats: string[];
}

export interface IncidentRecord {
  id: string;
  eventId: string;
  title: string;
  category:
    | "flood_inundation"
    | "stranded_detection"
    | "road_closure"
    | "structural_damage"
    | "weather_warning";
  district: string;
  locality: string;
  severity: SeverityLevel;
  priorityScore: number;
  scoreExplanation: RiskScoreExplanation;
  geometry: Geometry;
  status: "open" | "triaged" | "resolved" | "dismissed";
  firstObservedAt: string;
  lastObservedAt: string;
}

export interface AlertRecord {
  id: string;
  eventId: string;
  incidentId?: string;
  dedupHash: string;
  severity: SeverityLevel;
  detectionType: string;
  coordinates: [number, number]; // [lng, lat]
  district: string;
  observedAt: string;
  source: string;
  confidence: number;
  evidenceRef: string;
  reviewStatus: AlertReviewStatus;
  occurrenceCount: number;
  reviewerNotes?: string;
  reviewedAt?: string;
}

export interface ResponseRecommendation {
  id: string;
  eventId: string;
  incidentId: string;
  targetArea: string;
  district: string;
  priorityScore: number;
  priorityBreakdown: RiskScoreExplanation;
  recommendedFacilities: Array<{
    id: string;
    name: string;
    type: "hospital" | "shelter";
    distanceKm: number;
    coordinates: [number, number];
  }>;
  candidateRoutes: Array<{
    routeName: string;
    fromName: string;
    toName: string;
    distanceKm: number;
    roadStatus: "verified_passable" | "hazard_conflict" | "uncertain_unverified";
    conflicts: string[];
  }>;
  routeUncertaintyWarning: string;
  suggestedResources: Array<{
    resourceType: string;
    quantity: number;
    rationale: string;
  }>;
  explanation: string;
  evidenceRefs: string[];
  modelConfidence: number;
  sourceTimestamp: string;
  reviewStatus: RecommendationReviewStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  amendmentNotes?: string;
  autoDispatchProhibited: true;
}

export interface DataSourceHealth {
  id: string;
  providerName: string;
  category: "satellite" | "weather" | "drone" | "ai_model" | "database";
  status: SourceStatusState;
  endpoint?: string;
  lastCheckedAt: string;
  lastObservationAt?: string | null;
  latencyMs?: number | null;
  message: string;
  configured: boolean;
}

export interface DroneAssetRecord {
  id: string;
  eventId: string;
  source: "uav_upload" | "openaerialmap" | "mavlink_companion";
  mediaType: "image" | "video";
  mimeType: "image/jpeg" | "image/png" | "image/webp" | "video/mp4";
  fileName: string;
  storagePath: string;
  previewUrl?: string;
  fileSizeBytes: number;
  widthPx?: number;
  heightPx?: number;
  durationSeconds?: number;
  captureTimestamp: string;
  ingestionTimestamp: string;
  telemetry?: UavTelemetry | null;
  cameraIntrinsics?: CameraIntrinsics | null;
  georeferencingAvailable: boolean;
  license?: string;
  processingStatus: "uploaded" | "sampling" | "analyzed" | "failed";
}

export interface ModelExecutionRecord {
  id: string;
  eventId?: string;
  modelType:
    | "flood_segmentation"
    | "object_detection"
    | "damage_assessment"
    | "change_detection"
    | "agent_workflow";
  adapterName: string;
  executionStatus:
    | "success"
    | "fallback_demo"
    | "external_inference_required"
    | "validation_error"
    | "failed";
  executionTimeMs: number;
  confidenceAvg?: number | null;
  errorMessage?: string | null;
  executedAt: string;
}

export type TamilNaduFeatureCollection = FeatureCollection<Geometry>;
export type TamilNaduFeature = Feature<Geometry>;
