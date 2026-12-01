import { z } from "zod";

export const wgs84PositionSchema = z
  .tuple([
    z.number().min(-180).max(180),
    z.number().min(-90).max(90),
  ])
  .or(
    z.tuple([
      z.number().min(-180).max(180),
      z.number().min(-90).max(90),
      z.number(),
    ])
  );

export const linearRingSchema = z.array(wgs84PositionSchema).min(4);

export const geoJsonPointSchema = z.object({
  type: z.literal("Point"),
  coordinates: wgs84PositionSchema,
});

export const geoJsonPolygonSchema = z.object({
  type: z.literal("Polygon"),
  coordinates: z.array(linearRingSchema).min(1),
});

export const geoJsonMultiPolygonSchema = z.object({
  type: z.literal("MultiPolygon"),
  coordinates: z.array(z.array(linearRingSchema).min(1)).min(1),
});

export const geoJsonPolygonOrMultiPolygonSchema = z.discriminatedUnion("type", [
  geoJsonPolygonSchema,
  geoJsonMultiPolygonSchema,
]);
