-- TN-DIN Migration 0002: Integration Status Management (Admin-only RLS) & Persistent Rate Limiting
-- Never stores API keys, passwords, access tokens, or secret responses.

CREATE TABLE IF NOT EXISTS public.integration_status (
  id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  provider TEXT UNIQUE NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('satellite', 'weather', 'drone', 'ai_model', 'database')),
  status TEXT NOT NULL CHECK (status IN ('connected', 'missing_credentials', 'awaiting_approval', 'error', 'optional', 'not_configured')),
  last_checked_at TIMESTAMPTZ,
  last_success_at TIMESTAMPTZ,
  latency_ms INTEGER,
  error_code TEXT,
  error_message TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_integration_status_provider ON public.integration_status(provider);

ALTER TABLE public.integration_status ENABLE ROW LEVEL SECURITY;

-- Strict Admin-only SELECT policy: trusts ONLY server-managed app_metadata.role = 'admin'
-- NEVER trusts user-editable user_metadata.
DROP POLICY IF EXISTS "Admin read integration_status" ON public.integration_status;
CREATE POLICY "Admin read integration_status"
  ON public.integration_status
  FOR SELECT
  TO authenticated
  USING (
    COALESCE((auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin'
  );

-- No INSERT, UPDATE, or DELETE policies for anon or authenticated browser clients.
-- Trusted server-side operations write exclusively using SUPABASE_SERVICE_ROLE_KEY.

-- Persistent rate-limiting table for Vercel serverless compatibility
CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  rate_key TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
-- Service-role only; zero policies for anon or authenticated users.

CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
  p_rate_key TEXT,
  p_window_seconds INTEGER,
  p_max_requests INTEGER
)
RETURNS TABLE(allowed BOOLEAN, remaining INTEGER, reset_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_window_start TIMESTAMPTZ;
  v_count INTEGER;
BEGIN
  INSERT INTO public.api_rate_limits (rate_key, window_start, request_count, updated_at)
  VALUES (p_rate_key, v_now, 1, v_now)
  ON CONFLICT (rate_key) DO UPDATE
  SET
    request_count = CASE
      WHEN public.api_rate_limits.window_start + make_interval(secs => p_window_seconds) <= v_now
        THEN 1
      ELSE public.api_rate_limits.request_count + 1
    END,
    window_start = CASE
      WHEN public.api_rate_limits.window_start + make_interval(secs => p_window_seconds) <= v_now
        THEN v_now
      ELSE public.api_rate_limits.window_start
    END,
    updated_at = v_now
  RETURNING public.api_rate_limits.window_start, public.api_rate_limits.request_count
  INTO v_window_start, v_count;

  allowed := v_count <= p_max_requests;
  remaining := GREATEST(0, p_max_requests - v_count);
  reset_at := v_window_start + make_interval(secs => p_window_seconds);
  RETURN NEXT;
END;
$$;
