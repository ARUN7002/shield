import { getServerEnv } from "@/lib/validation/env";
import type { DataSourceHealth } from "@/types";

export interface VedasWmsLayerConfig {
  id: string;
  name: string;
  layerParam: string;
  description: string;
  wmsGetMapTemplate: string;
}

export function getVedasTemporalLayers(bbox: [number, number, number, number]): {
  status: "LIVE" | "API_CREDENTIAL_REQUIRED";
  layers: VedasWmsLayerConfig[];
  message: string;
} {
  const env = getServerEnv();
  if (!env.VEDAS_API_KEY) {
    return {
      status: "API_CREDENTIAL_REQUIRED",
      layers: [],
      message: "VEDAS_API_KEY is not configured; SAC VEDAS WMS layers require valid credentials.",
    };
  }

  const bboxStr = bbox.join(",");
  const baseParams = `SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&CRS=EPSG:4326&BBOX=${bboxStr}&WIDTH=512&HEIGHT=512&FORMAT=image/png&TRANSPARENT=true`;

  return {
    status: "LIVE",
    message: "VEDAS WMS layer templates generated for Tamil Nadu AOI.",
    layers: [
      {
        id: "vedas-s2-fcc",
        name: "VEDAS Sentinel-2 False Colour Composite",
        layerParam: "sentinel2_fcc",
        description: "NIR/Red/Green false colour composite highlighting surface water and vegetation.",
        wmsGetMapTemplate: `${env.VEDAS_WMS_URL}?${baseParams}&LAYERS=sentinel2_fcc`,
      },
      {
        id: "vedas-ndmi",
        name: "VEDAS NDMI Moisture Index Temporal Layer",
        layerParam: "ndmi_temporal",
        description: "Normalized Difference Moisture Index for floodwater and soil saturation tracking.",
        wmsGetMapTemplate: `${env.VEDAS_WMS_URL}?${baseParams}&LAYERS=ndmi_temporal`,
      },
      {
        id: "vedas-ndvi",
        name: "VEDAS NDVI Vegetation Change Layer",
        layerParam: "ndvi_temporal",
        description: "Multi-temporal NDVI anomaly reference.",
        wmsGetMapTemplate: `${env.VEDAS_WMS_URL}?${baseParams}&LAYERS=ndvi_temporal`,
      },
    ],
  };
}

export async function checkVedasHealth(): Promise<DataSourceHealth> {
  const env = getServerEnv();
  if (!env.VEDAS_API_KEY) {
    return {
      id: "vedas",
      providerName: "SAC VEDAS (Optical / NDVI / NDMI WMS)",
      category: "satellite",
      status: "API_CREDENTIAL_REQUIRED",
      endpoint: env.VEDAS_WMS_URL,
      lastCheckedAt: new Date().toISOString(),
      latencyMs: null,
      configured: false,
      message: "Set VEDAS_API_KEY to activate SAC VEDAS Sentinel-2 FCC and NDVI/NDMI WMS layers.",
    };
  }

  return {
    id: "vedas",
    providerName: "SAC VEDAS (Optical / NDVI / NDMI WMS)",
    category: "satellite",
    status: "LIVE",
    endpoint: env.VEDAS_WMS_URL,
    lastCheckedAt: new Date().toISOString(),
    latencyMs: null,
    configured: true,
    message: "VEDAS API key configured; WMS false-colour & temporal index layers available.",
  };
}
