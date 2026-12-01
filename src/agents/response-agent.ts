import { generateOperationalBrief } from "@/agents/llm-explainer";
import { calculateDeterministicRiskScore } from "@/agents/risk-scoring";
import type { WorkflowStateType } from "@/agents/state";
import { calculateDistanceKm } from "@/lib/geospatial/tamil-nadu-aoi";
import { repository } from "@/lib/database/repository";
import type { IncidentRecord, ResponseRecommendation } from "@/types";

/**
 * Agent 6 — Risk Prioritisation Agent
 * Agent 7 — Emergency Response Planning Agent
 * Agent 8 — Human Review Gate (enforces pending_review & autoDispatchProhibited: true)
 */
export async function riskAndResponseNode(
  state: WorkflowStateType
): Promise<Partial<WorkflowStateType>> {
  const incidents: IncidentRecord[] = [];
  const recommendations: ResponseRecommendation[] = [];

  for (const zone of state.spatialZones) {
    const obsAgeHours = Math.max(
      0,
      (Date.now() - Date.parse(zone.observationTimestamp)) / (1000 * 60 * 60)
    );
    const nearestHospitalDist = zone.nearestHospitals[0]?.distanceKm ?? 10;
    const anyBlockedOrUncertain =
      zone.roadAssessments.length === 0 ||
      zone.roadAssessments.some((r) => r.roadStatus !== "verified_passable");

    const scoreExplanation = calculateDeterministicRiskScore({
      floodAreaSqKm: zone.floodAreaSqKm,
      depthMeasured: zone.depthMeasured,
      estimatedDepthMeters: zone.estimatedDepthMeters,
      personDetectionsRequiringVerification: zone.personDetections,
      vehicleDetections: zone.vehicleDetections,
      maxDamageClass: zone.maxDamageClass,
      nearestHospitalDistanceKm: nearestHospitalDist,
      allCandidateRoadsBlockedOrUncertain: anyBlockedOrUncertain,
      observationAgeHours: Number.isFinite(obsAgeHours) ? obsAgeHours : 24,
      avgConfidence: zone.avgConfidence,
    });

    const incidentId = `inc-${zone.zoneId}`;
    incidents.push({
      id: incidentId,
      eventId: state.eventId,
      title: `${zone.locality} Flood & Hazard Sector`,
      category:
        zone.personDetections > 0
          ? "stranded_detection"
          : zone.maxDamageClass === "major-damage" ||
              zone.maxDamageClass === "destroyed"
            ? "structural_damage"
            : "flood_inundation",
      district: zone.district,
      locality: zone.locality,
      severity: scoreExplanation.severity,
      priorityScore: scoreExplanation.totalScore,
      scoreExplanation,
      geometry: { type: "Point", coordinates: zone.center },
      status: "open",
      firstObservedAt: zone.observationTimestamp,
      lastObservedAt: zone.observationTimestamp,
    });

    const recommendedFacilities = [
      ...zone.nearestHospitals.slice(0, 2).map((h) => ({
        id: h.id,
        name: h.name,
        type: "hospital" as const,
        distanceKm: h.distanceKm,
        coordinates: h.coordinates,
      })),
      ...zone.nearestShelters.slice(0, 2).map((s) => ({
        id: s.id,
        name: s.name,
        type: "shelter" as const,
        distanceKm: s.distanceKm,
        coordinates: s.coordinates,
      })),
    ];

    const candidateRoutes = recommendedFacilities.slice(0, 2).map((fac) => {
      const conflicts = zone.roadAssessments
        .filter((r) => r.roadStatus === "hazard_conflict")
        .map((r) => `${r.roadName}: ${r.reason}`);
      const roadStatus =
        conflicts.length > 0
          ? ("hazard_conflict" as const)
          : zone.roadAssessments.some((r) => r.roadStatus === "verified_passable")
            ? ("verified_passable" as const)
            : ("uncertain_unverified" as const);

      return {
        routeName: `Corridor: ${zone.locality} -> ${fac.name}`,
        fromName: zone.locality,
        toName: fac.name,
        distanceKm: calculateDistanceKm(zone.center, fac.coordinates),
        roadStatus,
        conflicts,
      };
    });

    const hasUnverifiedRoute = candidateRoutes.some(
      (r) => r.roadStatus !== "verified_passable"
    );

    const suggestedResources: ResponseRecommendation["suggestedResources"] = [
      {
        resourceType: "Inflatable Rescue Boats (IRB) & Swift-Water Team",
        quantity: scoreExplanation.totalScore >= 65 ? 3 : 1,
        rationale: `Mapped flood extent ${zone.floodAreaSqKm.toFixed(2)} sq km in ${zone.locality}.`,
      },
      {
        resourceType: "Field Verification & Drone Recon Unit",
        quantity: 1,
        rationale:
          zone.personDetections > 0
            ? `${zone.personDetections} unverified person detection(s) require ground confirmation.`
            : "Confirm road passability and water depth before heavy vehicle deployment.",
      },
    ];

    if (
      zone.maxDamageClass === "major-damage" ||
      zone.maxDamageClass === "destroyed"
    ) {
      suggestedResources.push({
        resourceType: "Structural Safety & PWD Assessment Team",
        quantity: 1,
        rationale: `Damage assessment flagged '${zone.maxDamageClass}' requiring engineering inspection.`,
      });
    }

    recommendations.push({
      id: `rec-${zone.zoneId}`,
      eventId: state.eventId,
      incidentId,
      targetArea: zone.locality,
      district: zone.district,
      priorityScore: scoreExplanation.totalScore,
      priorityBreakdown: scoreExplanation,
      recommendedFacilities,
      candidateRoutes,
      routeUncertaintyWarning: hasUnverifiedRoute
        ? "CAUTION: One or more candidate routes intersect mapped flood zones or lack live field passability verification. Route accessibility is UNCERTAIN until verified."
        : "Route clear in current flood layer; confirm local traffic control.",
      suggestedResources,
      explanation: `Priority ${scoreExplanation.totalScore}/100 (${scoreExplanation.severity.toUpperCase()}): ${zone.floodAreaSqKm.toFixed(2)} sq km flooded, ${zone.personDetections} person detection(s) requiring verification, damage class '${zone.maxDamageClass}'. Nearest hospital: ${zone.nearestHospitals[0]?.name ?? "N/A"} (${nearestHospitalDist} km).`,
      evidenceRefs: zone.evidenceRefs,
      modelConfidence: zone.avgConfidence,
      sourceTimestamp: zone.observationTimestamp,
      reviewStatus: "pending_review",
      autoDispatchProhibited: true,
    });
  }

  // Sort highest priority first
  incidents.sort((a, b) => b.priorityScore - a.priorityScore);
  recommendations.sort((a, b) => b.priorityScore - a.priorityScore);

  await repository.setIncidentsForEvent(state.eventId, incidents);
  await repository.saveRecommendationsForEvent(state.eventId, recommendations);

  const totalFloodSqKm = state.floodPolygons.reduce(
    (sum, p) => sum + p.areaSqKm,
    0
  );

  const briefResult = state.event
    ? await generateOperationalBrief({
        event: state.event,
        recommendations,
        totalFloodSqKm,
        detectionCount: state.detections.length,
        damageCount: state.damageAssessments.length,
      })
    : { brief: "", usedLlm: false };

  return {
    incidents,
    recommendations,
    executiveBrief: briefResult.brief,
    traceLog: [
      `[Agent 6-8: Risk, Response & HumanReviewGate] Generated ${recommendations.length} explainable recommendations (autoDispatchProhibited=true, LLM=${briefResult.usedLlm ? briefResult.model : "deterministic-only"}).`,
    ],
  };
}
