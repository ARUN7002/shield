import { NextRequest, NextResponse } from "next/server";
import { parseMavlinkTelemetrySnapshot } from "@/lib/integrations/mavlink";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const result = parseMavlinkTelemetrySnapshot(body);
    if (!result.valid) {
      return NextResponse.json(
        { error: "Invalid MAVLink telemetry snapshot", details: result.error },
        { status: 400 }
      );
    }

    if (!result.withinTamilNadu) {
      return NextResponse.json(
        {
          accepted: false,
          withinTamilNadu: false,
          error: result.error,
        },
        { status: 422 }
      );
    }

    return NextResponse.json({
      accepted: true,
      withinTamilNadu: true,
      district: result.district,
      telemetry: result.telemetry,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Telemetry ingest failed" },
      { status: 500 }
    );
  }
}
