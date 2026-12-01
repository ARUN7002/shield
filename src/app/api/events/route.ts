import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { findTamilNaduDistrict } from "../../../../config/tamil-nadu";
import { repository } from "@/lib/database/repository";

const createEventSchema = z.object({
  title: z.string().min(3).max(160),
  disasterType: z
    .enum([
      "flood",
      "cyclone",
      "heavy_rainfall",
      "urban_inundation",
      "infrastructure_damage",
      "landslide",
    ])
    .default("flood"),
  mode: z.enum(["HISTORICAL", "RECENT", "LIVE", "DEMO"]).default("RECENT"),
  district: z.string().min(2),
  aoiName: z.string().min(2).max(160),
  severity: z.enum(["low", "moderate", "high", "critical"]).default("high"),
  startedAt: z.string().datetime().optional(),
  summary: z.string().max(1000).default(""),
});

export async function GET(request: NextRequest) {
  const district = request.nextUrl.searchParams.get("district") ?? undefined;
  const events = await repository.listEvents(district);
  return NextResponse.json({ events });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = createEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid event payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const districtObj = findTamilNaduDistrict(parsed.data.district);
    if (!districtObj) {
      return NextResponse.json(
        {
          error: `District '${parsed.data.district}' is not a valid Tamil Nadu district. Events are restricted to Tamil Nadu AOI.`,
        },
        { status: 400 }
      );
    }

    const codeSuffix = Date.now().toString().slice(-5);
    const created = await repository.createEvent({
      eventCode: `TN-${districtObj.code.replace("TN-", "")}-${codeSuffix}`,
      title: parsed.data.title,
      disasterType: parsed.data.disasterType,
      mode: parsed.data.mode,
      district: districtObj.name,
      aoiName: parsed.data.aoiName,
      status: "active",
      severity: parsed.data.severity,
      startedAt: parsed.data.startedAt ?? new Date().toISOString(),
      endedAt: null,
      bbox: districtObj.bbox,
      summary:
        parsed.data.summary ||
        `${parsed.data.disasterType} assessment event in ${districtObj.name} district, Tamil Nadu.`,
      metadata: { createdViaApi: true },
    });

    return NextResponse.json({ event: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create event" },
      { status: 500 }
    );
  }
}
