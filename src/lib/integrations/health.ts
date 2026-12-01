import { getSupabaseServerClient } from "@/lib/database/supabase";
import { checkBhuvanHealth } from "@/lib/integrations/bhuvan";
import { checkCopernicusHealth } from "@/lib/integrations/copernicus";
import { checkImdHealth } from "@/lib/integrations/imd";
import { getMavlinkCompanionStatus } from "@/lib/integrations/mavlink";
import { checkMosdacHealth } from "@/lib/integrations/mosdac";
import { getOpenMeteoHealthSummary } from "@/lib/integrations/open-meteo";
import { checkOpenAerialMapHealth } from "@/lib/integrations/openaerialmap";
import { checkVedasHealth } from "@/lib/integrations/vedas";
import { getServerEnv } from "@/lib/validation/env";
import type { DataSourceHealth } from "@/types";

export async function collectAllSourceHealth(): Promise<DataSourceHealth[]> {
  const env = getServerEnv();
  const now = new Date().toISOString();

  const [copernicus, bhuvan, vedas, imd, mosdac, oam] = await Promise.all([
    checkCopernicusHealth(),
    checkBhuvanHealth(),
    checkVedasHealth(),
    checkImdHealth(),
    checkMosdacHealth(),
    checkOpenAerialMapHealth(),
  ]);

  const openMeteo = getOpenMeteoHealthSummary();
  const mavlink = getMavlinkCompanionStatus();

  const supabaseHealthy = getSupabaseServerClient() !== null;
  const supabaseHealth: DataSourceHealth = {
    id: "supabase",
    providerName: "Supabase PostgreSQL + PostGIS + Storage",
    category: "database",
    status: supabaseHealthy ? "LIVE" : "DEMO",
    endpoint: env.NEXT_PUBLIC_SUPABASE_URL || "Not configured (Local Demo Store Active)",
    lastCheckedAt: now,
    latencyMs: null,
    configured: supabaseHealthy,
    message: supabaseHealthy
      ? "Supabase client initialized for PostgreSQL, PostGIS, and Storage."
      : "Supabase env vars not set; using explicit local persistent fallback store (DEMO mode).",
  };

  const floodModelHealth: DataSourceHealth = {
    id: "model-flood",
    providerName: "Flood Segmentation Service (Sentinel-1 U-Net)",
    category: "ai_model",
    status: env.FLOOD_INFERENCE_URL ? "LIVE" : "EXTERNAL_INFERENCE_REQUIRED",
    endpoint: env.FLOOD_INFERENCE_URL || "Unconfigured (FLOOD_INFERENCE_URL)",
    lastCheckedAt: now,
    latencyMs: null,
    configured: Boolean(env.FLOOD_INFERENCE_URL),
    message: env.FLOOD_INFERENCE_URL
      ? "External flood inference endpoint configured."
      : "FLOOD_INFERENCE_URL not configured; real SAR inference not connected (explicit demo samples only).",
  };

  const detectionModelHealth: DataSourceHealth = {
    id: "model-detection",
    providerName: "UAV Object Detection Service (RT-DETR)",
    category: "ai_model",
    status: env.OBJECT_DETECTION_URL ? "LIVE" : "EXTERNAL_INFERENCE_REQUIRED",
    endpoint: env.OBJECT_DETECTION_URL || "Unconfigured (OBJECT_DETECTION_URL)",
    lastCheckedAt: now,
    latencyMs: null,
    configured: Boolean(env.OBJECT_DETECTION_URL),
    message: env.OBJECT_DETECTION_URL
      ? "External object detection inference endpoint configured."
      : "OBJECT_DETECTION_URL not configured; real UAV detection inference not connected.",
  };

  const damageModelHealth: DataSourceHealth = {
    id: "model-damage",
    providerName: "Building Damage Assessment Service (xView2)",
    category: "ai_model",
    status: env.DAMAGE_INFERENCE_URL ? "LIVE" : "EXTERNAL_INFERENCE_REQUIRED",
    endpoint: env.DAMAGE_INFERENCE_URL || "Unconfigured (DAMAGE_INFERENCE_URL)",
    lastCheckedAt: now,
    latencyMs: null,
    configured: Boolean(env.DAMAGE_INFERENCE_URL),
    message: env.DAMAGE_INFERENCE_URL
      ? "External building damage inference endpoint configured."
      : "DAMAGE_INFERENCE_URL not configured; real damage inference not connected.",
  };

  return [
    supabaseHealth,
    copernicus,
    bhuvan,
    vedas,
    imd,
    openMeteo,
    mosdac,
    oam,
    mavlink,
    floodModelHealth,
    detectionModelHealth,
    damageModelHealth,
  ];
}
