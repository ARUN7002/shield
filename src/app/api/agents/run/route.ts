import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runDisasterAssessmentWorkflow } from "@/agents/graph";

const runWorkflowSchema = z.object({
  eventId: z.string().min(1),
  districtFilter: z.string().default("All"),
  useDemoSample: z.boolean().default(true),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = runWorkflowSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid agent workflow payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await runDisasterAssessmentWorkflow(parsed.data);
    return NextResponse.json({
      ok: true,
      event: result.event,
      incidents: result.incidents,
      recommendations: result.recommendations,
      executiveBrief: result.executiveBrief,
      changeComparison: result.changeComparison,
      traceLog: result.traceLog,
      autoDispatchProhibited: true,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Agent workflow execution failed" },
      { status: 500 }
    );
  }
}
