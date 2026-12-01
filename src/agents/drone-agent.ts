import { repository } from "@/lib/database/repository";
import { validatePointInTamilNadu } from "@/lib/geospatial/tamil-nadu-aoi";
import type { WorkflowStateType } from "@/agents/state";

/**
 * Agent 3 — UAV Vision Agent
 * Collects stored/uploaded UAV detections, filters out detections outside Tamil Nadu AOI,
 * and ensures pixel-only detections without telemetry are never promoted to GPS coordinates.
 */
export async function uavVisionNode(
  state: WorkflowStateType
): Promise<Partial<WorkflowStateType>> {
  const allDetections = await repository.listDetections(state.eventId);

  const validDetections = allDetections.filter((det) => {
    if (det.georeferenced && det.coordinates) {
      const check = validatePointInTamilNadu(
        det.coordinates[0],
        det.coordinates[1]
      );
      if (!check.withinTamilNadu) return false;
      if (
        state.districtFilter !== "All" &&
        check.district?.toLowerCase() !== state.districtFilter.toLowerCase()
      ) {
        return false;
      }
    }
    return true;
  });

  const georefCount = validDetections.filter((d) => d.georeferenced).length;

  return {
    detections: validDetections,
    traceLog: [
      `[Agent 3: UAVVision] ValidDetections=${validDetections.length} (${georefCount} georeferenced to EPSG:4326, ${validDetections.length - georefCount} pixel-only)`,
    ],
  };
}
