import { runBuildingDamageAssessmentAdapter } from "@/analysis/damage/damage-adapter";
import { repository } from "@/lib/database/repository";
import type { WorkflowStateType } from "@/agents/state";

/**
 * Agent 4 — Damage Assessment Agent
 * Retrieves or invokes pre/post building damage classifications, preserving uncertainty reasons and evidence refs.
 */
export async function damageAssessmentNode(
  state: WorkflowStateType
): Promise<Partial<WorkflowStateType>> {
  let assessments = await repository.listDamageAssessments(state.eventId);

  if (assessments.length === 0) {
    const adapterRes = await runBuildingDamageAssessmentAdapter({
      eventId: state.eventId,
      postEvidenceRef: state.satelliteProducts[0]?.productId ?? "post-event-ref",
      useDemoSample: state.useDemoSample,
    });
    assessments = adapterRes.assessments;
  }

  const filtered =
    state.districtFilter === "All"
      ? assessments
      : assessments.filter(
          (a) => a.district.toLowerCase() === state.districtFilter.toLowerCase()
        );

  return {
    damageAssessments: filtered,
    traceLog: [
      `[Agent 4: DamageAssessment] StructuresAssessed=${filtered.length} | MajorOrDestroyed=${filtered.filter((a) => a.damageClass === "major-damage" || a.damageClass === "destroyed").length}`,
    ],
  };
}
