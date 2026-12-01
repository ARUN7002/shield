import { GoogleGenAI } from "@google/genai";
import { getServerEnv } from "@/lib/validation/env";
import type { DisasterEvent, ResponseRecommendation } from "@/types";

/**
 * Optional server-side Gemini adapter for summarizing deterministic findings.
 * Strictly prohibits inventing coordinates, measurements, or weather warnings.
 * When GEMINI_API_KEY is missing, generates a clean deterministic summary.
 */
export async function generateOperationalBrief(params: {
  event: DisasterEvent;
  recommendations: ResponseRecommendation[];
  totalFloodSqKm: number;
  detectionCount: number;
  damageCount: number;
}): Promise<{ brief: string; usedLlm: boolean; model?: string }> {
  const deterministicBrief = [
    `Operational Brief (${params.event.mode} Mode): ${params.event.title} [${params.event.district}].`,
    `Mapped flood footprint: ${params.totalFloodSqKm.toFixed(2)} sq km; UAV detections: ${params.detectionCount}; damage assessments: ${params.damageCount}.`,
    params.recommendations.length > 0
      ? `Top priority sector: ${params.recommendations[0].targetArea} (${params.recommendations[0].priorityScore.toFixed(1)}/100). All recommendations require human review; no automatic dispatch is enabled.`
      : "No hazard zones generated for this event.",
  ].join(" ");

  const env = getServerEnv();
  if (!env.GEMINI_API_KEY) {
    return { brief: deterministicBrief, usedLlm: false };
  }

  try {
    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    const structuredFacts = {
      eventTitle: params.event.title,
      mode: params.event.mode,
      district: params.event.district,
      totalFloodSqKm: params.totalFloodSqKm,
      detectionCount: params.detectionCount,
      damageCount: params.damageCount,
      recommendations: params.recommendations.map((r) => ({
        targetArea: r.targetArea,
        district: r.district,
        priorityScore: r.priorityScore,
        nearestFacilities: r.recommendedFacilities.map((f) => `${f.name} (${f.distanceKm} km)`),
        routeUncertaintyWarning: r.routeUncertaintyWarning,
      })),
    };

    const response = await ai.models.generateContent({
      model: env.GEMINI_MODEL,
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `You are an emergency operations summarizer for Tamil Nadu (TN-DIN). Summarize ONLY the verified JSON facts below in 3 concise sentences. Do NOT invent coordinates, numbers, casualties, entrapment claims, or weather warnings. Always state that human review is required before dispatch.\n\nFACTS:\n${JSON.stringify(structuredFacts)}`,
            },
          ],
        },
      ],
    });

    const text = response.text?.trim();
    if (!text) {
      return { brief: deterministicBrief, usedLlm: false };
    }

    return { brief: text, usedLlm: true, model: env.GEMINI_MODEL };
  } catch {
    return { brief: deterministicBrief, usedLlm: false };
  }
}
