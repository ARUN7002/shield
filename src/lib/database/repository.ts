import { createHash } from "node:crypto";
import { getSupabaseServerClient } from "@/lib/database/supabase";
import {
  SEED_ALERTS,
  SEED_DAMAGE_ASSESSMENTS,
  SEED_DETECTIONS,
  SEED_DISASTER_EVENTS,
  SEED_DRONE_ASSETS,
  SEED_FLOOD_POLYGONS,
  SEED_GEO_FACILITIES,
  SEED_INCIDENTS,
  SEED_OBSERVATIONS,
  SEED_RECOMMENDATIONS,
  SEED_SATELLITE_PRODUCTS,
  SEED_WEATHER_OBSERVATIONS,
} from "@/lib/database/seed-data";
import { validatePointInTamilNadu } from "@/lib/geospatial/tamil-nadu-aoi";
import type {
  AlertRecord,
  AlertReviewStatus,
  DamageAssessmentRecord,
  DataSourceHealth,
  DetectionRecord,
  DisasterEvent,
  DroneAssetRecord,
  FloodPolygonFeature,
  GeoFacility,
  IncidentRecord,
  ModelExecutionRecord,
  ObservationRecord,
  RecommendationReviewStatus,
  ResponseRecommendation,
  SatelliteProduct,
  WeatherObservation,
} from "@/types";

interface InMemoryStore {
  events: DisasterEvent[];
  observations: ObservationRecord[];
  satelliteProducts: SatelliteProduct[];
  droneAssets: DroneAssetRecord[];
  detections: DetectionRecord[];
  damageAssessments: DamageAssessmentRecord[];
  floodPolygons: FloodPolygonFeature[];
  facilities: GeoFacility[];
  weather: WeatherObservation[];
  incidents: IncidentRecord[];
  alerts: AlertRecord[];
  recommendations: ResponseRecommendation[];
  sourceStatuses: DataSourceHealth[];
  modelExecutions: ModelExecutionRecord[];
}

const globalStoreKey = "__TN_DIN_MEMORY_STORE__";

function cloneInitialStore(): InMemoryStore {
  return {
    events: structuredClone(SEED_DISASTER_EVENTS),
    observations: structuredClone(SEED_OBSERVATIONS),
    satelliteProducts: structuredClone(SEED_SATELLITE_PRODUCTS),
    droneAssets: structuredClone(SEED_DRONE_ASSETS),
    detections: structuredClone(SEED_DETECTIONS),
    damageAssessments: structuredClone(SEED_DAMAGE_ASSESSMENTS),
    floodPolygons: structuredClone(SEED_FLOOD_POLYGONS),
    facilities: structuredClone(SEED_GEO_FACILITIES),
    weather: structuredClone(SEED_WEATHER_OBSERVATIONS),
    incidents: structuredClone(SEED_INCIDENTS),
    alerts: structuredClone(SEED_ALERTS),
    recommendations: structuredClone(SEED_RECOMMENDATIONS),
    sourceStatuses: [],
    modelExecutions: [],
  };
}

function getStore(): InMemoryStore {
  const g = globalThis as unknown as Record<string, InMemoryStore | undefined>;
  if (!g[globalStoreKey]) {
    g[globalStoreKey] = cloneInitialStore();
  }
  return g[globalStoreKey]!;
}

export function resetInMemoryStoreForTests(): void {
  const g = globalThis as unknown as Record<string, InMemoryStore | undefined>;
  g[globalStoreKey] = cloneInitialStore();
}

export function computeAlertDedupHash(params: {
  eventId: string;
  detectionType: string;
  lng: number;
  lat: number;
}): string {
  // Spatial bucket to ~11m (4 decimal places) for deduplication
  const key = `${params.eventId}|${params.detectionType.toLowerCase()}|${params.lng.toFixed(4)}|${params.lat.toFixed(4)}`;
  return createHash("sha256").update(key).digest("hex").slice(0, 24);
}

export const repository = {
  isDatabaseLive(): boolean {
    return getSupabaseServerClient() !== null;
  },

  async listEvents(district?: string): Promise<DisasterEvent[]> {
    const sb = getSupabaseServerClient();
    if (sb) {
      let query = sb.from("disaster_events").select("*").order("started_at", { ascending: false });
      if (district && district !== "All") {
        query = query.eq("district", district);
      }
      const { data, error } = await query;
      if (!error && data && data.length > 0) {
        return data.map((row) => ({
          id: row.id,
          eventCode: row.event_code,
          title: row.title,
          disasterType: row.disaster_type,
          mode: row.mode,
          district: row.district,
          aoiName: row.aoi_name,
          status: row.status,
          severity: row.severity,
          startedAt: row.started_at,
          endedAt: row.ended_at,
          bbox: row.bbox,
          summary: row.summary,
          metadata: row.metadata ?? {},
        }));
      }
    }

    const store = getStore();
    if (district && district !== "All") {
      return store.events.filter(
        (e) => e.district.toLowerCase() === district.toLowerCase()
      );
    }
    return store.events;
  },

  async getEventById(id: string): Promise<DisasterEvent | null> {
    const events = await this.listEvents();
    return events.find((e) => e.id === id || e.eventCode === id) ?? null;
  },

  async createEvent(
    input: Omit<DisasterEvent, "id"> & { id?: string }
  ): Promise<DisasterEvent> {
    const id = input.id ?? crypto.randomUUID();
    const record: DisasterEvent = { ...input, id };
    const sb = getSupabaseServerClient();
    if (sb) {
      await sb.from("disaster_events").upsert({
        id: record.id,
        event_code: record.eventCode,
        title: record.title,
        disaster_type: record.disasterType,
        mode: record.mode,
        district: record.district,
        aoi_name: record.aoiName,
        status: record.status,
        severity: record.severity,
        started_at: record.startedAt,
        ended_at: record.endedAt ?? null,
        bbox: record.bbox,
        summary: record.summary,
        metadata: record.metadata,
      });
    }
    const store = getStore();
    store.events = [record, ...store.events.filter((e) => e.id !== record.id)];
    return record;
  },

  async listObservations(eventId?: string): Promise<ObservationRecord[]> {
    const store = getStore();
    return eventId
      ? store.observations.filter((o) => o.eventId === eventId)
      : store.observations;
  },

  async addObservation(obs: ObservationRecord): Promise<ObservationRecord> {
    const store = getStore();
    store.observations.unshift(obs);
    const sb = getSupabaseServerClient();
    if (sb) {
      await sb.from("observations").upsert({
        id: obs.id,
        event_id: obs.eventId,
        source: obs.source,
        data_type: obs.dataType,
        observation_timestamp: obs.observationTimestamp,
        acquisition_timestamp: obs.acquisitionTimestamp ?? null,
        ingestion_timestamp: obs.ingestionTimestamp,
        geographic_extent: obs.geographicExtent ?? null,
        model_info: obs.modelInfo ?? null,
        confidence: obs.confidence ?? null,
        processing_status: obs.processingStatus,
        evidence_ref: obs.evidenceRef,
        provenance_mode: obs.provenanceMode,
        raw_metadata: obs.rawMetadata ?? {},
      });
    }
    return obs;
  },

  async listSatelliteProducts(): Promise<SatelliteProduct[]> {
    return getStore().satelliteProducts;
  },

  async addSatelliteProducts(products: SatelliteProduct[]): Promise<void> {
    const store = getStore();
    const existingIds = new Set(store.satelliteProducts.map((p) => p.productId));
    for (const p of products) {
      if (!existingIds.has(p.productId)) {
        store.satelliteProducts.unshift(p);
      }
    }
  },

  async listFloodPolygons(eventId?: string, district?: string): Promise<FloodPolygonFeature[]> {
    const store = getStore();
    return store.floodPolygons.filter((fp) => {
      if (eventId && fp.eventId !== eventId) return false;
      if (district && district !== "All" && fp.district.toLowerCase() !== district.toLowerCase()) {
        return false;
      }
      return true;
    });
  },

  async addFloodPolygon(fp: FloodPolygonFeature): Promise<FloodPolygonFeature> {
    const store = getStore();
    store.floodPolygons.unshift(fp);
    return fp;
  },

  async listFacilities(district?: string): Promise<GeoFacility[]> {
    const store = getStore();
    if (!district || district === "All") return store.facilities;
    return store.facilities.filter(
      (f) => f.district.toLowerCase() === district.toLowerCase()
    );
  },

  async listDroneAssets(eventId?: string): Promise<DroneAssetRecord[]> {
    const store = getStore();
    return eventId
      ? store.droneAssets.filter((d) => d.eventId === eventId)
      : store.droneAssets;
  },

  async addDroneAsset(asset: DroneAssetRecord): Promise<DroneAssetRecord> {
    const store = getStore();
    store.droneAssets.unshift(asset);
    const sb = getSupabaseServerClient();
    if (sb) {
      await sb.from("drone_assets").upsert({
        id: asset.id,
        event_id: asset.eventId,
        source: asset.source,
        media_type: asset.mediaType,
        mime_type: asset.mimeType,
        storage_path: asset.storagePath,
        public_or_signed_url: asset.previewUrl ?? null,
        file_size_bytes: asset.fileSizeBytes,
        width_px: asset.widthPx ?? null,
        height_px: asset.heightPx ?? null,
        duration_seconds: asset.durationSeconds ?? null,
        capture_timestamp: asset.captureTimestamp,
        ingestion_timestamp: asset.ingestionTimestamp,
        telemetry: asset.telemetry ?? null,
        camera_intrinsics: asset.cameraIntrinsics ?? null,
        georeferencing_available: asset.georeferencingAvailable,
        license: asset.license ?? null,
        processing_status: asset.processingStatus,
      });
    }
    return asset;
  },

  async listDetections(eventId?: string): Promise<DetectionRecord[]> {
    const store = getStore();
    return eventId
      ? store.detections.filter((d) => d.eventId === eventId)
      : store.detections;
  },

  async addDetections(records: DetectionRecord[]): Promise<DetectionRecord[]> {
    const store = getStore();
    for (const r of records) {
      if (r.coordinates) {
        const check = validatePointInTamilNadu(r.coordinates[0], r.coordinates[1]);
        r.withinTamilNadu = check.withinTamilNadu;
        r.district = check.district;
      }
      store.detections.unshift(r);
    }
    return records;
  },

  async listDamageAssessments(eventId?: string): Promise<DamageAssessmentRecord[]> {
    const store = getStore();
    return eventId
      ? store.damageAssessments.filter((d) => d.eventId === eventId)
      : store.damageAssessments;
  },

  async addDamageAssessments(records: DamageAssessmentRecord[]): Promise<void> {
    const store = getStore();
    store.damageAssessments.unshift(...records);
  },

  async listWeather(district?: string): Promise<WeatherObservation[]> {
    const store = getStore();
    if (!district || district === "All") return store.weather;
    return store.weather.filter(
      (w) => w.district.toLowerCase() === district.toLowerCase()
    );
  },

  async setWeather(observations: WeatherObservation[]): Promise<void> {
    const store = getStore();
    store.weather = observations;
  },

  async listAlerts(eventId?: string): Promise<AlertRecord[]> {
    const store = getStore();
    return eventId
      ? store.alerts.filter((a) => a.eventId === eventId)
      : store.alerts;
  },

  async upsertAlertWithDeduplication(
    candidate: Omit<AlertRecord, "id" | "dedupHash" | "occurrenceCount" | "reviewStatus"> & {
      reviewStatus?: AlertReviewStatus;
    }
  ): Promise<{ alert: AlertRecord; deduplicated: boolean }> {
    const aoi = validatePointInTamilNadu(
      candidate.coordinates[0],
      candidate.coordinates[1]
    );
    if (!aoi.withinTamilNadu) {
      throw new Error(
        `Rejected alert outside Tamil Nadu AOI: [${candidate.coordinates.join(", ")}]`
      );
    }

    const dedupHash = computeAlertDedupHash({
      eventId: candidate.eventId,
      detectionType: candidate.detectionType,
      lng: candidate.coordinates[0],
      lat: candidate.coordinates[1],
    });

    const store = getStore();
    const existing = store.alerts.find((a) => a.dedupHash === dedupHash);
    if (existing) {
      existing.occurrenceCount += 1;
      existing.observedAt = candidate.observedAt;
      existing.confidence = Math.max(existing.confidence, candidate.confidence);
      return { alert: existing, deduplicated: true };
    }

    const created: AlertRecord = {
      id: crypto.randomUUID(),
      dedupHash,
      occurrenceCount: 1,
      reviewStatus: candidate.reviewStatus ?? "New",
      ...candidate,
      district: aoi.district ?? candidate.district,
    };
    store.alerts.unshift(created);
    return { alert: created, deduplicated: false };
  },

  async updateAlertReview(
    alertId: string,
    reviewStatus: AlertReviewStatus,
    reviewerNotes?: string
  ): Promise<AlertRecord | null> {
    const store = getStore();
    const alert = store.alerts.find((a) => a.id === alertId);
    if (!alert) return null;
    alert.reviewStatus = reviewStatus;
    if (reviewerNotes !== undefined) alert.reviewerNotes = reviewerNotes;
    alert.reviewedAt = new Date().toISOString();

    const sb = getSupabaseServerClient();
    if (sb) {
      await sb
        .from("alerts")
        .update({
          review_status: reviewStatus,
          reviewer_notes: reviewerNotes ?? null,
          reviewed_at: alert.reviewedAt,
        })
        .eq("id", alertId);
    }
    return alert;
  },

  async listIncidents(eventId?: string): Promise<IncidentRecord[]> {
    const store = getStore();
    return eventId
      ? store.incidents.filter((i) => i.eventId === eventId)
      : store.incidents;
  },

  async setIncidentsForEvent(eventId: string, incidents: IncidentRecord[]): Promise<void> {
    const store = getStore();
    store.incidents = [
      ...incidents,
      ...store.incidents.filter((i) => i.eventId !== eventId),
    ];
  },

  async listRecommendations(eventId?: string): Promise<ResponseRecommendation[]> {
    const store = getStore();
    return eventId
      ? store.recommendations.filter((r) => r.eventId === eventId)
      : store.recommendations;
  },

  async saveRecommendationsForEvent(
    eventId: string,
    recs: ResponseRecommendation[]
  ): Promise<void> {
    const store = getStore();
    // Preserve human review state if an existing recommendation matches targetArea
    const existingByArea = new Map(
      store.recommendations
        .filter((r) => r.eventId === eventId)
        .map((r) => [r.targetArea, r])
    );

    const merged = recs.map((r) => {
      const prev = existingByArea.get(r.targetArea);
      if (prev && prev.reviewStatus !== "pending_review") {
        return {
          ...r,
          id: prev.id,
          reviewStatus: prev.reviewStatus,
          reviewedBy: prev.reviewedBy,
          reviewedAt: prev.reviewedAt,
          amendmentNotes: prev.amendmentNotes,
        };
      }
      return r;
    });

    store.recommendations = [
      ...merged,
      ...store.recommendations.filter((r) => r.eventId !== eventId),
    ];
  },

  async reviewRecommendation(
    id: string,
    reviewStatus: RecommendationReviewStatus,
    reviewedBy: string,
    amendmentNotes?: string
  ): Promise<ResponseRecommendation | null> {
    const store = getStore();
    const rec = store.recommendations.find((r) => r.id === id);
    if (!rec) return null;
    rec.reviewStatus = reviewStatus;
    rec.reviewedBy = reviewedBy;
    rec.reviewedAt = new Date().toISOString();
    if (amendmentNotes !== undefined) {
      rec.amendmentNotes = amendmentNotes;
    }
    return rec;
  },

  async recordModelExecution(rec: ModelExecutionRecord): Promise<void> {
    const store = getStore();
    store.modelExecutions.unshift(rec);
    if (store.modelExecutions.length > 100) {
      store.modelExecutions = store.modelExecutions.slice(0, 100);
    }
  },

  async listModelExecutions(): Promise<ModelExecutionRecord[]> {
    return getStore().modelExecutions;
  },
};
