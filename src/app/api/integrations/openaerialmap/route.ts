import { NextRequest, NextResponse } from "next/server";
import { searchOpenAerialMap } from "@/lib/integrations/openaerialmap";

export async function GET(request: NextRequest) {
  const district = request.nextUrl.searchParams.get("district") ?? undefined;
  const result = await searchOpenAerialMap(district);
  return NextResponse.json(result);
}
