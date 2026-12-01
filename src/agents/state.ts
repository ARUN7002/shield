import { Annotation } from "@langchain/langgraph";
import type { ChangeComparisonSummary } from "@/analysis/flood/change-detection";
import type {
  DamageAssessmentRecord,
  DataSourceHealth,
  DetectionRecord,
  DisasterEvent,
  FloodPolygonFeature,
  GeoFacility,
  IncidentRecord,
  ResponseRecommendation,
  SatelliteProduct,
  WeatherObservation,
} from "@/types";

export interface SpatialHazardZoneSummary {
  zoneId: string;
  locality: string;
  district: string;
  center: [number, number];
  floodAreaSqKm: number;
  depthMeasured: boolean;
  estimatedDepthMeters: number | null;
  personDetections: number;
  vehicleDetections: number;
  maxDamageClass: DamageAssessmentRecord["damageClass"];
  nearestHospitals: Array<{
    id: string;
    name: string;
    distanceKm: number;
    coordinates: [number, number];
  }>;
  nearestShelters: Array<{
    id: string;
    name: string;
    distanceKm: number;
    coordinates: [number, number];
  }>;
  roadAssessments: Array<{
    roadName: string;
    roadStatus: "verified_passable" | "hazard_conflict" | "uncertain_unverified";
    reason: string;
  }>;
  observationTimestamp: string;
  avgConfidence: number;
  evidenceRefs: string[];
}

export const DisasterWorkflowState = Annotation.Root({
  eventId: Annotation<string>,
  districtFilter: Annotation<string>({
    reducer: (_, next) => next,
    default: () => "All",
  }),
  useDemoSample: Annotation<boolean>({
    reducer: (_, next) => next,
    default: () => true,
  }),
  event: Annotation<DisasterEvent | null>({
    reducer: (_, next) => next,
    default: () => null,
  }),
  sourceStatuses: Annotation<DataSourceHealth[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  satelliteProducts: Annotation<SatelliteProduct[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  weatherObservations: Annotation<WeatherObservation[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  floodPolygons: Annotation<FloodPolygonFeature[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  changeComparison: Annotation<ChangeComparisonSummary | null>({
    reducer: (_, next) => next,
    default: () => null,
  }),
  detections: Annotation<DetectionRecord[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  damageAssessments: Annotation<DamageAssessmentRecord[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  facilities: Annotation<GeoFacility[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  spatialZones: Annotation<SpatialHazardZoneSummary[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  incidents: Annotation<IncidentRecord[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  recommendations: Annotation<ResponseRecommendation[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  executiveBrief: Annotation<string>({
    reducer: (_, next) => next,
    default: () => "",
  }),
  traceLog: Annotation<string[]>({
    reducer: (prev, next) => [...prev, ...next],
    default: () => [],
  }),
});

export type WorkflowStateType = typeof DisasterWorkflowState.State;
