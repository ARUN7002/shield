import { z } from "zod";

const serverEnvSchema = z.object({
  // Supabase
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional().or(z.literal("")),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().or(z.literal("")),
  SUPABASE_STORAGE_BUCKET: z.string().default("tn-din-media"),

  // Copernicus Data Space Ecosystem
  COPERNICUS_CLIENT_ID: z.string().optional().or(z.literal("")),
  COPERNICUS_CLIENT_SECRET: z.string().optional().or(z.literal("")),
  COPERNICUS_TOKEN_URL: z
    .string()
    .url()
    .default(
      "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token"
    ),
  COPERNICUS_STAC_URL: z
    .string()
    .url()
    .default("https://stac.dataspace.copernicus.eu/v1/search"),

  // NRSC Bhuvan
  BHUVAN_API_TOKEN: z.string().optional().or(z.literal("")),
  BHUVAN_BASE_URL: z
    .string()
    .url()
    .default("https://bhuvan-app1.nrsc.gov.in/api"),

  // SAC VEDAS
  VEDAS_API_KEY: z.string().optional().or(z.literal("")),
  VEDAS_WMS_URL: z
    .string()
    .url()
    .default("https://vedas.sac.gov.in/vconsole/wms"),

  // India Meteorological Department
  IMD_API_BASE_URL: z
    .string()
    .url()
    .default("https://api.imd.gov.in/public"),
  IMD_API_KEY: z.string().optional().or(z.literal("")),

  // MOSDAC
  MOSDAC_USERNAME: z.string().optional().or(z.literal("")),
  MOSDAC_PASSWORD: z.string().optional().or(z.literal("")),
  MOSDAC_BASE_URL: z.string().url().default("https://www.mosdac.gov.in"),

  // OpenAerialMap
  OPENAERIALMAP_API_URL: z
    .string()
    .url()
    .default("https://api.openaerialmap.org/v1"),

  // External AI/ML inference adapters
  FLOOD_INFERENCE_URL: z.string().url().optional().or(z.literal("")),
  OBJECT_DETECTION_URL: z.string().url().optional().or(z.literal("")),
  DAMAGE_INFERENCE_URL: z.string().url().optional().or(z.literal("")),
  INFERENCE_API_TOKEN: z.string().optional().or(z.literal("")),

  // Optional Gemini explanation LLM
  GEMINI_API_KEY: z.string().optional().or(z.literal("")),
  GEMINI_MODEL: z.string().default("gemini-2.5-flash"),

  // Operational mode
  ALLOW_DEMO_FALLBACK: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (typeof window !== "undefined") {
    throw new Error(
      "SECURITY VIOLATION: getServerEnv() must never be executed in browser code."
    );
  }
  if (cachedEnv) return cachedEnv;

  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // Graceful non-crashing defaults with clear diagnostics
    console.warn("Environment validation warnings:", parsed.error.flatten().fieldErrors);
    cachedEnv = serverEnvSchema.parse({});
    return cachedEnv;
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}

export function resetServerEnvCacheForTests(): void {
  cachedEnv = null;
}

export function getCredentialReadiness() {
  const env = getServerEnv();
  return {
    supabaseConfigured: Boolean(
      env.NEXT_PUBLIC_SUPABASE_URL &&
        (env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
    ),
    supabaseServiceRoleConfigured: Boolean(
      env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
    ),
    copernicusConfigured: Boolean(
      env.COPERNICUS_CLIENT_ID && env.COPERNICUS_CLIENT_SECRET
    ),
    bhuvanConfigured: Boolean(env.BHUVAN_API_TOKEN),
    vedasConfigured: Boolean(env.VEDAS_API_KEY),
    imdPublicAvailable: true,
    imdKeyConfigured: Boolean(env.IMD_API_KEY),
    mosdacConfigured: Boolean(env.MOSDAC_USERNAME && env.MOSDAC_PASSWORD),
    openAerialMapAvailable: true,
    floodInferenceConfigured: Boolean(env.FLOOD_INFERENCE_URL),
    objectDetectionConfigured: Boolean(env.OBJECT_DETECTION_URL),
    damageInferenceConfigured: Boolean(env.DAMAGE_INFERENCE_URL),
    geminiConfigured: Boolean(env.GEMINI_API_KEY),
    allowDemoFallback: env.ALLOW_DEMO_FALLBACK,
  };
}
