import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { repository } from "@/lib/database/repository";

const reviewRecommendationSchema = z.object({
  reviewStatus: z.enum(["accepted", "rejected", "amended"]),
  reviewedBy: z.string().min(2).max(120),
  amendmentNotes: z.string().max(1500).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = reviewRecommendationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid recommendation review payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const updated = await repository.reviewRecommendation(
      id,
      parsed.data.reviewStatus,
      parsed.data.reviewedBy,
      parsed.data.amendmentNotes
    );

    if (!updated) {
      return NextResponse.json(
        { error: "Recommendation not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({ recommendation: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Review update failed" },
      { status: 500 }
    );
  }
}
