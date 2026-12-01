import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/database/supabase";
import { getServerEnv } from "@/lib/validation/env";
import type { CameraIntrinsics, DroneAssetRecord, UavTelemetry } from "@/types";

export const ALLOWED_UAV_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
] as const;

export const MAX_UAV_FILE_BYTES = 100 * 1024 * 1024; // 100 MB direct-to-storage limit

export const createUploadSessionSchema = z.object({
  eventId: z.string().min(1),
  fileName: z.string().min(1).max(255),
  mimeType: z.enum(ALLOWED_UAV_MIME_TYPES),
  fileSizeBytes: z.number().int().positive().max(MAX_UAV_FILE_BYTES),
  captureTimestamp: z.string().datetime().optional(),
  widthPx: z.number().int().positive().optional(),
  heightPx: z.number().int().positive().optional(),
  durationSeconds: z.number().positive().optional(),
  telemetry: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      altitudeMeters: z.number().positive(),
      headingDeg: z.number().min(0).max(360),
      cameraPitchDeg: z.number().min(-90).max(90),
      cameraRollDeg: z.number().min(-180).max(180),
      flightTimestamp: z.string(),
      batteryPct: z.number().min(0).max(100).optional(),
      source: z.enum(["exif", "mavlink", "manual", "demo"]).default("manual"),
    })
    .optional()
    .nullable(),
  cameraIntrinsics: z
    .object({
      focalLengthMm: z.number().positive(),
      sensorWidthMm: z.number().positive(),
      sensorHeightMm: z.number().positive(),
      imageWidthPx: z.number().int().positive(),
      imageHeightPx: z.number().int().positive(),
    })
    .optional()
    .nullable(),
});

export type CreateUploadSessionInput = z.infer<typeof createUploadSessionSchema>;

export function sanitizeStorageFileName(fileName: string): string {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}

/**
 * Generates a direct-to-Supabase Storage signed upload URL so large UAV images
 * and MP4 videos never pass through Vercel's 4.5 MB serverless API body limit.
 */
export async function createDirectUavUploadSession(
  input: CreateUploadSessionInput
): Promise<{
  uploadMode: "supabase_signed_url" | "local_metadata_demo";
  signedUploadUrl: string | null;
  storagePath: string;
  assetDraft: DroneAssetRecord;
  notice: string;
}> {
  const safeName = sanitizeStorageFileName(input.fileName);
  const assetId = crypto.randomUUID();
  const storagePath = `uav/${input.eventId}/${assetId}-${safeName}`;
  const mediaType = input.mimeType === "video/mp4" ? "video" : "image";
  const now = new Date().toISOString();

  const georeferencingAvailable = Boolean(
    input.telemetry && input.cameraIntrinsics
  );

  const assetDraft: DroneAssetRecord = {
    id: assetId,
    eventId: input.eventId,
    source: "uav_upload",
    mediaType,
    mimeType: input.mimeType,
    fileName: safeName,
    storagePath,
    fileSizeBytes: input.fileSizeBytes,
    widthPx: input.widthPx,
    heightPx: input.heightPx,
    durationSeconds: input.durationSeconds,
    captureTimestamp: input.captureTimestamp ?? now,
    ingestionTimestamp: now,
    telemetry: (input.telemetry as UavTelemetry | null | undefined) ?? null,
    cameraIntrinsics:
      (input.cameraIntrinsics as CameraIntrinsics | null | undefined) ?? null,
    georeferencingAvailable,
    license: "Operator Uploaded UAV Asset",
    processingStatus: "uploaded",
  };

  const env = getServerEnv();
  const sb = getSupabaseServerClient();

  if (sb) {
    const { data, error } = await sb.storage
      .from(env.SUPABASE_STORAGE_BUCKET)
      .createSignedUploadUrl(storagePath);

    if (!error && data?.signedUrl) {
      return {
        uploadMode: "supabase_signed_url",
        signedUploadUrl: data.signedUrl,
        storagePath,
        assetDraft,
        notice:
          "Upload file directly from browser to Supabase Storage using signedUploadUrl (bypasses 4.5 MB Vercel function body limit).",
      };
    }
  }

  return {
    uploadMode: "local_metadata_demo",
    signedUploadUrl: null,
    storagePath,
    assetDraft,
    notice:
      "Supabase Storage is not configured; asset metadata recorded locally and browser preview stays client-side without transferring large binary payloads through Next.js API routes.",
  };
}
