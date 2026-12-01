import { NextRequest, NextResponse } from "next/server";
import { runFloodSegmentationAdapter } from "@/analysis/flood/flood-adapter";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const result = await runFloodSegmentationAdapter(body);
    const statusCode =
      result.status === "VALIDATION_ERROR"
        ? 400
        : result.status === "UNAVAILABLE"
          ? 503
          : 200;
    return NextResponse.json(result, { status: statusCode });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Flood analysis failed" },
      { status: 500 }
    );
  }
}
