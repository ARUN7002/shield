import {
  calculateDistanceMeters,
  validatePointInTamilNadu,
} from "@/lib/geospatial/tamil-nadu-aoi";
import type {
  CameraIntrinsics,
  GeoreferenceResult,
  GeoreferencingEvaluationReport,
  GroundTruthPair,
  UavTelemetry,
} from "@/types";

const EARTH_METERS_PER_DEG_LAT = 111_320;

/**
 * Converts a pixel bounding box center [x, y, width, height] into real-world WGS84 [lng, lat]
 * using pinhole camera projection + Euler orientation (yaw, pitch, roll) ray-plane intersection
 * against a locally flat ground plane at UAV AGL altitude.
 *
 * Strictly returns georeferenced: false if telemetry or intrinsics are missing/incomplete.
 * NEVER treats image pixel coordinates as real-world GPS coordinates.
 */
export function georeferencePixelDetection(params: {
  bboxPx: [number, number, number, number];
  telemetry?: UavTelemetry | null;
  intrinsics?: CameraIntrinsics | null;
}): GeoreferenceResult {
  const { bboxPx, telemetry, intrinsics } = params;

  if (!telemetry || !intrinsics) {
    return {
      georeferenced: false,
      method: "pixel_only_no_telemetry_or_intrinsics",
      reasonIfUnavailable:
        "Missing UAV GNSS telemetry or camera intrinsics; pixel coordinates cannot be treated as GPS coordinates.",
    };
  }

  if (
    !Number.isFinite(telemetry.latitude) ||
    !Number.isFinite(telemetry.longitude) ||
    !Number.isFinite(telemetry.altitudeMeters) ||
    telemetry.altitudeMeters <= 0
  ) {
    return {
      georeferenced: false,
      method: "invalid_uav_telemetry",
      reasonIfUnavailable: "UAV altitude must be > 0m AGL with valid GNSS coordinates.",
    };
  }

  if (
    intrinsics.focalLengthMm <= 0 ||
    intrinsics.sensorWidthMm <= 0 ||
    intrinsics.sensorHeightMm <= 0 ||
    intrinsics.imageWidthPx <= 0 ||
    intrinsics.imageHeightPx <= 0
  ) {
    return {
      georeferenced: false,
      method: "invalid_camera_intrinsics",
      reasonIfUnavailable: "Camera intrinsic dimensions and focal length must be positive.",
    };
  }

  // Center of bounding box in pixels
  const [bx, by, bw, bh] = bboxPx;
  const cx = bx + bw / 2;
  const cy = by + bh / 2;

  // Normalized sensor coordinates relative to principal point (center of image)
  const uNorm = (cx - intrinsics.imageWidthPx / 2) / intrinsics.imageWidthPx;
  const vNorm = (cy - intrinsics.imageHeightPx / 2) / intrinsics.imageHeightPx;

  // Physical sensor offsets in mm
  const sensorX = uNorm * intrinsics.sensorWidthMm;
  const sensorY = vNorm * intrinsics.sensorHeightMm;

  // Camera ray in camera frame (x right, y down, z forward along optical axis)
  const rayCam = [sensorX / intrinsics.focalLengthMm, sensorY / intrinsics.focalLengthMm, 1];

  // Camera orientation:
  // pitch: -90 deg = nadir straight down; 0 deg = horizontal forward
  // Convert pitch relative to nadir: nadirTilt = (90 + cameraPitchDeg) in radians
  const tiltFromNadirRad = ((90 + telemetry.cameraPitchDeg) * Math.PI) / 180;
  const rollRad = (telemetry.cameraRollDeg * Math.PI) / 180;
  const headingRad = (telemetry.headingDeg * Math.PI) / 180;

  // Apply roll around camera z-axis
  const xRoll = rayCam[0] * Math.cos(rollRad) - rayCam[1] * Math.sin(rollRad);
  const yRoll = rayCam[0] * Math.sin(rollRad) + rayCam[1] * Math.cos(rollRad);
  const zRoll = rayCam[2];

  // Camera mounted looking down by default:
  // When tiltFromNadirRad = 0 (pitch = -90), camera z points straight down (-Z_world),
  // camera -y points forward along UAV heading, camera x points right of UAV heading.
  const forwardCam = -yRoll * Math.cos(tiltFromNadirRad) + zRoll * Math.sin(tiltFromNadirRad);
  const downCam = yRoll * Math.sin(tiltFromNadirRad) + zRoll * Math.cos(tiltFromNadirRad);
  const rightCam = xRoll;

  if (downCam <= 0.05) {
    return {
      georeferenced: false,
      method: "ray_above_horizon",
      reasonIfUnavailable:
        "Camera ray does not intersect ground plane (pointing at or above horizon).",
    };
  }

  // Scale ray to hit ground at Z = -altitudeMeters
  const scale = telemetry.altitudeMeters / downCam;
  const groundForwardM = forwardCam * scale;
  const groundRightM = rightCam * scale;

  // Rotate (forward, right) by UAV heading (0 = North, 90 = East) into (East, North) meters
  const eastMeters =
    groundForwardM * Math.sin(headingRad) + groundRightM * Math.cos(headingRad);
  const northMeters =
    groundForwardM * Math.cos(headingRad) - groundRightM * Math.sin(headingRad);

  const metersPerDegLng =
    EARTH_METERS_PER_DEG_LAT * Math.cos((telemetry.latitude * Math.PI) / 180);

  const targetLng = Number(
    (telemetry.longitude + eastMeters / metersPerDegLng).toFixed(7)
  );
  const targetLat = Number(
    (telemetry.latitude + northMeters / EARTH_METERS_PER_DEG_LAT).toFixed(7)
  );

  // Estimate uncertainty based on GNSS error (~2.5m), altitude/GSD, and obliquity
  const gsdMeters =
    (telemetry.altitudeMeters * intrinsics.sensorWidthMm) /
    (intrinsics.focalLengthMm * intrinsics.imageWidthPx);
  const obliquityFactor = 1 / Math.max(0.25, downCam);
  const uncertaintyMeters = Number(
    (2.5 + gsdMeters * 4 * obliquityFactor + Math.abs(tiltFromNadirRad) * 3.5).toFixed(2)
  );

  const aoiCheck = validatePointInTamilNadu(targetLng, targetLat);

  return {
    georeferenced: true,
    coordinates: [targetLng, targetLat],
    method: "pinhole_euler_ray_ground_intersection",
    uncertaintyMeters,
    withinTamilNadu: aoiCheck.withinTamilNadu,
    district: aoiCheck.district,
  };
}

/**
 * Evaluates predicted georeferenced coordinates against independently verified
 * ground-truth GPS coordinates for the 10-metre mean positional error target (Requirement H).
 */
export function evaluateGeoreferencingAccuracy(
  pairs: GroundTruthPair[],
  targetThresholdMeters = 10
): GeoreferencingEvaluationReport {
  if (pairs.length === 0) {
    return {
      sampleCount: 0,
      meanPositionalErrorMeters: 0,
      rmseMeters: 0,
      maxErrorMeters: 0,
      minErrorMeters: 0,
      targetThresholdMeters,
      meetsTarget: false,
      evaluatedAgainstVerifiedGroundTruth: false,
      errors: [],
    };
  }

  const errors = pairs.map((pair) => ({
    id: pair.id,
    label: pair.label,
    errorMeters: calculateDistanceMeters(pair.predicted, pair.groundTruth),
  }));

  const sum = errors.reduce((acc, e) => acc + e.errorMeters, 0);
  const sqSum = errors.reduce((acc, e) => acc + e.errorMeters * e.errorMeters, 0);
  const meanPositionalErrorMeters = Number((sum / errors.length).toFixed(2));
  const rmseMeters = Number(Math.sqrt(sqSum / errors.length).toFixed(2));
  const maxErrorMeters = Number(
    Math.max(...errors.map((e) => e.errorMeters)).toFixed(2)
  );
  const minErrorMeters = Number(
    Math.min(...errors.map((e) => e.errorMeters)).toFixed(2)
  );

  return {
    sampleCount: errors.length,
    meanPositionalErrorMeters,
    rmseMeters,
    maxErrorMeters,
    minErrorMeters,
    targetThresholdMeters,
    meetsTarget: meanPositionalErrorMeters <= targetThresholdMeters,
    evaluatedAgainstVerifiedGroundTruth: true,
    errors,
  };
}
