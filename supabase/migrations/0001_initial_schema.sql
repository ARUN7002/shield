-- Tamil Nadu Disaster Intelligence Network (TN-DIN)
-- Initial PostgreSQL + PostGIS Schema Migration
-- Enables PostGIS in the recommended `extensions` schema and creates all 12 core tables + RLS + Storage policies.

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- 1. Disaster Events
CREATE TABLE IF NOT EXISTS public.disaster_events (
  id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  event_code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  disaster_type TEXT NOT NULL CHECK (disaster_type IN ('flood', 'cyclone', 'heavy_rainfall', 'urban_inundation', 'infrastructure_damage', 'landslide')),
  mode TEXT NOT NULL CHECK (mode IN ('HISTORICAL', 'RECENT', 'LIVE', 'DEMO')),
  district TEXT NOT NULL,
  aoi_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'monitoring', 'archived', 'resolved')),
  severity TEXT NOT NULL DEFAULT 'high' CHECK (severity IN ('low', 'moderate', 'high', 'critical')),
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  bbox DOUBLE PRECISION[] NOT NULL CHECK (array_length(bbox, 1) = 4),
  aoi_geometry extensions.geometry(Geometry, 4326),
  summary TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Observations (Preserves observation_timestamp, acquisition_timestamp, and ingestion_timestamp separately)
CREATE TABLE IF NOT EXISTS public.observations (
  id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  event_id UUID REFERENCES public.disaster_events(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  data_type TEXT NOT NULL CHECK (data_type IN ('satellite_sar', 'satellite_optical', 'weather', 'weather_satellite', 'uav_image', 'uav_video', 'telemetry', 'geospatial_feature', 'model_output')),
  observation_timestamp TIMESTAMPTZ NOT NULL,
  acquisition_timestamp TIMESTAMPTZ,
  ingestion_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  geographic_extent DOUBLE PRECISION[] CHECK (geographic_extent IS NULL OR array_length(geographic_extent, 1) = 4),
  geometry extensions.geometry(Geometry, 4326),
  model_info JSONB,
  confidence DOUBLE PRECISION CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  processing_status TEXT NOT NULL DEFAULT 'ingested' CHECK (processing_status IN ('ingested', 'queued', 'processing', 'completed', 'failed', 'rejected_outside_aoi')),
  evidence_ref TEXT NOT NULL,
  provenance_mode TEXT NOT NULL DEFAULT 'DEMO' CHECK (provenance_mode IN ('LIVE', 'RECENT', 'HISTORICAL', 'DEMO', 'UNAVAILABLE')),
  raw_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Satellite Assets
CREATE TABLE IF NOT EXISTS public.satellite_assets (
  id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  event_id UUID REFERENCES public.disaster_events(id) ON DELETE CASCADE,
  observation_id UUID REFERENCES public.observations(id) ON DELETE SET NULL,
  provider TEXT NOT NULL CHECK (provider IN ('copernicus', 'bhuvan', 'vedas', 'mosdac')),
  mission TEXT NOT NULL,
  product_id TEXT NOT NULL,
  sensor_mode TEXT,
  polarisation TEXT,
  cloud_cover_pct DOUBLE PRECISION,
  acquisition_timestamp TIMESTAMPTZ NOT NULL,
  ingestion_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  footprint extensions.geometry(Geometry, 4326),
  crs TEXT NOT NULL DEFAULT 'EPSG:4326',
  asset_url TEXT,
  preview_url TEXT,
  provenance_mode TEXT NOT NULL DEFAULT 'HISTORICAL' CHECK (provenance_mode IN ('LIVE', 'RECENT', 'HISTORICAL', 'DEMO', 'UNAVAILABLE')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE(provider, product_id)
);

-- 4. Drone Assets
CREATE TABLE IF NOT EXISTS public.drone_assets (
  id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  event_id UUID REFERENCES public.disaster_events(id) ON DELETE CASCADE,
  observation_id UUID REFERENCES public.observations(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK (source IN ('uav_upload', 'openaerialmap', 'mavlink_companion')),
  media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'video/mp4')),
  storage_path TEXT NOT NULL,
  public_or_signed_url TEXT,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  width_px INTEGER,
  height_px INTEGER,
  duration_seconds DOUBLE PRECISION,
  capture_timestamp TIMESTAMPTZ NOT NULL,
  ingestion_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  telemetry JSONB,
  camera_intrinsics JSONB,
  georeferencing_available BOOLEAN NOT NULL DEFAULT FALSE,
  location_point extensions.geometry(Point, 4326),
  license TEXT,
  processing_status TEXT NOT NULL DEFAULT 'uploaded' CHECK (processing_status IN ('uploaded', 'sampling', 'analyzed', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Detections
CREATE TABLE IF NOT EXISTS public.detections (
  id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  event_id UUID REFERENCES public.disaster_events(id) ON DELETE CASCADE,
  observation_id UUID REFERENCES public.observations(id) ON DELETE SET NULL,
  drone_asset_id UUID REFERENCES public.drone_assets(id) ON DELETE CASCADE,
  object_class TEXT NOT NULL CHECK (object_class IN ('person', 'vehicle', 'building', 'flooded_region', 'damaged_structure', 'affected_road')),
  confidence DOUBLE PRECISION NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  bbox_px DOUBLE PRECISION[] NOT NULL CHECK (array_length(bbox_px, 1) = 4),
  frame_index INTEGER,
  frame_timestamp_sec DOUBLE PRECISION,
  image_width_px INTEGER NOT NULL,
  image_height_px INTEGER NOT NULL,
  georeferenced BOOLEAN NOT NULL DEFAULT FALSE,
  georeferencing_method TEXT,
  uncertainty_meters DOUBLE PRECISION,
  coordinate_lng DOUBLE PRECISION,
  coordinate_lat DOUBLE PRECISION,
  geometry extensions.geometry(Geometry, 4326),
  within_tamil_nadu BOOLEAN,
  district TEXT,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  provenance_mode TEXT NOT NULL DEFAULT 'DEMO' CHECK (provenance_mode IN ('LIVE', 'RECENT', 'HISTORICAL', 'DEMO', 'UNAVAILABLE')),
  detected_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Damage Assessments
CREATE TABLE IF NOT EXISTS public.damage_assessments (
  id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  event_id UUID REFERENCES public.disaster_events(id) ON DELETE CASCADE,
  observation_id UUID REFERENCES public.observations(id) ON DELETE SET NULL,
  building_ref TEXT,
  damage_class TEXT NOT NULL CHECK (damage_class IN ('no-damage', 'minor-damage', 'major-damage', 'destroyed', 'unclassified')),
  confidence DOUBLE PRECISION NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  uncertainty_reason TEXT,
  pre_evidence_ref TEXT,
  post_evidence_ref TEXT NOT NULL,
  district TEXT NOT NULL,
  footprint extensions.geometry(Geometry, 4326) NOT NULL,
  area_sq_meters DOUBLE PRECISION,
  model_name TEXT NOT NULL,
  provenance_mode TEXT NOT NULL DEFAULT 'DEMO' CHECK (provenance_mode IN ('LIVE', 'RECENT', 'HISTORICAL', 'DEMO', 'UNAVAILABLE')),
  assessed_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Geographical Features (TN boundary, districts, roads, hospitals, shelters, buildings, flood polygons)
CREATE TABLE IF NOT EXISTS public.geographical_features (
  id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  feature_type TEXT NOT NULL CHECK (feature_type IN ('state_boundary', 'district_boundary', 'aoi_zone', 'flood_polygon', 'road', 'hospital', 'shelter', 'building', 'waterway')),
  name TEXT NOT NULL,
  district TEXT,
  source TEXT NOT NULL DEFAULT 'OpenStreetMap / Official TN GIS',
  attribution TEXT NOT NULL DEFAULT '© OpenStreetMap contributors',
  properties JSONB NOT NULL DEFAULT '{}'::jsonb,
  geometry extensions.geometry(Geometry, 4326) NOT NULL,
  is_passable BOOLEAN,
  valid_from TIMESTAMPTZ,
  valid_to TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Incidents
CREATE TABLE IF NOT EXISTS public.incidents (
  id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  event_id UUID REFERENCES public.disaster_events(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('flood_inundation', 'stranded_detection', 'road_closure', 'structural_damage', 'weather_warning')),
  district TEXT NOT NULL,
  locality TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'moderate', 'high', 'critical')),
  priority_score DOUBLE PRECISION NOT NULL CHECK (priority_score >= 0 AND priority_score <= 100),
  score_explanation JSONB NOT NULL,
  geometry extensions.geometry(Geometry, 4326) NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'triaged', 'resolved', 'dismissed')),
  first_observed_at TIMESTAMPTZ NOT NULL,
  last_observed_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Alerts (with deduplication hash & human review workflow)
CREATE TABLE IF NOT EXISTS public.alerts (
  id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  event_id UUID REFERENCES public.disaster_events(id) ON DELETE CASCADE,
  incident_id UUID REFERENCES public.incidents(id) ON DELETE SET NULL,
  dedup_hash TEXT UNIQUE NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'moderate', 'high', 'critical')),
  detection_type TEXT NOT NULL,
  coordinate_lng DOUBLE PRECISION NOT NULL,
  coordinate_lat DOUBLE PRECISION NOT NULL,
  district TEXT NOT NULL,
  observed_at TIMESTAMPTZ NOT NULL,
  source TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  evidence_ref TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'New' CHECK (review_status IN ('New', 'Under review', 'Verified', 'Rejected', 'Resolved')),
  occurrence_count INTEGER NOT NULL DEFAULT 1,
  reviewer_notes TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Response Recommendations (Human-in-the-loop gate; never auto-dispatches)
CREATE TABLE IF NOT EXISTS public.response_recommendations (
  id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  event_id UUID REFERENCES public.disaster_events(id) ON DELETE CASCADE,
  incident_id UUID REFERENCES public.incidents(id) ON DELETE CASCADE,
  target_area TEXT NOT NULL,
  district TEXT NOT NULL,
  priority_score DOUBLE PRECISION NOT NULL CHECK (priority_score >= 0 AND priority_score <= 100),
  priority_breakdown JSONB NOT NULL,
  recommended_facilities JSONB NOT NULL DEFAULT '[]'::jsonb,
  candidate_routes JSONB NOT NULL DEFAULT '[]'::jsonb,
  route_uncertainty_warning TEXT NOT NULL,
  suggested_resources JSONB NOT NULL DEFAULT '[]'::jsonb,
  explanation TEXT NOT NULL,
  evidence_refs TEXT[] NOT NULL DEFAULT '{}',
  model_confidence DOUBLE PRECISION NOT NULL CHECK (model_confidence >= 0 AND model_confidence <= 1),
  source_timestamp TIMESTAMPTZ NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (review_status IN ('pending_review', 'accepted', 'rejected', 'amended')),
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  amendment_notes TEXT,
  auto_dispatch_prohibited BOOLEAN NOT NULL DEFAULT TRUE CHECK (auto_dispatch_prohibited = TRUE),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Data Source Status
CREATE TABLE IF NOT EXISTS public.data_source_status (
  id TEXT PRIMARY KEY,
  provider_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('satellite', 'weather', 'drone', 'ai_model', 'database')),
  status TEXT NOT NULL CHECK (status IN ('LIVE', 'RECENT', 'HISTORICAL', 'DEMO', 'UNAVAILABLE', 'API_CREDENTIAL_REQUIRED', 'EXTERNAL_INFERENCE_REQUIRED')),
  endpoint TEXT,
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_observation_at TIMESTAMPTZ,
  latency_ms INTEGER,
  message TEXT NOT NULL DEFAULT '',
  details JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- 12. Model Execution Records
CREATE TABLE IF NOT EXISTS public.model_execution_records (
  id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  event_id UUID REFERENCES public.disaster_events(id) ON DELETE SET NULL,
  model_type TEXT NOT NULL CHECK (model_type IN ('flood_segmentation', 'object_detection', 'damage_assessment', 'change_detection', 'agent_workflow')),
  adapter_name TEXT NOT NULL,
  execution_status TEXT NOT NULL CHECK (execution_status IN ('success', 'fallback_demo', 'external_inference_required', 'validation_error', 'failed')),
  execution_time_ms INTEGER NOT NULL,
  input_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  confidence_avg DOUBLE PRECISION,
  error_message TEXT,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Spatial & operational indexes
CREATE INDEX IF NOT EXISTS idx_events_district ON public.disaster_events(district);
CREATE INDEX IF NOT EXISTS idx_observations_event_time ON public.observations(event_id, observation_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_observations_geom ON public.observations USING GIST(geometry);
CREATE INDEX IF NOT EXISTS idx_satellite_geom ON public.satellite_assets USING GIST(footprint);
CREATE INDEX IF NOT EXISTS idx_detections_geom ON public.detections USING GIST(geometry);
CREATE INDEX IF NOT EXISTS idx_damage_geom ON public.damage_assessments USING GIST(footprint);
CREATE INDEX IF NOT EXISTS idx_geofeatures_type_district ON public.geographical_features(feature_type, district);
CREATE INDEX IF NOT EXISTS idx_geofeatures_geom ON public.geographical_features USING GIST(geometry);
CREATE INDEX IF NOT EXISTS idx_alerts_status_severity ON public.alerts(review_status, severity);
CREATE INDEX IF NOT EXISTS idx_recommendations_event ON public.response_recommendations(event_id, review_status);

-- Enable Row Level Security (RLS) on all 12 tables
ALTER TABLE public.disaster_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.satellite_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drone_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.detections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.damage_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.geographical_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.response_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_source_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.model_execution_records ENABLE ROW LEVEL SECURITY;

-- Public read-only access for dashboard operational display (no private secrets stored in these tables)
CREATE POLICY "Allow read disaster_events" ON public.disaster_events FOR SELECT USING (true);
CREATE POLICY "Allow read observations" ON public.observations FOR SELECT USING (true);
CREATE POLICY "Allow read satellite_assets" ON public.satellite_assets FOR SELECT USING (true);
CREATE POLICY "Allow read drone_assets" ON public.drone_assets FOR SELECT USING (true);
CREATE POLICY "Allow read detections" ON public.detections FOR SELECT USING (true);
CREATE POLICY "Allow read damage_assessments" ON public.damage_assessments FOR SELECT USING (true);
CREATE POLICY "Allow read geographical_features" ON public.geographical_features FOR SELECT USING (true);
CREATE POLICY "Allow read incidents" ON public.incidents FOR SELECT USING (true);
CREATE POLICY "Allow read alerts" ON public.alerts FOR SELECT USING (true);
CREATE POLICY "Allow read response_recommendations" ON public.response_recommendations FOR SELECT USING (true);
CREATE POLICY "Allow read data_source_status" ON public.data_source_status FOR SELECT USING (true);
CREATE POLICY "Allow read model_execution_records" ON public.model_execution_records FOR SELECT USING (true);

-- Authenticated operator write policies (Service Role bypasses RLS server-side)
CREATE POLICY "Authenticated write alerts review" ON public.alerts
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated write recommendations review" ON public.response_recommendations
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated insert drone_assets" ON public.drone_assets
  FOR INSERT TO authenticated WITH CHECK (true);

-- Supabase Storage bucket for UAV imagery, videos, annotated frames, and assessment reports
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'tn-din-media',
  'tn-din-media',
  false,
  104857600, -- 100 MB per object via direct signed upload
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'application/geo+json', 'application/json', 'text/csv']
)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Authenticated upload to tn-din-media" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'tn-din-media');

CREATE POLICY "Authenticated read from tn-din-media" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'tn-din-media');
