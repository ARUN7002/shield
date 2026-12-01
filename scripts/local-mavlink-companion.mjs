#!/usr/bin/env node
/**
 * Optional Local MAVLink / Drone Ground-Station Ingestion Companion (TN-DIN)
 * Runs on an operator laptop or edge computer — NEVER on Vercel serverless functions.
 * Reads telemetry JSON (or connects to a local MAVSDK proxy) and posts discrete
 * Tamil Nadu-validated telemetry snapshots to /api/drones/telemetry.
 *
 * Usage:
 *   TN_DIN_API_URL=http://localhost:3000 node scripts/local-mavlink-companion.mjs --dry-run
 */

const apiUrl = process.env.TN_DIN_API_URL || "http://localhost:3000";
const dryRun = process.argv.includes("--dry-run");

async function pushTelemetrySnapshot(snapshot) {
  if (dryRun) {
    console.log("[DRY-RUN] Telemetry snapshot prepared:", JSON.stringify(snapshot));
    return;
  }

  const res = await fetch(`${apiUrl}/api/drones/telemetry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(snapshot),
  });
  const body = await res.json();
  console.log(`[HTTP ${res.status}]`, body);
}

const sampleLocalSnapshot = {
  systemId: 1,
  latitude: 12.9718,
  longitude: 80.2215,
  relativeAltitudeMeters: 85,
  headingDeg: 22,
  gimbalPitchDeg: -85,
  gimbalRollDeg: 0,
  flightTimestamp: new Date().toISOString(),
  batteryRemainingPct: 74,
};

pushTelemetrySnapshot(sampleLocalSnapshot).catch((err) => {
  console.error("Companion telemetry push failed:", err.message);
  process.exit(1);
});
