import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { TAMIL_NADU_BBOX, findTamilNaduDistrict } from "../../../../../config/tamil-nadu";
import { repository } from "@/lib/database/repository";
import { getBhuvanDocumentedLayers } from "@/lib/integrations/bhuvan";
import { searchCopernicusCatalogue } from "@/lib/integrations/copernicus";
import { searchMosdacWeatherProducts } from "@/lib/integrations/mosdac";
import { getVedasTemporalLayers } from "@/lib/integrations/vedas";

const satelliteSearchSchema = z.object({
  mission: z.enum(["sentinel-1-grd", "sentinel-2-l2a"]).default("sentinel-1-grd"),
  district: z.string().optional(),
  startDate: z.string().min(10),
  endDate: z.string().min(10),
  maxCloudCoverPct: z.number().min(0).max(100).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = satelliteSearchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid satellite search parameters", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const districtObj = parsed.data.district
      ? findTamilNaduDistrict(parsed.data.district)
      : null;
    const bbox = districtObj ? districtObj.bbox : TAMIL_NADU_BBOX;

    const [copernicus, mosdac] = await Promise.all([
      searchCopernicusCatalogue(parsed.data),
      searchMosdacWeatherProducts({
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
      }),
    ]);

    if (copernicus.products.length > 0) {
      await repository.addSatelliteProducts(copernicus.products);
    }

    const vedas = getVedasTemporalLayers(bbox);
    const bhuvanLayers = getBhuvanDocumentedLayers();

    return NextResponse.json({
      copernicus,
      vedas,
      bhuvanLayers,
      mosdac,
      storedReferenceProducts: await repository.listSatelliteProducts(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Satellite search failed" },
      { status: 500 }
    );
  }
}
