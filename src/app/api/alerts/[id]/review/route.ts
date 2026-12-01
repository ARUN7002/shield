import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { repository } from "@/lib/database/repository";

const alertReviewSchema = z.object({
  reviewStatus: z.enum([
    "New",
    "Under review",
    "Verified",
    "Rejected",
    "Resolved",
  ]),
  reviewerNotes: z.string().max(1000).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = alertReviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid alert review update", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const updated = await repository.updateAlertReview(
      id,
      parsed.data.reviewStatus,
      parsed.data.reviewerNotes
    );
    if (!updated) {
      return NextResponse.json({ error: "Alert not found" }, { status: 404 });
    }

    return NextResponse.json({ alert: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update alert" },
      { status: 500 }
    );
  }
}
