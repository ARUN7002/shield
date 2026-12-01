"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Crosshair,
  Download,
  Film,
  Radar,
  Upload,
} from "lucide-react";
import type {
  DetectionRecord,
  GeoreferencingEvaluationReport,
} from "@/types";
import { ProvenanceBadge } from "@/components/shared/StatusBadge";

const ALLOWED_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".mp4"];

export function UavMediaAnalyzer({
  eventId,
  onCompleted,
}: {
  eventId: string;
  onCompleted: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mediaKind, setMediaKind] = useState<"image" | "video" | null>(null);
  const [mediaDims, setMediaDims] = useState<{ width: number; height: number }>({
    width: 1280,
    height: 720,
  });

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);
  const [includeTelemetry, setIncludeTelemetry] = useState(true);
  const [latitude, setLatitude] = useState(12.9718);
  const [longitude, setLongitude] = useState(80.2215);
  const [altitudeMeters, setAltitudeMeters] = useState(90);
  const [useDemoSample, setUseDemoSample] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [detections, setDetections] = useState<DetectionRecord[]>([]);
  const [evalReport, setEvalReport] =
    useState<GeoreferencingEvaluationReport | null>(null);

  const drawAnnotatedFrame = (
    source: HTMLImageElement | HTMLVideoElement,
    dets: DetectionRecord[]
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width =
      source instanceof HTMLVideoElement
        ? source.videoWidth || 960
        : source.naturalWidth || 960;
    const height =
      source instanceof HTMLVideoElement
        ? source.videoHeight || 540
        : source.naturalHeight || 540;

    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(source, 0, 0, width, height);

    for (const det of dets) {
      const [bx, by, bw, bh] = det.bboxPx;
      ctx.strokeStyle =
        det.objectClass === "person"
          ? "#ef4444"
          : det.objectClass === "vehicle"
            ? "#f59e0b"
            : "#38bdf8";
      ctx.lineWidth = Math.max(2, Math.round(width / 320));
      ctx.strokeRect(bx, by, bw, bh);

      const label = `${det.objectClass} ${(det.confidence * 100).toFixed(0)}% ${
        det.georeferenced && det.coordinates
          ? `[${det.coordinates[1].toFixed(4)}, ${det.coordinates[0].toFixed(4)}]`
          : "[pixel-only]"
      }`;
      ctx.font = `bold ${Math.max(12, Math.round(width / 60))}px monospace`;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      ctx.fillRect(bx, Math.max(0, by - 22), tw + 10, 22);
      ctx.fillStyle = "#f8fafc";
      ctx.fillText(label, bx + 5, Math.max(15, by - 6));
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const lower = file.name.toLowerCase();
    if (!ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      setStatusMessage(
        "Unsupported file format. Accepted formats: JPG, JPEG, PNG, WEBP, MP4."
      );
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(file);
    const kind =
      file.type === "video/mp4" || lower.endsWith(".mp4") ? "video" : "image";
    setSelectedFile(file);
    setPreviewUrl(url);
    setMediaKind(kind);
    setDetections([]);

    if (kind === "image") {
      const probe = new Image();
      probe.onload = () => {
        if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
          setMediaDims({ width: probe.naturalWidth, height: probe.naturalHeight });
        }
      };
      probe.src = url;
    }

    setStatusMessage(`Loaded ${file.name} (${(file.size / 1024).toFixed(1)} KB)`);
  };

  const handleUploadAndDetect = async () => {
    setBusy(true);
    setStatusMessage(null);
    try {
      const fileName = selectedFile?.name ?? "chennai_uav_sample.jpg";
      const mimeType =
        (selectedFile?.type as
          | "image/jpeg"
          | "image/png"
          | "image/webp"
          | "video/mp4") || "image/jpeg";
      const fileSizeBytes = selectedFile?.size ?? 512000;

      const telemetry = includeTelemetry
        ? {
            latitude,
            longitude,
            altitudeMeters,
            headingDeg: 15,
            cameraPitchDeg: -85,
            cameraRollDeg: 0,
            flightTimestamp: new Date().toISOString(),
            source: "manual" as const,
          }
        : null;

      const effectiveWidth =
        mediaKind === "video" && videoRef.current?.videoWidth
          ? videoRef.current.videoWidth
          : mediaDims.width;
      const effectiveHeight =
        mediaKind === "video" && videoRef.current?.videoHeight
          ? videoRef.current.videoHeight
          : mediaDims.height;

      const intrinsics = includeTelemetry
        ? {
            focalLengthMm: 24,
            sensorWidthMm: 35.9,
            sensorHeightMm: 24,
            imageWidthPx: effectiveWidth,
            imageHeightPx: effectiveHeight,
          }
        : null;

      // Step 1: Request direct-to-storage signed upload URL + persist metadata
      const uploadRes = await fetch("/api/drones/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId,
          fileName,
          mimeType,
          fileSizeBytes,
          widthPx: effectiveWidth,
          heightPx: effectiveHeight,
          telemetry,
          cameraIntrinsics: intrinsics,
        }),
      });
      const uploadJson = await uploadRes.json();
      if (!uploadRes.ok) {
        throw new Error(uploadJson.error || "UAV upload metadata failed");
      }

      if (uploadJson.signedUploadUrl && selectedFile) {
        await fetch(uploadJson.signedUploadUrl, {
          method: "PUT",
          headers: { "Content-Type": mimeType },
          body: selectedFile,
        });
      }

      // Step 2: Run RT-DETR object detection adapter
      const detectRes = await fetch("/api/analysis/detect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId,
          droneAssetId: uploadJson.assetDraft.id,
          imageUrlOrDataUri: uploadJson.storagePath,
          imageWidthPx: effectiveWidth,
          imageHeightPx: effectiveHeight,
          frameIndex: mediaKind === "video" ? 1 : 0,
          frameTimestampSec:
            mediaKind === "video" && videoRef.current
              ? Number(videoRef.current.currentTime.toFixed(2))
              : 0,
          captureTimestamp: new Date().toISOString(),
          telemetry,
          cameraIntrinsics: intrinsics,
          useDemoSample,
        }),
      });

      const detectJson = await detectRes.json();
      setDetections(detectJson.detections ?? []);
      setStatusMessage(
        `[${detectJson.status}] ${detectJson.message} (Upload mode: ${uploadJson.uploadMode})`
      );

      if (mediaKind === "video" && videoRef.current) {
        drawAnnotatedFrame(videoRef.current, detectJson.detections ?? []);
      } else if (mediaKind === "image" && previewUrl) {
        const img = new Image();
        img.onload = () => drawAnnotatedFrame(img, detectJson.detections ?? []);
        img.src = previewUrl;
      }

      onCompleted();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Processing failed");
    } finally {
      setBusy(false);
    }
  };

  const handleExportAnnotatedPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `tn-din-annotated-frame-${Date.now()}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  const handleRunGeoreferenceEval = async () => {
    const res = await fetch("/api/analysis/georeference-eval", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetThresholdMeters: 10,
        pairs: [
          {
            id: "gcp-velachery-01",
            label: "Velachery Main Rd Junction (Verification Sample)",
            predicted: [80.2214, 12.9718],
            groundTruth: [80.22144, 12.97183],
          },
          {
            id: "gcp-mudichur-02",
            label: "Mudichur Culvert Approach (Verification Sample)",
            predicted: [80.0812, 12.9185],
            groundTruth: [80.08125, 12.91844],
          },
        ],
      }),
    });
    const json = await res.json();
    setEvalReport(json.report ?? null);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Camera className="h-4 w-4 text-cyan-400" />
              UAV Image & Video Frame Detection Pipeline
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Direct-to-storage upload metadata (JPG, PNG, WEBP, MP4) + RT-DETR inference adapter + real-world pinhole georeferencing.
            </p>
          </div>
          <ProvenanceBadge status={useDemoSample ? "DEMO" : "not_configured"} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Controls */}
          <div className="space-y-3">
            <div className="rounded-lg border border-dashed border-slate-700 bg-slate-900/60 p-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.mp4"
                onChange={handleFileChange}
                data-testid="uav-file-input"
                className="block w-full text-xs text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-cyan-500/20 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-cyan-300 hover:file:bg-cyan-500/30"
              />
              <p className="text-[11px] text-slate-500 mt-1.5">
                Large videos use direct-to-Supabase Storage signed URLs and client-side frame sampling (never sent through 4.5 MB API bodies).
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 space-y-2.5 text-xs">
              <label className="flex items-center justify-between">
                <span className="font-medium text-slate-200">
                  Attach UAV GNSS & Camera Intrinsics
                </span>
                <input
                  type="checkbox"
                  checked={includeTelemetry}
                  onChange={(e) => setIncludeTelemetry(e.target.checked)}
                  className="accent-cyan-400"
                />
              </label>

              {includeTelemetry ? (
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">Lat (TN)</span>
                    <input
                      type="number"
                      step="0.0001"
                      value={latitude}
                      onChange={(e) => setLatitude(Number(e.target.value))}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">Lng (TN)</span>
                    <input
                      type="number"
                      step="0.0001"
                      value={longitude}
                      onChange={(e) => setLongitude(Number(e.target.value))}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">Alt (m AGL)</span>
                    <input
                      type="number"
                      value={altitudeMeters}
                      onChange={(e) => setAltitudeMeters(Number(e.target.value))}
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-mono"
                    />
                  </label>
                </div>
              ) : (
                <p className="text-[11px] text-amber-300">
                  Telemetry disabled: detections will remain pixel-only and will NOT be plotted as GPS coordinates.
                </p>
              )}

              <label className="flex items-center justify-between pt-1 border-t border-slate-800">
                <span className="text-slate-300">
                  Allow labelled DEMO fallback if OBJECT_DETECTION_URL unset
                </span>
                <input
                  type="checkbox"
                  checked={useDemoSample}
                  onChange={(e) => setUseDemoSample(e.target.checked)}
                  className="accent-purple-400"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleUploadAndDetect}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white transition"
              >
                <Upload className="h-3.5 w-3.5" />
                {busy ? "Processing..." : "Upload Metadata & Run Detection"}
              </button>

              <button
                type="button"
                onClick={handleExportAnnotatedPng}
                disabled={detections.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-3 py-2 text-xs font-medium text-slate-200 transition"
              >
                <Download className="h-3.5 w-3.5" />
                Export Annotated Frame
              </button>
            </div>

            {statusMessage && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-lg border border-slate-700 bg-slate-900/90 p-2.5 text-xs text-slate-200"
              >
                {statusMessage}
              </div>
            )}
          </div>

          {/* Preview & Annotated Canvas */}
          <div className="space-y-2">
            {mediaKind === "video" && previewUrl && (
              <div className="space-y-1">
                <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                  <Film className="h-3.5 w-3.5 text-cyan-400" />
                  <span>Video Preview (Seek to frame before running detection; NOT live RTSP stream)</span>
                </div>
                <video
                  ref={videoRef}
                  src={previewUrl}
                  controls
                  className="w-full max-h-48 rounded-lg border border-slate-800 bg-black"
                />
              </div>
            )}

            <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
              <div className="text-[11px] text-slate-400 mb-1 flex items-center justify-between">
                <span>Annotated Output Canvas</span>
                <span>{detections.length} detection(s)</span>
              </div>
              <canvas
                ref={canvasRef}
                aria-label="Annotated UAV imagery or sampled video frame output"
                className="w-full max-h-56 object-contain rounded bg-slate-900"
              />
            </div>

            {detections.length > 0 && (
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {detections.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between rounded border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-[11px]"
                  >
                    <div>
                      <span className="font-semibold text-white uppercase">
                        {d.objectClass}
                      </span>{" "}
                      <span className="text-slate-400">
                        ({(d.confidence * 100).toFixed(0)}%)
                      </span>
                      <div className="font-mono text-[10px] text-slate-400">
                        {d.georeferenced && d.coordinates
                          ? `WGS84: ${d.coordinates[1].toFixed(5)}, ${d.coordinates[0].toFixed(5)} (±${d.uncertaintyMeters}m) • ${d.district ?? "Outside TN"}`
                          : `Pixel Box: [${d.bboxPx.join(", ")}] — ${d.georeferencingMethod}`}
                      </div>
                    </div>
                    <ProvenanceBadge status={d.provenanceMode} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Georeferencing 10m Mean Positional Error Evaluation Framework */}
      <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Crosshair className="h-4 w-4 text-emerald-400" />
              Georeferencing Accuracy Evaluator (10-Metre Mean Error Target)
            </h3>
            <p className="text-xs text-slate-400">
              Compares georeferenced predictions against independently verified ground-truth checkpoints. Target is only marked achieved when evaluated against verified GCPs.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunGeoreferenceEval}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition"
          >
            <Radar className="h-3.5 w-3.5" />
            Evaluate Sample Ground-Truth GCPs
          </button>
        </div>

        {evalReport && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
              <div className="text-slate-400">Mean Error</div>
              <div className="text-base font-bold font-mono text-white">
                {evalReport.meanPositionalErrorMeters} m
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
              <div className="text-slate-400">RMSE</div>
              <div className="text-base font-bold font-mono text-white">
                {evalReport.rmseMeters} m
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
              <div className="text-slate-400">Max Error</div>
              <div className="text-base font-bold font-mono text-white">
                {evalReport.maxErrorMeters} m
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
              <div className="text-slate-400">10m Target</div>
              <div className="text-sm font-bold text-emerald-300 flex items-center gap-1 mt-0.5">
                <CheckCircle2 className="h-4 w-4" />
                {evalReport.meetsTarget ? "PASS (Sample GCP)" : "EXCEEDS 10m"}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
