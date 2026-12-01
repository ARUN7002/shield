import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/validation/env";

let serverClient: SupabaseClient | null = null;

/**
 * Returns a server-only Supabase client using SUPABASE_SERVICE_ROLE_KEY (or anon key fallback).
 * Never import or invoke from browser components.
 */
export function getSupabaseServerClient(): SupabaseClient | null {
  if (typeof window !== "undefined") {
    throw new Error(
      "SECURITY VIOLATION: getSupabaseServerClient() is strictly server-only."
    );
  }

  const env = getServerEnv();
  if (!env.NEXT_PUBLIC_SUPABASE_URL) {
    return null;
  }

  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!key) {
    return null;
  }

  if (!serverClient) {
    serverClient = createClient(env.NEXT_PUBLIC_SUPABASE_URL, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  return serverClient;
}

export function resetSupabaseClientForTests(): void {
  serverClient = null;
}
