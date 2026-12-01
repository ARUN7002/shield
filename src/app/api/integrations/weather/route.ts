import { NextRequest, NextResponse } from "next/server";
import { repository } from "@/lib/database/repository";
import { fetchImdTamilNaduWeather } from "@/lib/integrations/imd";
import { fetchOpenMeteoDistrictWeather } from "@/lib/integrations/open-meteo";

export async function GET(request: NextRequest) {
  const district = request.nextUrl.searchParams.get("district") ?? undefined;
  const includeOpenMeteo =
    request.nextUrl.searchParams.get("includeOpenMeteo") === "true";

  const [imd, storedHistorical, openMeteo] = await Promise.all([
    fetchImdTamilNaduWeather(district),
    repository.listWeather(district),
    includeOpenMeteo
      ? fetchOpenMeteoDistrictWeather(district === "All" ? "Chennai" : district)
      : Promise.resolve(null),
  ]);

  return NextResponse.json({
    liveStatus: imd.status,
    message: imd.message,
    checkedAt: imd.checkedAt,
    liveObservations: imd.observations,
    historicalReferenceObservations: storedHistorical,
    optionalOpenMeteoForecast: openMeteo,
  });
}
