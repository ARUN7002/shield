import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { getSupabaseServerClient } from "@/lib/database/supabase";

export interface AdminAuthResult {
  authenticated: boolean;
  isAdmin: boolean;
  actorId: string | null;
  reason: string;
}

/**
 * Checks whether a user payload has a trusted server-managed admin role.
 * Strictly inspects `app_metadata.role` (or custom verified claim `role`),
 * and NEVER trusts user-editable `user_metadata`.
 */
export function isTrustedAdminUser(user: {
  id?: string;
  app_metadata?: Record<string, unknown> | null;
  user_metadata?: Record<string, unknown> | null;
}): boolean {
  const appRole = user.app_metadata?.role;
  return appRole === "admin";
}

function safeTimingEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Authenticates an incoming request for admin-only server routes.
 * Supports:
 *  1) Supabase Bearer JWT verified server-side via `supabase.auth.getUser(token)`
 *     checking trusted `app_metadata.role === 'admin'`.
 *  2) Server-side `ADMIN_API_KEY` header (`x-admin-api-key`) when explicitly configured.
 */
export async function verifyAdminRequest(
  request: NextRequest
): Promise<AdminAuthResult> {
  const adminKeyHeader = request.headers.get("x-admin-api-key");
  const configuredAdminKey = process.env.ADMIN_API_KEY;

  if (adminKeyHeader) {
    if (configuredAdminKey && safeTimingEquals(adminKeyHeader, configuredAdminKey)) {
      return {
        authenticated: true,
        isAdmin: true,
        actorId: "admin-api-key",
        reason: "Verified via server-side ADMIN_API_KEY",
      };
    }
    return {
      authenticated: false,
      isAdmin: false,
      actorId: null,
      reason: "Invalid admin API key",
    };
  }

  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) {
    return {
      authenticated: false,
      isAdmin: false,
      actorId: null,
      reason: "Missing Bearer authorization token",
    };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      authenticated: false,
      isAdmin: false,
      actorId: null,
      reason: "Empty Bearer authorization token",
    };
  }

  const sb = getSupabaseServerClient();
  if (!sb) {
    return {
      authenticated: false,
      isAdmin: false,
      actorId: null,
      reason:
        "Supabase authentication is not configured and no valid ADMIN_API_KEY was supplied",
    };
  }

  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) {
    return {
      authenticated: false,
      isAdmin: false,
      actorId: null,
      reason: "Invalid or expired user session token",
    };
  }

  if (!isTrustedAdminUser(data.user)) {
    return {
      authenticated: true,
      isAdmin: false,
      actorId: data.user.id,
      reason:
        "Forbidden: admin role in trusted app_metadata is required (user_metadata is ignored)",
    };
  }

  return {
    authenticated: true,
    isAdmin: true,
    actorId: data.user.id,
    reason: "Verified admin via Supabase app_metadata",
  };
}
