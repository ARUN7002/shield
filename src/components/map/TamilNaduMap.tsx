"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import { Eye, EyeOff, Layers, MapPin, Search, X } from "lucide-react";
import type { Feature, FeatureCollection, Geometry, Polygon } from "geojson";
import {
  FALLBACK_VECTOR_CANVAS_STYLE,
  getActiveBasemapConfig,
} from "@/config/basemap";
import type {
  DamageAssessmentRecord,
  DetectionRecord,
  FloodPolygonFeature,
  GeoFacility,
  SatelliteProduct,
  TamilNaduDistrict,
} from "@/types";

export interface MapLayerVisibility {
  districts: boolean;
  satellite: boolean;
  flood: boolean;
  detections: boolean;
  damage: boolean;
  roads: boolean;
  hospitals: boolean;
  shelters: boolean;
}

interface SelectedFeatureInfo {
  title: string;
  category: string;
  properties: Record<string, unknown>;
}

const DEFAULT_VISIBILITY: MapLayerVisibility = {
  districts: true,
  satellite: false,
  flood: true,
  detections: true,
  damage: true,
  roads: true,
  hospitals: true,
  shelters: true,
};

export function TamilNaduMap({
  tamilNaduBoundary,
  districts,
  selectedDistrict,
  floodPolygons,
  facilities,
  detections,
  damageAssessments,
  satelliteProducts,
  compact = false,
}: {
  tamilNaduBoundary: Polygon;
  districts: TamilNaduDistrict[];
  selectedDistrict: string;
  floodPolygons: FloodPolygonFeature[];
  facilities: GeoFacility[];
  detections: DetectionRecord[];
  damageAssessments: DamageAssessmentRecord[];
  satelliteProducts: SatelliteProduct[];
  compact?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [visibility, setVisibility] =
    useState<MapLayerVisibility>(DEFAULT_VISIBILITY);
  const [floodOpacity, setFloodOpacity] = useState<number>(0.55);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedFeature, setSelectedFeature] =
    useState<SelectedFeatureInfo | null>(null);

  const geoCollections = useMemo(() => {
    const tnBoundaryFc: FeatureCollection<Geometry> = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: tamilNaduBoundary,
          properties: { name: "Tamil Nadu State AOI" },
        },
      ],
    };

    const districtsFc: FeatureCollection<Geometry> = {
      type: "FeatureCollection",
      features: districts.map((d) => ({
        type: "Feature",
        geometry: d.polygon,
        properties: { name: d.name, code: d.code, floodProneness: d.floodProneness },
      })),
    };

    const satelliteFc: FeatureCollection<Geometry> = {
      type: "FeatureCollection",
      features: satelliteProducts.map((s) => ({
        type: "Feature",
        geometry: s.footprint,
        properties: {
          title: `${s.mission} (${s.productId})`,
          provider: s.provider,
          acquisitionTimestamp: s.acquisitionTimestamp,
          provenanceMode: s.provenanceMode,
        },
      })),
    };

    const floodFc: FeatureCollection<Geometry> = {
      type: "FeatureCollection",
      features: floodPolygons.map((f) => ({
        type: "Feature",
        id: f.id,
        geometry: f.geometry,
        properties: {
          id: f.id,
          title: f.locality,
          district: f.district,
          areaSqKm: f.areaSqKm,
          confidence: f.confidence,
          source: f.source,
          acquisitionTimestamp: f.acquisitionTimestamp,
          provenanceMode: f.provenanceMode,
        },
      })),
    };

    const detectionsFc: FeatureCollection<Geometry> = {
      type: "FeatureCollection",
      features: detections
        .filter((d) => d.georeferenced && d.coordinates)
        .map((d) => ({
          type: "Feature",
          id: d.id,
          geometry: { type: "Point", coordinates: d.coordinates! },
          properties: {
            id: d.id,
            title: `UAV ${d.objectClass} (${Math.round(d.confidence * 100)}%)`,
            objectClass: d.objectClass,
            confidence: d.confidence,
            uncertaintyMeters: d.uncertaintyMeters,
            district: d.district,
            detectedAt: d.detectedAt,
            provenanceMode: d.provenanceMode,
          },
        })),
    };

    const damageFc: FeatureCollection<Geometry> = {
      type: "FeatureCollection",
      features: damageAssessments.map((d) => ({
        type: "Feature",
        id: d.id,
        geometry: d.footprint,
        properties: {
          id: d.id,
          title: d.buildingRef ?? "Assessed Structure",
          damageClass: d.damageClass,
          confidence: d.confidence,
          district: d.district,
          uncertaintyReason: d.uncertaintyReason,
          assessedAt: d.assessedAt,
        },
      })),
    };

    const roadsFc: FeatureCollection<Geometry> = {
      type: "FeatureCollection",
      features: facilities
        .filter((f) => f.featureType === "road")
        .map((r) => ({
          type: "Feature",
          id: r.id,
          geometry: r.geometry,
          properties: {
            id: r.id,
            title: r.name,
            district: r.district,
            isPassable: r.isPassable,
            passabilityVerified: r.passabilityVerified,
          },
        })),
    };

    const hospitalsFc: FeatureCollection<Geometry> = {
      type: "FeatureCollection",
      features: facilities
        .filter((f) => f.featureType === "hospital")
        .map((h) => ({
          type: "Feature",
          id: h.id,
          geometry: h.geometry,
          properties: {
            id: h.id,
            title: h.name,
            district: h.district,
            locality: h.locality,
            source: h.source,
          },
        })),
    };

    const sheltersFc: FeatureCollection<Geometry> = {
      type: "FeatureCollection",
      features: facilities
        .filter((f) => f.featureType === "shelter")
        .map((s) => ({
          type: "Feature",
          id: s.id,
          geometry: s.geometry,
          properties: {
            id: s.id,
            title: s.name,
            district: s.district,
            locality: s.locality,
            capacity: s.properties?.capacity,
          },
        })),
    };

    return {
      tnBoundaryFc,
      districtsFc,
      satelliteFc,
      floodFc,
      detectionsFc,
      damageFc,
      roadsFc,
      hospitalsFc,
      sheltersFc,
    };
  }, [
    tamilNaduBoundary,
    districts,
    satelliteProducts,
    floodPolygons,
    detections,
    damageAssessments,
    facilities,
  ]);

  const activeBasemap = useMemo(() => getActiveBasemapConfig(), []);
  const [basemapFallbackActive, setBasemapFallbackActive] = useState(false);

  // Initialize MapLibre once using centralized OpenFreeMap vector basemap
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let layersAdded = false;
    const map = new maplibregl.Map({
      container: containerRef.current,
      center: [80.21, 12.98],
      zoom: 10.6,
      attributionControl: false,
      style: activeBasemap.styleUrl,
    });

    map.addControl(new maplibregl.NavigationControl(), "top-right");
    map.addControl(
      new maplibregl.AttributionControl({
        compact: false,
        customAttribution: activeBasemap.attribution,
      }),
      "bottom-right"
    );

    const addOperationalLayers = () => {
      if (layersAdded || map.getSource("tn-boundary")) return;
      layersAdded = true;

      map.addSource("tn-boundary", { type: "geojson", data: geoCollections.tnBoundaryFc });
      map.addLayer({
        id: "tn-boundary-line",
        type: "line",
        source: "tn-boundary",
        paint: { "line-color": "#38bdf8", "line-width": 2, "line-dasharray": [3, 2] },
      });

      map.addSource("tn-districts", { type: "geojson", data: geoCollections.districtsFc });
      map.addLayer({
        id: "tn-districts-line",
        type: "line",
        source: "tn-districts",
        paint: { "line-color": "#475569", "line-width": 1 },
      });

      map.addSource("satellite-footprints", {
        type: "geojson",
        data: geoCollections.satelliteFc,
      });
      map.addLayer({
        id: "satellite-fill",
        type: "fill",
        source: "satellite-footprints",
        layout: { visibility: "none" },
        paint: { "fill-color": "#a855f7", "fill-opacity": 0.12 },
      });
      map.addLayer({
        id: "satellite-line",
        type: "line",
        source: "satellite-footprints",
        layout: { visibility: "none" },
        paint: { "line-color": "#c084fc", "line-width": 1.5 },
      });

      map.addSource("flood-extents", { type: "geojson", data: geoCollections.floodFc });
      map.addLayer({
        id: "flood-fill",
        type: "fill",
        source: "flood-extents",
        paint: { "fill-color": "#0ea5e9", "fill-opacity": floodOpacity },
      });
      map.addLayer({
        id: "flood-line",
        type: "line",
        source: "flood-extents",
        paint: { "line-color": "#38bdf8", "line-width": 2 },
      });

      map.addSource("roads-network", { type: "geojson", data: geoCollections.roadsFc });
      map.addLayer({
        id: "roads-line",
        type: "line",
        source: "roads-network",
        paint: {
          "line-color": [
            "case",
            ["==", ["get", "isPassable"], false],
            "#ef4444",
            ["==", ["get", "isPassable"], true],
            "#22c55e",
            "#f59e0b",
          ],
          "line-width": 3,
        },
      });

      map.addSource("damage-footprints", { type: "geojson", data: geoCollections.damageFc });
      map.addLayer({
        id: "damage-fill",
        type: "fill",
        source: "damage-footprints",
        paint: { "fill-color": "#f97316", "fill-opacity": 0.6 },
      });
      map.addLayer({
        id: "damage-line",
        type: "line",
        source: "damage-footprints",
        paint: { "line-color": "#fb923c", "line-width": 2 },
      });

      map.addSource("hospitals-pts", { type: "geojson", data: geoCollections.hospitalsFc });
      map.addLayer({
        id: "hospitals-circle",
        type: "circle",
        source: "hospitals-pts",
        paint: {
          "circle-radius": 7,
          "circle-color": "#10b981",
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      });

      map.addSource("shelters-pts", { type: "geojson", data: geoCollections.sheltersFc });
      map.addLayer({
        id: "shelters-circle",
        type: "circle",
        source: "shelters-pts",
        paint: {
          "circle-radius": 7,
          "circle-color": "#eab308",
          "circle-stroke-width": 2,
          "circle-stroke-color": "#0f172a",
        },
      });

      map.addSource("uav-detections", {
        type: "geojson",
        data: geoCollections.detectionsFc,
      });
      map.addLayer({
        id: "detections-circle",
        type: "circle",
        source: "uav-detections",
        paint: {
          "circle-radius": 8,
          "circle-color": "#ef4444",
          "circle-stroke-width": 2,
          "circle-stroke-color": "#fef08a",
        },
      });

      const interactiveLayers = [
        "flood-fill",
        "detections-circle",
        "damage-fill",
        "hospitals-circle",
        "shelters-circle",
        "roads-line",
      ];

      for (const layerId of interactiveLayers) {
        map.on("click", layerId, (e: maplibregl.MapLayerMouseEvent) => {
          const feat = e.features?.[0] as Feature | undefined;
          if (!feat) return;
          const props = (feat.properties ?? {}) as Record<string, unknown>;
          setSelectedFeature({
            title: String(props.title ?? layerId),
            category: layerId,
            properties: props,
          });
        });
        map.on("mouseenter", layerId, () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", layerId, () => {
          map.getCanvas().style.cursor = "";
        });
      }
      setMapReady(true);
    };

    map.on("load", addOperationalLayers);

    // Replaceable basemap fallback if OpenFreeMap has an outage (no SLA)
    map.on("error", () => {
      if (!layersAdded) {
        setBasemapFallbackActive(true);
        map.setStyle(FALLBACK_VECTOR_CANVAS_STYLE);
        map.once("style.load", addOperationalLayers);
      }
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBasemap.styleUrl, activeBasemap.attribution]);

  // Update GeoJSON sources when data changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    (map.getSource("tn-districts") as maplibregl.GeoJSONSource | undefined)?.setData(
      geoCollections.districtsFc
    );
    (map.getSource("satellite-footprints") as maplibregl.GeoJSONSource | undefined)?.setData(
      geoCollections.satelliteFc
    );
    (map.getSource("flood-extents") as maplibregl.GeoJSONSource | undefined)?.setData(
      geoCollections.floodFc
    );
    (map.getSource("uav-detections") as maplibregl.GeoJSONSource | undefined)?.setData(
      geoCollections.detectionsFc
    );
    (map.getSource("damage-footprints") as maplibregl.GeoJSONSource | undefined)?.setData(
      geoCollections.damageFc
    );
    (map.getSource("roads-network") as maplibregl.GeoJSONSource | undefined)?.setData(
      geoCollections.roadsFc
    );
    (map.getSource("hospitals-pts") as maplibregl.GeoJSONSource | undefined)?.setData(
      geoCollections.hospitalsFc
    );
    (map.getSource("shelters-pts") as maplibregl.GeoJSONSource | undefined)?.setData(
      geoCollections.sheltersFc
    );
  }, [geoCollections, mapReady]);

  // Update layer visibility & opacity
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const setVis = (layerId: string, visible: boolean) => {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
      }
    };

    setVis("tn-districts-line", visibility.districts);
    setVis("satellite-fill", visibility.satellite);
    setVis("satellite-line", visibility.satellite);
    setVis("flood-fill", visibility.flood);
    setVis("flood-line", visibility.flood);
    setVis("detections-circle", visibility.detections);
    setVis("damage-fill", visibility.damage);
    setVis("damage-line", visibility.damage);
    setVis("roads-line", visibility.roads);
    setVis("hospitals-circle", visibility.hospitals);
    setVis("shelters-circle", visibility.shelters);

    if (map.getLayer("flood-fill")) {
      map.setPaintProperty("flood-fill", "fill-opacity", floodOpacity);
    }
  }, [visibility, floodOpacity, mapReady]);

  // Fly to selected district
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (selectedDistrict === "All") {
      map.flyTo({ center: [78.65, 10.8], zoom: 6.4, duration: 800 });
      return;
    }
    const found = districts.find(
      (d) => d.name.toLowerCase() === selectedDistrict.toLowerCase()
    );
    if (found) {
      map.flyTo({
        center: found.centroid,
        zoom: found.name === "Chennai" ? 11.1 : 9.6,
        duration: 800,
      });
    }
  }, [selectedDistrict, districts, mapReady]);

  const searchableItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{ label: string; sub: string; coords: [number, number] }> = [];
    for (const d of districts) {
      if (d.name.toLowerCase().includes(q)) {
        results.push({ label: d.name, sub: "Tamil Nadu District", coords: d.centroid });
      }
    }
    for (const f of facilities) {
      if (f.name.toLowerCase().includes(q) && f.geometry.type === "Point") {
        results.push({
          label: f.name,
          sub: `${f.featureType} (${f.district})`,
          coords: f.geometry.coordinates as [number, number],
        });
      }
    }
    return results.slice(0, 6);
  }, [searchQuery, districts, facilities]);

  const toggleLayer = (key: keyof MapLayerVisibility) => {
    setVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="relative rounded-xl border border-slate-800 bg-[#0a0f1d] overflow-hidden">
      {/* Top Map Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-2 bg-[#0d1426]">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-cyan-400" />
          <span className="text-xs font-semibold text-slate-200">
            Tamil Nadu Spatial Operations Map (EPSG:4326)
          </span>
        </div>

        <div className="relative flex items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search TN district or facility..."
              aria-label="Search Tamil Nadu map"
              className="rounded-md border border-slate-700 bg-slate-900 pl-8 pr-3 py-1 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none w-56"
            />
            {searchableItems.length > 0 && (
              <div className="absolute right-0 mt-1 w-64 rounded-lg border border-slate-700 bg-slate-900 shadow-xl z-20 p-1">
                {searchableItems.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      mapRef.current?.flyTo({ center: item.coords, zoom: 12.2 });
                      setSearchQuery("");
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-slate-800 text-xs"
                  >
                    <div className="font-medium text-slate-100">{item.label}</div>
                    <div className="text-[10px] text-slate-400">{item.sub}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className={`relative w-full ${compact ? "h-[380px]" : "h-[560px]"}`}>
        <div
          ref={containerRef}
          data-testid="tamil-nadu-map-canvas"
          className="h-full w-full"
        />

        {/* Layer Controls Overlay */}
        <div className="absolute top-3 left-3 z-10 w-56 rounded-lg border border-slate-700/80 bg-[#0b1120]/90 backdrop-blur p-2.5 text-xs space-y-2 shadow-lg">
          <div className="font-semibold text-slate-200 flex items-center justify-between">
            <span>Map Layers</span>
            <span className="text-[10px] text-slate-400 font-mono">WGS84</span>
          </div>

          <div className="space-y-1">
            {(
              [
                ["satellite", "Satellite Footprint", "bg-purple-400"],
                ["flood", "Flood Extent (SAR)", "bg-sky-400"],
                ["detections", "UAV Detections", "bg-red-500"],
                ["damage", "Damaged Structures", "bg-orange-400"],
                ["roads", "Road Network", "bg-amber-400"],
                ["hospitals", "Hospitals", "bg-emerald-400"],
                ["shelters", "Relief Shelters", "bg-yellow-400"],
                ["districts", "TN Districts (38)", "bg-slate-400"],
              ] as Array<[keyof MapLayerVisibility, string, string]>
            ).map(([key, label, dotClass]) => (
              <button
                key={key}
                type="button"
                onClick={() => toggleLayer(key)}
                aria-pressed={visibility[key]}
                className="w-full flex items-center justify-between rounded px-1.5 py-1 hover:bg-slate-800/80 transition text-left"
              >
                <span className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${dotClass}`} />
                  <span className="text-[11px] text-slate-200">{label}</span>
                </span>
                {visibility[key] ? (
                  <Eye className="h-3.5 w-3.5 text-cyan-400" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                )}
              </button>
            ))}
          </div>

          <div className="pt-1.5 border-t border-slate-800">
            <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
              <span>Flood Opacity</span>
              <span>{Math.round(floodOpacity * 100)}%</span>
            </div>
            <input
              type="range"
              aria-label="Flood layer opacity"
              min={0.1}
              max={0.95}
              step={0.05}
              value={floodOpacity}
              onChange={(e) => setFloodOpacity(Number(e.target.value))}
              className="w-full accent-cyan-400"
            />
          </div>
        </div>

        {/* Selected Feature Detail Inspector */}
        {selectedFeature && (
          <div className="absolute bottom-3 left-3 z-10 max-w-sm rounded-lg border border-cyan-500/40 bg-[#0b1120]/95 backdrop-blur p-3 text-xs shadow-2xl">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="flex items-center gap-1.5 font-semibold text-cyan-300">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span>{selectedFeature.title}</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFeature(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
              {Object.entries(selectedFeature.properties)
                .filter(([k]) => k !== "title")
                .slice(0, 8)
                .map(([key, val]) => (
                  <React.Fragment key={key}>
                    <dt className="text-slate-400 truncate">{key}</dt>
                    <dd className="text-slate-100 font-mono truncate">
                      {String(val ?? "—")}
                    </dd>
                  </React.Fragment>
                ))}
            </dl>
          </div>
        )}
      </div>
      {/* Basemap Attribution Footer (OpenFreeMap / OpenMapTiles / OpenStreetMap) */}
      <div
        data-testid="map-basemap-attribution"
        className="border-t border-slate-800 bg-[#080d1a] px-3 py-1.5 text-[10px] text-slate-400 flex flex-wrap items-center justify-between gap-2"
      >
        <span>{activeBasemap.attribution}</span>
        <span>
          Basemap: {activeBasemap.name}
          {basemapFallbackActive ? " (Offline Vector Fallback)" : " • Keyless / No SLA"}
        </span>
      </div>
    </div>
  );
}
