import { z } from "zod";
import { validatePointInTamilNadu } from "@/lib/geospatial/tamil-nadu-aoi";
import type { DataSourceHealth, UavTelemetry } from "@/types";

/**
 * Schema for an optional local MAVLink / MAVSDK Python companion bridge payload.
 * Vercel serverless functions must NEVER host a persistent RTSP or MAVLink connection;
 * instead, a local ground-station companion pushes discrete telemetry snapshots.
 */
export const mavlinkTelemetrySnapshotSchema = z.object({
  systemId: z.number().int().positive(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  relativeAltitudeMeters: z.number().positive(),
  headingDeg: z.number().min(0).max(360),
  gimbalPitchDeg: z.number().min(-90).max(90),
  gimbalRollDeg: z.number().min(-180).max(180).default(0),
  flightTimestamp: z.string().datetime(),
  batteryRemainingPct: z.number().min(0).max(100),
});

export type MavlinkSnapshotInput = z.infer<typeof mavlinkTelemetrySnapshotSchema>;

export function parseMavlinkTelemetrySnapshot(raw: unknown): {
  valid: boolean;
  withinTamilNadu: boolean;
  district: string | null;
  telemetry?: UavTelemetry;
  error?: string;
} {
  const parsed = mavlinkTelemetrySnapshotSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      valid: false,
      withinTamilNadu: false,
      district: null,
      error: parsed.error.issues.map((i) => i.message).join("; "),
    };
  }

  const aoi = validatePointInTamilNadu(parsed.data.longitude, parsed.data.latitude);
  return {
    valid: true,
    withinTamilNadu: aoi.withinTamilNadu,
    district: aoi.district,
    telemetry: {
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      altitudeMeters: parsed.data.relativeAltitudeMeters,
      headingDeg: parsed.data.headingDeg,
      cameraPitchDeg: parsed.data.gimbalPitchDeg,
      cameraRollDeg: parsed.data.gimbalRollDeg,
      flightTimestamp: parsed.data.flightTimestamp,
      batteryPct: parsed.data.batteryRemainingPct,
      source: "mavlink",
    },
    error: aoi.withinTamilNadu ? undefined : aoi.reason,
  };
}

export function getMavlinkCompanionStatus(): DataSourceHealth {
  return {
    id: "mavlink",
    providerName: "MAVLink / MAVSDK Companion Telemetry",
    category: "drone",
    status: "UNAVAILABLE",
    endpoint: "Local Companion Bridge (Not Hosted on Serverless)",
    lastCheckedAt: new Date().toISOString(),
    latencyMs: null,
    configured: false,
    message:
      "No active drone connected. Run the local MAVSDK companion client to push telemetry snapshots to /api/drones/telemetry.",
  };
}
