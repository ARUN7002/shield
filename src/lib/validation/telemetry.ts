import { z } from "zod";

export const uavTelemetrySchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  altitudeMeters: z.number().positive(),
  headingDeg: z.number().min(0).max(360),
  cameraPitchDeg: z.number().min(-90).max(90),
  cameraRollDeg: z.number().min(-180).max(180),
  flightTimestamp: z.string(),
  batteryPct: z.number().min(0).max(100).optional(),
  source: z.enum(["exif", "mavlink", "manual", "demo"]).default("manual"),
});

export const cameraIntrinsicsSchema = z.object({
  focalLengthMm: z.number().positive(),
  sensorWidthMm: z.number().positive(),
  sensorHeightMm: z.number().positive(),
  imageWidthPx: z.number().int().positive(),
  imageHeightPx: z.number().int().positive(),
});
