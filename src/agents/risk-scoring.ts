import type {
  DamageClass,
  RiskScoreExplanation,
  SeverityLevel,
} from "@/types";

export interface RiskScoringInput {
  floodAreaSqKm: number;
  depthMeasured: boolean;
  estimatedDepthMeters: number | null;
  personDetectionsRequiringVerification: number;
  vehicleDetections: number;
  maxDamageClass: DamageClass;
  nearestHospitalDistanceKm: number;
  allCandidateRoadsBlockedOrUncertain: boolean;
  observationAgeHours: number;
  avgConfidence: number;
}

const DAMAGE_WEIGHT_SCORE: Record<DamageClass, number> = {
  "no-damage": 0,
  "minor-damage": 6,
  "major-damage": 14,
  destroyed: 20,
  unclassified: 4,
};

/**
 * Deterministic, transparent Risk Prioritisation Scoring Model (0–100).
 * Every score is accompanied by explicit factor contributions and caveats.
 * Object detections NEVER assert entrapment or injury.
 */
export function calculateDeterministicRiskScore(
  input: RiskScoringInput
): RiskScoreExplanation {
  const factors: RiskScoreExplanation["factors"] = [];
  const caveats: string[] = [];

  // 1. Flood Extent (max 25 pts)
  const floodExtentPts = Math.min(25, Number((input.floodAreaSqKm * 1.4).toFixed(2)));
  factors.push({
    factor: "Mapped Flood Extent",
    weight: 25,
    rawValue: `${input.floodAreaSqKm.toFixed(2)} sq km`,
    contribution: floodExtentPts,
    rationale: "Larger contiguous inundation footprint increases exposed area.",
  });

  // 2. Measured Flood Depth (max 10 pts)
  const depthPts =
    input.depthMeasured && input.estimatedDepthMeters !== null
      ? Math.min(10, Number((input.estimatedDepthMeters * 5).toFixed(2)))
      : 0;
  factors.push({
    factor: "Flood Depth Measurement",
    weight: 10,
    rawValue:
      input.depthMeasured && input.estimatedDepthMeters !== null
        ? `${input.estimatedDepthMeters.toFixed(2)} m`
        : "Not directly measured",
    contribution: depthPts,
    rationale: input.depthMeasured
      ? "Direct water-depth gauge or DEM estimate available."
      : "SAR backscatter maps extent only; depth is unmeasured and scored 0.",
  });
  if (!input.depthMeasured) {
    caveats.push(
      "Flood depth was not directly measured; vertical inundation depth requires gauge or field verification."
    );
  }

  // 3. People Detections Requiring Verification (max 20 pts)
  const personPts = Math.min(
    20,
    input.personDetectionsRequiringVerification * 8
  );
  factors.push({
    factor: "UAV Person Detections (Unverified Presence)",
    weight: 20,
    rawValue: input.personDetectionsRequiringVerification,
    contribution: personPts,
    rationale:
      "Indicates visual presence of people in affected zone requiring ground verification (does not prove entrapment or injury).",
  });
  if (input.personDetectionsRequiringVerification > 0) {
    caveats.push(
      "UAV person detection indicates presence only — not proof of entrapment, injury, or medical status."
    );
  }

  // 4. Building / Infrastructure Damage Class (max 20 pts)
  const damagePts = DAMAGE_WEIGHT_SCORE[input.maxDamageClass];
  factors.push({
    factor: "Structural Damage Assessment",
    weight: 20,
    rawValue: input.maxDamageClass,
    contribution: damagePts,
    rationale: `Highest assessed structural damage class in zone is '${input.maxDamageClass}'.`,
  });

  // 5. Emergency Access & Hospital Proximity (max 15 pts)
  const distancePts = Math.min(8, Number((input.nearestHospitalDistanceKm * 0.8).toFixed(2)));
  const roadPts = input.allCandidateRoadsBlockedOrUncertain ? 7 : 0;
  const accessPts = Number((distancePts + roadPts).toFixed(2));
  factors.push({
    factor: "Facility Distance & Route Uncertainty",
    weight: 15,
    rawValue: `${input.nearestHospitalDistanceKm.toFixed(1)} km | Roads ${input.allCandidateRoadsBlockedOrUncertain ? "conflict/uncertain" : "clear"}`,
    contribution: accessPts,
    rationale:
      "Greater distance to emergency medical facilities and flooded/unverified roads increase response complexity.",
  });
  if (input.allCandidateRoadsBlockedOrUncertain) {
    caveats.push(
      "Candidate routes intersect hazard zones or lack verified field passability status."
    );
  }

  // 6. Observation Freshness & Model Confidence (max 10 pts)
  const freshnessFactor =
    input.observationAgeHours <= 6
      ? 1
      : input.observationAgeHours <= 24
        ? 0.7
        : 0.4;
  const confidencePts = Number((input.avgConfidence * 10 * freshnessFactor).toFixed(2));
  factors.push({
    factor: "Observation Confidence & Freshness",
    weight: 10,
    rawValue: `${(input.avgConfidence * 100).toFixed(0)}% conf | ${input.observationAgeHours.toFixed(1)}h age`,
    contribution: confidencePts,
    rationale:
      "Weights higher-confidence and fresher observations while penalizing older historical data.",
  });

  const rawTotal = factors.reduce((sum, f) => sum + f.contribution, 0);
  const totalScore = Math.min(100, Math.max(0, Number(rawTotal.toFixed(1))));

  let severity: SeverityLevel = "low";
  if (totalScore >= 70) severity = "critical";
  else if (totalScore >= 50) severity = "high";
  else if (totalScore >= 30) severity = "moderate";

  return {
    totalScore,
    severity,
    factors,
    caveats,
  };
}
