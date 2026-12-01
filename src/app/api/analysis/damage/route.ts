import { NextRequest, NextResponse } from "next/server";
import { runBuildingDamageAssessmentAdapter } from "@/analysis/damage/damage-adapter";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const result = await runBuildingDamageAssessmentAdapter(body);
    const statusCode = result.status === "VALIDATION_ERROR" ? 400 : 200;
    return NextResponse.json(result, { status: statusCode });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Damage assessment failed" },
      { status: 500 }
    );
  }
}
