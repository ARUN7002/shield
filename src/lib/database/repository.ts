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

async function upsertSupabase(
  table: string,
  payload: Record<string, unknown> | Array<Record<string, unknown>>,
  onConflict?: string
): Promise<void> {
  const sb = getSupabaseServerClient();
  if (!sb) return;
  try {
    await sb
      .from(table)
      .upsert(payload, onConflict ? { onConflict } : undefined);
  } catch {
    // Graceful fallback if table/migration isn't initialized yet
  }
}

export const repository = {
  isDatabaseLive(): boolean {
    return getSupabaseServerClient() !== null;
  },

  async listEvents(district?: string): Promise<DisasterEvent[]> {
    const sb = getSupabaseServerClient();
    if (sb) {
      let query = sb
        .from("disaster_events")
        .select("*")
        .order("started_at", { ascending: false });
      if (district && district !== "All") {
        query = query.eq("district", district);
      }
      const { data, error } = await query;
      if (!error && data && data.length > 0) {
        return data.map((row) => ({
          id: String(row.id),
          eventCode: String(row.event_code),
          title: String(row.title),
          disasterType: row.disaster_type as DisasterEvent["disasterType"],
          mode: row.mode as DisasterEvent["mode"],
          district: String(row.district),
          aoiName: String(row.aoi_name),
          status: row.status as DisasterEvent["status"],
          severity: row.severity as DisasterEvent["severity"],
          startedAt: String(row.started_at),
          endedAt: row.ended_at ? String(row.ended_at) : null,
          bbox: row.bbox as [number, number, number, number],
          summary: String(row.summary ?? ""),
          metadata: (row.metadata as Record<string, unknown>) ?? {},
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
    await upsertSupabase("disaster_events", {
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
    const store = getStore();
    store.events = [record, ...store.events.filter((e) => e.id !== record.id)];
    return record;
  },

  async listObservations(eventId?: string): Promise<ObservationRecord[]> {
    const sb = getSupabaseServerClient();
    if (sb) {
      let query = sb
        .from("observations")
        .select("*")
        .order("observation_timestamp", { ascending: false });
      if (eventId) query = query.eq("event_id", eventId);
      const { data, error } = await query;
      if (!error && data && data.length > 0) {
        return data.map((row) => ({
          id: String(row.id),
          eventId: String(row.event_id),
          source: String(row.source),
          dataType: row.data_type as ObservationRecord["dataType"],
          observationTimestamp: String(row.observation_timestamp),
          acquisitionTimestamp: row.acquisition_timestamp
            ? String(row.acquisition_timestamp)
            : null,
          ingestionTimestamp: String(row.ingestion_timestamp),
          geographicExtent:
            (row.geographic_extent as [number, number, number, number] | null) ??
            null,
          modelInfo: (row.model_info as ObservationRecord["modelInfo"]) ?? null,
          confidence:
            typeof row.confidence === "number" ? row.confidence : null,
          processingStatus:
            row.processing_status as ObservationRecord["processingStatus"],
          evidenceRef: String(row.evidence_ref),
          provenanceMode: row.provenance_mode as ObservationRecord["provenanceMode"],
          rawMetadata: (row.raw_metadata as Record<string, unknown>) ?? {},
        }));
      }
    }
    const store = getStore();
    return eventId
      ? store.observations.filter((o) => o.eventId === eventId)
      : store.observations;
  },

  async addObservation(obs: ObservationRecord): Promise<ObservationRecord> {
    const store = getStore();
    store.observations.unshift(obs);
    await upsertSupabase("observations", {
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
    return obs;
  },

  async listSatelliteProducts(): Promise<SatelliteProduct[]> {
    return getStore().satelliteProducts;
  },

  async addSatelliteProducts(products: SatelliteProduct[]): Promise<void> {
    const store = getStore();
    const existingIds = new Set(store.satelliteProducts.map((p) => p.productId));
    const toPersist: Array<Record<string, unknown>> = [];
    for (const p of products) {
      if (!existingIds.has(p.productId)) {
        store.satelliteProducts.unshift(p);
      }
      toPersist.push({
        id: p.id,
        provider: p.provider,
        mission: p.mission,
        product_id: p.productId,
        sensor_mode: p.sensorMode ?? null,
        polarisation: p.polarisation ?? null,
        cloud_cover_pct: p.cloudCoverPct ?? null,
        acquisition_timestamp: p.acquisitionTimestamp,
        ingestion_timestamp: p.ingestionTimestamp,
        crs: p.crs,
        asset_url: p.assetUrl ?? null,
        preview_url: p.previewUrl ?? null,
        provenance_mode: p.provenanceMode,
        metadata: p.metadata ?? {},
      });
    }
    if (toPersist.length > 0) {
      await upsertSupabase("satellite_assets", toPersist, "provider,product_id");
    }
  },

  async listFloodPolygons(
    eventId?: string,
    district?: string
  ): Promise<FloodPolygonFeature[]> {
    const store = getStore();
    return store.floodPolygons.filter((fp) => {
      if (eventId && fp.eventId !== eventId) return false;
      if (
        district &&
        district !== "All" &&
        fp.district.toLowerCase() !== district.toLowerCase()
      ) {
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
    const sb = getSupabaseServerClient();
    if (sb) {
      let query = sb
        .from("drone_assets")
        .select("*")
        .order("capture_timestamp", { ascending: false });
      if (eventId) query = query.eq("event_id", eventId);
      const { data, error } = await query;
      if (!error && data && data.length > 0) {
        return data.map((row) => ({
          id: String(row.id),
          eventId: String(row.event_id),
          source: row.source as DroneAssetRecord["source"],
          mediaType: row.media_type as DroneAssetRecord["mediaType"],
          mimeType: row.mime_type as DroneAssetRecord["mimeType"],
          fileName: String(row.storage_path).split("/").pop() ?? "uav_asset",
          storagePath: String(row.storage_path),
          previewUrl: row.public_or_signed_url
            ? String(row.public_or_signed_url)
            : undefined,
          fileSizeBytes: Number(row.file_size_bytes),
          widthPx: typeof row.width_px === "number" ? row.width_px : undefined,
          heightPx: typeof row.height_px === "number" ? row.height_px : undefined,
          durationSeconds:
            typeof row.duration_seconds === "number"
              ? row.duration_seconds
              : undefined,
          captureTimestamp: String(row.capture_timestamp),
          ingestionTimestamp: String(row.ingestion_timestamp),
          telemetry: (row.telemetry as DroneAssetRecord["telemetry"]) ?? null,
          cameraIntrinsics:
            (row.camera_intrinsics as DroneAssetRecord["cameraIntrinsics"]) ?? null,
          georeferencingAvailable: Boolean(row.georeferencing_available),
          license: row.license ? String(row.license) : undefined,
          processingStatus:
            row.processing_status as DroneAssetRecord["processingStatus"],
        }));
      }
    }
    const store = getStore();
    return eventId
      ? store.droneAssets.filter((d) => d.eventId === eventId)
      : store.droneAssets;
  },

  async addDroneAsset(asset: DroneAssetRecord): Promise<DroneAssetRecord> {
    const store = getStore();
    store.droneAssets.unshift(asset);
    await upsertSupabase("drone_assets", {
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
    return asset;
  },

  async listDetections(eventId?: string): Promise<DetectionRecord[]> {
    const sb = getSupabaseServerClient();
    if (sb) {
      let query = sb
        .from("detections")
        .select("*")
        .order("detected_at", { ascending: false });
      if (eventId) query = query.eq("event_id", eventId);
      const { data, error } = await query;
      if (!error && data && data.length > 0) {
        return data.map((row) => ({
          id: String(row.id),
          eventId: String(row.event_id),
          droneAssetId: row.drone_asset_id
            ? String(row.drone_asset_id)
            : undefined,
          objectClass: row.object_class as DetectionRecord["objectClass"],
          confidence: Number(row.confidence),
          bboxPx: row.bbox_px as [number, number, number, number],
          frameIndex:
            typeof row.frame_index === "number" ? row.frame_index : undefined,
          frameTimestampSec:
            typeof row.frame_timestamp_sec === "number"
              ? row.frame_timestamp_sec
              : undefined,
          imageWidthPx: Number(row.image_width_px),
          imageHeightPx: Number(row.image_height_px),
          georeferenced: Boolean(row.georeferenced),
          georeferencingMethod: String(row.georeferencing_method ?? ""),
          uncertaintyMeters:
            typeof row.uncertainty_meters === "number"
              ? row.uncertainty_meters
              : undefined,
          coordinates:
            typeof row.coordinate_lng === "number" &&
            typeof row.coordinate_lat === "number"
              ? [row.coordinate_lng, row.coordinate_lat]
              : undefined,
          withinTamilNadu:
            typeof row.within_tamil_nadu === "boolean"
              ? row.within_tamil_nadu
              : undefined,
          district: row.district ? String(row.district) : undefined,
          modelName: String(row.model_name),
          modelVersion: String(row.model_version),
          provenanceMode: row.provenance_mode as DetectionRecord["provenanceMode"],
          detectedAt: String(row.detected_at),
        }));
      }
    }
    const store = getStore();
    return eventId
      ? store.detections.filter((d) => d.eventId === eventId)
      : store.detections;
  },

  async addDetections(records: DetectionRecord[]): Promise<DetectionRecord[]> {
    const store = getStore();
    const toPersist: Array<Record<string, unknown>> = [];
    for (const r of records) {
      if (r.coordinates) {
        const check = validatePointInTamilNadu(r.coordinates[0], r.coordinates[1]);
        r.withinTamilNadu = check.withinTamilNadu;
        r.district = check.district;
      }
      store.detections.unshift(r);
      toPersist.push({
        id: r.id,
        event_id: r.eventId,
        drone_asset_id: r.droneAssetId ?? null,
        object_class: r.objectClass,
        confidence: r.confidence,
        bbox_px: r.bboxPx,
        frame_index: r.frameIndex ?? null,
        frame_timestamp_sec: r.frameTimestampSec ?? null,
        image_width_px: r.imageWidthPx,
        image_height_px: r.imageHeightPx,
        georeferenced: r.georeferenced,
        georeferencing_method: r.georeferencingMethod,
        uncertainty_meters: r.uncertaintyMeters ?? null,
        coordinate_lng: r.coordinates?.[0] ?? null,
        coordinate_lat: r.coordinates?.[1] ?? null,
        within_tamil_nadu: r.withinTamilNadu ?? null,
        district: r.district ?? null,
        model_name: r.modelName,
        model_version: r.modelVersion,
        provenance_mode: r.provenanceMode,
        detected_at: r.detectedAt,
      });
    }
    if (toPersist.length > 0) {
      await upsertSupabase("detections", toPersist);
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
    const sb = getSupabaseServerClient();
    if (sb) {
      let query = sb
        .from("alerts")
        .select("*")
        .order("observed_at", { ascending: false });
      if (eventId) query = query.eq("event_id", eventId);
      const { data, error } = await query;
      if (!error && data && data.length > 0) {
        return data.map((row) => ({
          id: String(row.id),
          eventId: String(row.event_id),
          incidentId: row.incident_id ? String(row.incident_id) : undefined,
          dedupHash: String(row.dedup_hash),
          severity: row.severity as AlertRecord["severity"],
          detectionType: String(row.detection_type),
          coordinates: [
            Number(row.coordinate_lng),
            Number(row.coordinate_lat),
          ],
          district: String(row.district),
          observedAt: String(row.observed_at),
          source: String(row.source),
          confidence: Number(row.confidence),
          evidenceRef: String(row.evidence_ref),
          reviewStatus: row.review_status as AlertReviewStatus,
          occurrenceCount: Number(row.occurrence_count),
          reviewerNotes: row.reviewer_notes
            ? String(row.reviewer_notes)
            : undefined,
          reviewedAt: row.reviewed_at ? String(row.reviewed_at) : undefined,
        }));
      }
    }
    const store = getStore();
    return eventId
      ? store.alerts.filter((a) => a.eventId === eventId)
      : store.alerts;
  },

  async upsertAlertWithDeduplication(
    candidate: Omit<
      AlertRecord,
      "id" | "dedupHash" | "occurrenceCount" | "reviewStatus"
    > & {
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
      await upsertSupabase(
        "alerts",
        {
          id: existing.id,
          event_id: existing.eventId,
          dedup_hash: existing.dedupHash,
          severity: existing.severity,
          detection_type: existing.detectionType,
          coordinate_lng: existing.coordinates[0],
          coordinate_lat: existing.coordinates[1],
          district: existing.district,
          observed_at: existing.observedAt,
          source: existing.source,
          confidence: existing.confidence,
          evidence_ref: existing.evidenceRef,
          review_status: existing.reviewStatus,
          occurrence_count: existing.occurrenceCount,
        },
        "dedup_hash"
      );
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
    await upsertSupabase(
      "alerts",
      {
        id: created.id,
        event_id: created.eventId,
        dedup_hash: created.dedupHash,
        severity: created.severity,
        detection_type: created.detectionType,
        coordinate_lng: created.coordinates[0],
        coordinate_lat: created.coordinates[1],
        district: created.district,
        observed_at: created.observedAt,
        source: created.source,
        confidence: created.confidence,
        evidence_ref: created.evidenceRef,
        review_status: created.reviewStatus,
        occurrence_count: created.occurrenceCount,
      },
      "dedup_hash"
    );
    return { alert: created, deduplicated: false };
  },

  async updateAlertReview(
    alertId: string,
    reviewStatus: AlertReviewStatus,
    reviewerNotes?: string
  ): Promise<AlertRecord | null> {
    const store = getStore();
    const alert = store.alerts.find((a) => a.id === alertId);
    const reviewedAt = new Date().toISOString();
    if (alert) {
      alert.reviewStatus = reviewStatus;
      if (reviewerNotes !== undefined) alert.reviewerNotes = reviewerNotes;
      alert.reviewedAt = reviewedAt;
    }

    const sb = getSupabaseServerClient();
    if (sb) {
      const { data } = await sb
        .from("alerts")
        .update({
          review_status: reviewStatus,
          reviewer_notes: reviewerNotes ?? null,
          reviewed_at: reviewedAt,
        })
        .eq("id", alertId)
        .select("*")
        .maybeSingle();

      if (!alert && data) {
        return {
          id: String(data.id),
          eventId: String(data.event_id),
          dedupHash: String(data.dedup_hash),
          severity: data.severity as AlertRecord["severity"],
          detectionType: String(data.detection_type),
          coordinates: [Number(data.coordinate_lng), Number(data.coordinate_lat)],
          district: String(data.district),
          observedAt: String(data.observed_at),
          source: String(data.source),
          confidence: Number(data.confidence),
          evidenceRef: String(data.evidence_ref),
          reviewStatus: data.review_status as AlertReviewStatus,
          occurrenceCount: Number(data.occurrence_count),
          reviewerNotes: data.reviewer_notes
            ? String(data.reviewer_notes)
            : undefined,
          reviewedAt: data.reviewed_at ? String(data.reviewed_at) : undefined,
        };
      }
    }
    return alert ?? null;
  },

  async listIncidents(eventId?: string): Promise<IncidentRecord[]> {
    const store = getStore();
    return eventId
      ? store.incidents.filter((i) => i.eventId === eventId)
      : store.incidents;
  },

  async setIncidentsForEvent(
    eventId: string,
    incidents: IncidentRecord[]
  ): Promise<void> {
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

    const sb = getSupabaseServerClient();
    if (sb) {
      await sb
        .from("response_recommendations")
        .update({
          review_status: reviewStatus,
          reviewed_by: reviewedBy,
          reviewed_at: rec.reviewedAt,
          amendment_notes: amendmentNotes ?? null,
        })
        .eq("id", id);
    }
    return rec;
  },

  async recordModelExecution(rec: ModelExecutionRecord): Promise<void> {
    const store = getStore();
    store.modelExecutions.unshift(rec);
    if (store.modelExecutions.length > 100) {
      store.modelExecutions = store.modelExecutions.slice(0, 100);
    }
    await upsertSupabase("model_execution_records", {
      id: rec.id,
      event_id: rec.eventId ?? null,
      model_type: rec.modelType,
      adapter_name: rec.adapterName,
      execution_status: rec.executionStatus,
      execution_time_ms: rec.executionTimeMs,
      confidence_avg: rec.confidenceAvg ?? null,
      error_message: rec.errorMessage ?? null,
      executed_at: rec.executedAt,
    });
  },

  async listModelExecutions(): Promise<ModelExecutionRecord[]> {
    return getStore().modelExecutions;
  },
};
