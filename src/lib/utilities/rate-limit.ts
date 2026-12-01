import { getSupabaseServerClient } from "@/lib/database/supabase";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAtIso: string;
  retryAfterSeconds: number;
  backend: "supabase_persistent" | "memory_fallback";
}

interface MemoryWindow {
  windowStartMs: number;
  count: number;
}

const memoryBuckets = new Map<string, MemoryWindow>();

export function resetRateLimiterForTests(): void {
  memoryBuckets.clear();
}

/**
 * Persistent rate limiter compatible with Vercel serverless functions.
 * Uses Supabase PostgreSQL RPC `check_and_increment_rate_limit` when configured,
 * and falls back to a deterministic sliding-window bucket in development/testing.
 */
export async function enforcePersistentRateLimit(params: {
  key: string;
  windowSeconds: number;
  maxRequests: number;
}): Promise<RateLimitResult> {
  const sb = getSupabaseServerClient();
  if (sb) {
    try {
      const { data, error } = await sb.rpc("check_and_increment_rate_limit", {
        p_rate_key: params.key,
        p_window_seconds: params.windowSeconds,
        p_max_requests: params.maxRequests,
      });

      const row = Array.isArray(data) ? data[0] : data;
      if (!error && row && typeof row.allowed === "boolean") {
        const resetMs = Date.parse(String(row.reset_at));
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((resetMs - Date.now()) / 1000)
        );
        return {
          allowed: row.allowed,
          remaining: Number(row.remaining ?? 0),
          resetAtIso: String(row.reset_at),
          retryAfterSeconds,
          backend: "supabase_persistent",
        };
      }
    } catch {
      // Fall through to memory bucket if RPC not yet applied
    }
  }

  const now = Date.now();
  const windowMs = params.windowSeconds * 1000;
  const existing = memoryBuckets.get(params.key);

  if (!existing || existing.windowStartMs + windowMs <= now) {
    const resetAtMs = now + windowMs;
    const allowed = params.maxRequests >= 1;
    memoryBuckets.set(params.key, { windowStartMs: now, count: 1 });
    return {
      allowed,
      remaining: Math.max(0, params.maxRequests - 1),
      resetAtIso: new Date(resetAtMs).toISOString(),
      retryAfterSeconds: params.windowSeconds,
      backend: "memory_fallback",
    };
  }

  existing.count += 1;
  const resetAtMs = existing.windowStartMs + windowMs;
  const allowed = existing.count <= params.maxRequests;
  return {
    allowed,
    remaining: Math.max(0, params.maxRequests - existing.count),
    resetAtIso: new Date(resetAtMs).toISOString(),
    retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
    backend: "memory_fallback",
  };
}
