import type { Polygon } from "geojson";
import type { TamilNaduDistrict } from "@/types";

/**
 * Official Tamil Nadu State Bounding Box (WGS84 / EPSG:4326)
 * Covers mainland Tamil Nadu from Kanniyakumari (~8.07N) to Tiruvallur (~13.56N),
 * Nilgiris/Coimbatore (~76.23E) to Point Calimere/Chennai (~80.35E).
 */
export const TAMIL_NADU_BBOX: [number, number, number, number] = [
  76.22, 8.06, 80.36, 13.58,
];

/**
 * Simplified outer polygon boundary of Tamil Nadu (EPSG:4326)
 * Used for strict AOI containment checks without inflating bundle/repo size.
 * Attribution: Derived from Survey of India / OpenStreetMap Tamil Nadu state boundary outline.
 */
export const TAMIL_NADU_BOUNDARY_POLYGON: Polygon = {
  type: "Polygon",
  coordinates: [
    [
      [80.28, 13.56], // Pulicat / Tiruvallur North-East coast
      [80.34, 13.10], // Chennai Ennore / Harbour
      [80.28, 12.98], // Marina / Adyar mouth
      [80.22, 12.62], // Mahabalipuram / Chengalpattu
      [79.96, 12.18], // Marakkanam
      [79.85, 11.93], // Puducherry border coast
      [79.79, 11.74], // Cuddalore
      [79.85, 11.30], // Pichavaram / Chidambaram coast
      [79.86, 10.76], // Nagapattinam
      [79.87, 10.28], // Point Calimere / Vedaranyam
      [79.35, 10.05], // Muthupet / Pattukkottai coast
      [79.12, 9.68], // Thondi
      [79.32, 9.28], // Rameswaram / Pamban
      [78.82, 9.15], // Kilakarai
      [78.17, 8.80], // Thoothukudi
      [78.13, 8.48], // Tiruchendur
      [77.78, 8.18], // Kudankulam
      [77.55, 8.07], // Kanniyakumari Cape Comorin
      [77.12, 8.28], // Colachel / Kuzhithurai
      [77.22, 8.65], // Western Ghats (Tirunelveli / Tenkasi)
      [77.28, 9.10], // Courtallam / Rajapalayam
      [77.18, 9.72], // Meghamalai / Theni
      [77.12, 10.25], // Munnar border / Bodinayakanur
      [76.82, 10.48], // Valparai / Pollachi
      [76.72, 10.95], // Coimbatore Palakkad gap
      [76.23, 11.48], // Gudalur / Nilgiris west
      [76.68, 11.68], // Mudumalai / Moyar
      [77.15, 11.82], // Sathyamangalam / Erode north
      [77.72, 12.12], // Mettur / Dharmapuri west
      [77.58, 12.65], // Hosur / Krishnagiri
      [78.32, 12.82], // Vaniyambadi / Tirupathur
      [78.88, 13.02], // Gudiyatham / Vellore
      [79.48, 13.25], // Ranipet / Arakkonam
      [79.85, 13.48], // Tiruttani / Gummidipoondi
      [80.28, 13.56],
    ],
  ],
};

function makeDistrictPolygon(
  centerLng: number,
  centerLat: number,
  halfLng: number,
  halfLat: number
): { bbox: [number, number, number, number]; polygon: Polygon } {
  const minLng = Number((centerLng - halfLng).toFixed(4));
  const minLat = Number((centerLat - halfLat).toFixed(4));
  const maxLng = Number((centerLng + halfLng).toFixed(4));
  const maxLat = Number((centerLat + halfLat).toFixed(4));
  return {
    bbox: [minLng, minLat, maxLng, maxLat],
    polygon: {
      type: "Polygon",
      coordinates: [
        [
          [minLng, minLat],
          [maxLng, minLat],
          [maxLng, maxLat],
          [minLng, maxLat],
          [minLng, minLat],
        ],
      ],
    },
  };
}

interface DistrictSeed {
  code: string;
  name: string;
  aliases?: string[];
  headquarters: string;
  lng: number;
  lat: number;
  halfLng: number;
  halfLat: number;
  coastal: boolean;
  floodProneness: "high" | "moderate" | "low";
}

/**
 * All 38 official districts of Tamil Nadu (including post-2019 districts:
 * Chengalpattu, Kallakurichi, Mayiladuthurai, Ranipet, Tenkasi, Tirupathur).
 */
const DISTRICT_SEEDS: DistrictSeed[] = [
  { code: "TN-CH", name: "Chennai", aliases: ["Madras"], headquarters: "Chennai", lng: 80.24, lat: 13.04, halfLng: 0.14, halfLat: 0.14, coastal: true, floodProneness: "high" },
  { code: "TN-TVL", name: "Tiruvallur", aliases: ["Thiruvallur"], headquarters: "Tiruvallur", lng: 79.91, lat: 13.22, halfLng: 0.32, halfLat: 0.28, coastal: true, floodProneness: "high" },
  { code: "TN-CGL", name: "Chengalpattu", headquarters: "Chengalpattu", lng: 80.02, lat: 12.68, halfLng: 0.28, halfLat: 0.28, coastal: true, floodProneness: "high" },
  { code: "TN-KPM", name: "Kancheepuram", aliases: ["Kanchipuram"], headquarters: "Kancheepuram", lng: 79.70, lat: 12.83, halfLng: 0.24, halfLat: 0.22, coastal: false, floodProneness: "high" },
  { code: "TN-RNP", name: "Ranipet", headquarters: "Ranipet", lng: 79.33, lat: 12.93, halfLng: 0.22, halfLat: 0.22, coastal: false, floodProneness: "moderate" },
  { code: "TN-VLR", name: "Vellore", headquarters: "Vellore", lng: 79.13, lat: 12.92, halfLng: 0.22, halfLat: 0.20, coastal: false, floodProneness: "moderate" },
  { code: "TN-TPT", name: "Tirupathur", aliases: ["Tirupattur"], headquarters: "Tirupathur", lng: 78.57, lat: 12.50, halfLng: 0.24, halfLat: 0.22, coastal: false, floodProneness: "low" },
  { code: "TN-KRS", name: "Krishnagiri", headquarters: "Krishnagiri", lng: 78.02, lat: 12.52, halfLng: 0.35, halfLat: 0.28, coastal: false, floodProneness: "low" },
  { code: "TN-DHP", name: "Dharmapuri", headquarters: "Dharmapuri", lng: 78.16, lat: 12.12, halfLng: 0.32, halfLat: 0.26, coastal: false, floodProneness: "low" },
  { code: "TN-TVM", name: "Tiruvannamalai", aliases: ["Thiruvannamalai"], headquarters: "Tiruvannamalai", lng: 79.07, lat: 12.23, halfLng: 0.34, halfLat: 0.30, coastal: false, floodProneness: "moderate" },
  { code: "TN-VPM", name: "Viluppuram", aliases: ["Villupuram"], headquarters: "Viluppuram", lng: 79.49, lat: 11.94, halfLng: 0.30, halfLat: 0.26, coastal: true, floodProneness: "high" },
  { code: "TN-KLK", name: "Kallakurichi", headquarters: "Kallakurichi", lng: 78.96, lat: 11.74, halfLng: 0.28, halfLat: 0.24, coastal: false, floodProneness: "moderate" },
  { code: "TN-CUD", name: "Cuddalore", headquarters: "Cuddalore", lng: 79.55, lat: 11.58, halfLng: 0.30, halfLat: 0.25, coastal: true, floodProneness: "high" },
  { code: "TN-SLM", name: "Salem", headquarters: "Salem", lng: 78.14, lat: 11.66, halfLng: 0.32, halfLat: 0.28, coastal: false, floodProneness: "moderate" },
  { code: "TN-ERD", name: "Erode", headquarters: "Erode", lng: 77.52, lat: 11.44, halfLng: 0.36, halfLat: 0.34, coastal: false, floodProneness: "moderate" },
  { code: "TN-NLG", name: "Nilgiris", aliases: ["The Nilgiris", "Ooty", "Udhagamandalam"], headquarters: "Udhagamandalam", lng: 76.69, lat: 11.41, halfLng: 0.28, halfLat: 0.22, coastal: false, floodProneness: "moderate" },
  { code: "TN-CBE", name: "Coimbatore", headquarters: "Coimbatore", lng: 76.96, lat: 10.92, halfLng: 0.30, halfLat: 0.34, coastal: false, floodProneness: "moderate" },
  { code: "TN-TPR", name: "Tiruppur", aliases: ["Tirupur"], headquarters: "Tiruppur", lng: 77.34, lat: 11.02, halfLng: 0.30, halfLat: 0.28, coastal: false, floodProneness: "low" },
  { code: "TN-NMK", name: "Namakkal", headquarters: "Namakkal", lng: 78.17, lat: 11.22, halfLng: 0.26, halfLat: 0.22, coastal: false, floodProneness: "low" },
  { code: "TN-PBL", name: "Perambalur", headquarters: "Perambalur", lng: 78.88, lat: 11.23, halfLng: 0.22, halfLat: 0.18, coastal: false, floodProneness: "low" },
  { code: "TN-ARY", name: "Ariyalur", headquarters: "Ariyalur", lng: 79.18, lat: 11.14, halfLng: 0.22, halfLat: 0.18, coastal: false, floodProneness: "moderate" },
  { code: "TN-MYD", name: "Mayiladuthurai", headquarters: "Mayiladuthurai", lng: 79.68, lat: 11.10, halfLng: 0.20, halfLat: 0.16, coastal: true, floodProneness: "high" },
  { code: "TN-NGP", name: "Nagapattinam", headquarters: "Nagapattinam", lng: 79.84, lat: 10.65, halfLng: 0.20, halfLat: 0.26, coastal: true, floodProneness: "high" },
  { code: "TN-TVR", name: "Tiruvarur", aliases: ["Thiruvarur"], headquarters: "Tiruvarur", lng: 79.58, lat: 10.68, halfLng: 0.22, halfLat: 0.22, coastal: true, floodProneness: "high" },
  { code: "TN-THJ", name: "Thanjavur", headquarters: "Thanjavur", lng: 79.14, lat: 10.68, halfLng: 0.28, halfLat: 0.26, coastal: true, floodProneness: "high" },
  { code: "TN-TRY", name: "Tiruchirappalli", aliases: ["Trichy"], headquarters: "Tiruchirappalli", lng: 78.70, lat: 10.80, halfLng: 0.30, halfLat: 0.28, coastal: false, floodProneness: "moderate" },
  { code: "TN-KRR", name: "Karur", headquarters: "Karur", lng: 78.08, lat: 10.96, halfLng: 0.26, halfLat: 0.20, coastal: false, floodProneness: "low" },
  { code: "TN-DGL", name: "Dindigul", headquarters: "Dindigul", lng: 77.78, lat: 10.36, halfLng: 0.34, halfLat: 0.28, coastal: false, floodProneness: "moderate" },
  { code: "TN-PDK", name: "Pudukkottai", headquarters: "Pudukkottai", lng: 78.82, lat: 10.38, halfLng: 0.30, halfLat: 0.26, coastal: true, floodProneness: "moderate" },
  { code: "TN-SVG", name: "Sivaganga", aliases: ["Sivagangai"], headquarters: "Sivaganga", lng: 78.48, lat: 9.85, halfLng: 0.28, halfLat: 0.24, coastal: false, floodProneness: "low" },
  { code: "TN-MDU", name: "Madurai", headquarters: "Madurai", lng: 78.12, lat: 9.92, halfLng: 0.28, halfLat: 0.24, coastal: false, floodProneness: "moderate" },
  { code: "TN-THN", name: "Theni", headquarters: "Theni", lng: 77.48, lat: 10.01, halfLng: 0.24, halfLat: 0.24, coastal: false, floodProneness: "moderate" },
  { code: "TN-VRD", name: "Virudhunagar", headquarters: "Virudhunagar", lng: 77.96, lat: 9.52, halfLng: 0.30, halfLat: 0.22, coastal: false, floodProneness: "low" },
  { code: "TN-RMD", name: "Ramanathapuram", aliases: ["Ramnad"], headquarters: "Ramanathapuram", lng: 78.83, lat: 9.37, halfLng: 0.38, halfLat: 0.26, coastal: true, floodProneness: "high" },
  { code: "TN-THK", name: "Thoothukudi", aliases: ["Tuticorin"], headquarters: "Thoothukudi", lng: 78.02, lat: 8.80, halfLng: 0.28, halfLat: 0.30, coastal: true, floodProneness: "high" },
  { code: "TN-TNL", name: "Tirunelveli", headquarters: "Tirunelveli", lng: 77.70, lat: 8.65, halfLng: 0.30, halfLat: 0.28, coastal: true, floodProneness: "high" },
  { code: "TN-TKS", name: "Tenkasi", headquarters: "Tenkasi", lng: 77.31, lat: 8.96, halfLng: 0.24, halfLat: 0.22, coastal: false, floodProneness: "moderate" },
  { code: "TN-KKM", name: "Kanniyakumari", aliases: ["Kanyakumari", "Nagercoil"], headquarters: "Nagercoil", lng: 77.43, lat: 8.24, halfLng: 0.22, halfLat: 0.20, coastal: true, floodProneness: "high" },
];

export const TAMIL_NADU_DISTRICTS: TamilNaduDistrict[] = DISTRICT_SEEDS.map((d) => {
  const { bbox, polygon } = makeDistrictPolygon(d.lng, d.lat, d.halfLng, d.halfLat);
  return {
    code: d.code,
    name: d.name,
    aliases: d.aliases ?? [],
    headquarters: d.headquarters,
    centroid: [d.lng, d.lat],
    bbox,
    polygon,
    coastal: d.coastal,
    floodProneness: d.floodProneness,
  };
});

export const CHENNAI_PRIMARY_AOI = {
  name: "Chennai Metropolitan Flood AOI",
  district: "Chennai",
  center: [80.237, 13.035] as [number, number],
  zoom: 11.2,
  bbox: [80.08, 12.88, 80.34, 13.22] as [number, number, number, number],
};

export function findTamilNaduDistrict(input: string): TamilNaduDistrict | null {
  const normalized = input.trim().toLowerCase();
  if (!normalized) return null;
  return (
    TAMIL_NADU_DISTRICTS.find(
      (d) =>
        d.name.toLowerCase() === normalized ||
        d.code.toLowerCase() === normalized ||
        d.aliases.some((a) => a.toLowerCase() === normalized)
    ) ?? null
  );
}
