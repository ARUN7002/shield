# Tamil Nadu Disaster Intelligence Network (TN-DIN)

**Agentic AI-Powered Geospatial Disaster Assessment & Emergency Response Platform** — built specifically for **Tamil Nadu, India** (EPSG:4326), starting with a Chennai historical flood demonstration scenario.

## Key Capabilities & Guardrails

- **Strict Tamil Nadu AOI**: Supports all 38 official Tamil Nadu districts (`config/tamil-nadu.ts`), validates point/polygon containment inside Tamil Nadu, and rejects or flags detections outside the state boundary.
- **Multisource Integration Adapters** (`src/lib/integrations/`):
  - **Copernicus Data Space Ecosystem**: OAuth2 client-credentials auth, Sentinel-1 SAR & Sentinel-2 Optical STAC search.
  - **NRSC Bhuvan**: Documented WMS & geocoding adapter (`BHUVAN_API_TOKEN`).
  - **SAC VEDAS**: Sentinel-2 FCC, NDVI & NDMI WMS layer builder (`VEDAS_API_KEY`).
  - **India Meteorological Department (IMD)**: Tamil Nadu district weather, warnings & observations (`api.imd.gov.in`) with stale-warning (>24h) protection.
  - **MOSDAC**: INSAT meteorological cloud/rainfall dataset search (`MOSDAC_USERNAME`, `MOSDAC_PASSWORD`).
  - **OpenAerialMap**: Geographical UAV catalog search with explicit empty-state handling.
  - **Direct UAV Upload & Video Frame Sampler**: Direct-to-Supabase Storage signed upload URLs (`JPG`, `JPEG`, `PNG`, `WEBP`, `MP4`) bypassing Vercel's 4.5 MB function limit, plus client-side video frame extraction and PNG annotation export.
  - **Optional Local MAVLink Companion**: Discrete telemetry push endpoint (`POST /api/drones/telemetry`) and companion script (`scripts/local-mavlink-companion.mjs`)—never hosting always-on RTSP/MAVLink inside serverless functions.
- **Modular AI/ML Inference Adapters** (`src/analysis/`):
  - **Flood Segmentation**: Sentinel-1 VV/VH SAR adapter (strictly rejects ordinary RGB imagery).
  - **UAV Object Detection**: RT-DETR adapter for `person`, `vehicle`, `building`, `flooded_region`, `damaged_structure`, `affected_road`.
  - **Building Damage Assessment**: xView2 pre/post-disaster footprint classifier with uncertainty disclosures.
  - **Real-World Georeferencing & 10m Evaluator**: Pinhole camera + Euler ray-ground intersection (`georeferencePixelDetection`). Pixel coordinates are never presented as GPS coordinates when telemetry or camera intrinsics are missing. Includes `evaluateGeoreferencingAccuracy` against verified ground-truth checkpoints.
- **Bounded 8-Node LangGraph Workflow** (`src/agents/`):
  1. Data Collection Agent
  2. Satellite Analysis Agent
  3. UAV Vision Agent
  4. Damage Assessment Agent
  5. Geospatial Intelligence Agent
  6. Deterministic Risk Prioritisation Agent (transparent factor scoring; never claims entrapment/injury from detections)
  7. Emergency Response Planning Agent (flags unverified/flooded routes as uncertain)
  8. Human Review Gate (`pending_review` → `accepted` / `rejected` / `amended`; **no automatic emergency dispatch**)
- **Exports & Security**: EPSG:4326 GeoJSON, formula-injection-sanitized CSV (`sanitizeCsvCell`), and Markdown assessment reports. Server-only secrets.

---

## Local Setup & Run

1. Copy environment variables:
   ```bash
   cp .env.example .env.local
   ```
   Fill in any available credentials (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `COPERNICUS_CLIENT_ID`, `COPERNICUS_CLIENT_SECRET`, etc.). When credentials are omitted, TN-DIN runs cleanly using its persistent local fallback store and explicitly labelled `DEMO` / `HISTORICAL` data, while reporting `API_CREDENTIAL_REQUIRED` or `EXTERNAL_INFERENCE_REQUIRED` honestly.

2. Install dependencies:
   ```bash
   npm install
   ```

3. Apply Supabase Database & PostGIS Migration (when using Supabase):
   Execute `supabase/migrations/0001_initial_schema.sql` in the Supabase SQL Editor or via Supabase CLI (`supabase db push`). This enables PostGIS in the `extensions` schema, creates all 12 tables, enables RLS, and creates the `tn-din-media` Storage bucket.

4. Run development server:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000/dashboard](http://localhost:3000/dashboard).

---

## Verification & Testing

```bash
npx tsc --noEmit     # TypeScript strict check
npm run lint         # ESLint check
npm test             # Vitest unit & integration tests
npm run build        # Production Next.js build
npm run test:e2e     # Playwright end-to-end tests
```

---

## Vercel & Google Cloud Run Deployment

### Vercel (Development / Preview Target)
1. Push single branch to a public GitHub repository (keep repository total size < 10 MB; never commit `.env*` or large media/weights).
2. Import the repository in Vercel (`vercel.json` configures headers and 30s API function duration).
3. Configure server environment variables from `.env.example` in Vercel Project Settings (`ALLOW_DEMO_FALLBACK=false` recommended when live inference/DB services are connected).
4. Deploy with `npm run build`.

### Google Cloud Run (Official Competition Container Target)
The included multi-stage [`Dockerfile`](Dockerfile) builds Next.js with `CLOUD_RUN_BUILD=true` (`output: "standalone"`) listening on `$PORT` (`8080`):
```bash
gcloud run deploy tn-din --source . --region asia-south1 --allow-unauthenticated
```
Provide the same server-only environment variables (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_API_KEY`, etc.) via Cloud Run Secret Manager / env vars.

---

## Known Limitations

- Simplified state & district boundary polygons are used in `config/tamil-nadu.ts` to keep the Git repository well under the 10 MB limit while supporting all 38 districts.
- External ML models (Kerala Flood U-Net, RT-DETR, xView2) require external HTTP inference endpoints (`FLOOD_INFERENCE_URL`, `OBJECT_DETECTION_URL`, `DAMAGE_INFERENCE_URL`); heavyweight PyTorch/CUDA weights are intentionally excluded from the Vercel bundle.
- In the absence of Supabase credentials, data mutations persist in server process memory for the active runtime session.
- Georeferencing 10-metre mean positional error target is verified via the ground-truth evaluation framework only when operator-supplied ground-truth checkpoints are evaluated.

## Attributions

- Map data & facility baselines: © OpenStreetMap contributors, Greater Chennai Corporation, TNSDMA.
- Satellite & Meteorological references: Copernicus Data Space Ecosystem (ESA), NRSC Bhuvan, SAC VEDAS, MOSDAC (ISRO), India Meteorological Department (IMD), OpenAerialMap (HOTOSM).
