import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { evaluateGeoreferencingAccuracy } from "@/analysis/georeferencing";

const evalRequestSchema = z.object({
  targetThresholdMeters: z.number().positive().default(10),
  pairs: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().optional(),
        predicted: z.tuple([z.number(), z.number()]),
        groundTruth: z.tuple([z.number(), z.number()]),
      })
    )
    .min(1),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = evalRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid ground-truth evaluation payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const report = evaluateGeoreferencingAccuracy(
      parsed.data.pairs,
      parsed.data.targetThresholdMeters
    );
    return NextResponse.json({ report });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Georeference evaluation failed" },
      { status: 500 }
    );
  }
}
