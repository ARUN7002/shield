import { NextResponse } from "next/server";
import { collectAllSourceHealth } from "@/lib/integrations/health";
import { getCredentialReadiness } from "@/lib/validation/env";

export async function GET() {
  const [sources, readiness] = await Promise.all([
    collectAllSourceHealth(),
    Promise.resolve(getCredentialReadiness()),
  ]);

  return NextResponse.json({
    ok: true,
    timestamp: new Date().toISOString(),
    region: "Tamil Nadu, India (EPSG:4326)",
    readiness,
    sources,
  });
}
