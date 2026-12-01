export interface FetchRetryOptions {
  timeoutMs?: number;
  retries?: number;
  backoffMs?: number;
  headers?: Record<string, string>;
  method?: "GET" | "POST";
  body?: string;
}

export class HttpClientError extends Error {
  public readonly status: number;
  public readonly provider: string;
  public readonly code:
    | "TIMEOUT"
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "RATE_LIMITED"
    | "UPSTREAM_ERROR"
    | "NETWORK_ERROR";

  constructor(
    message: string,
    status: number,
    provider: string,
    code: HttpClientError["code"]
  ) {
    super(message);
    this.name = "HttpClientError";
    this.status = status;
    this.provider = provider;
    this.code = code;
  }
}

export function redactSensitiveText(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/(api_?key|token|secret|password)=([^&\s]+)/gi, "$1=[REDACTED]");
}

export async function fetchWithTimeoutAndRetry(
  provider: string,
  url: string,
  options: FetchRetryOptions = {}
): Promise<Response> {
  const {
    timeoutMs = 8000,
    retries = 2,
    backoffMs = 400,
    headers = {},
    method = "GET",
    body,
  } = options;

  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method,
        headers,
        body,
        signal: controller.signal,
        cache: "no-store",
      });
      clearTimeout(timer);

      if (response.status === 401) {
        throw new HttpClientError(
          `${provider} authentication failed (HTTP 401)`,
          401,
          provider,
          "UNAUTHORIZED"
        );
      }
      if (response.status === 403) {
        throw new HttpClientError(
          `${provider} access forbidden (HTTP 403)`,
          403,
          provider,
          "FORBIDDEN"
        );
      }
      if (response.status === 429) {
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, backoffMs * Math.pow(2, attempt)));
          continue;
        }
        throw new HttpClientError(
          `${provider} rate limit exceeded (HTTP 429)`,
          429,
          provider,
          "RATE_LIMITED"
        );
      }
      if (response.status >= 500) {
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, backoffMs * Math.pow(2, attempt)));
          continue;
        }
        throw new HttpClientError(
          `${provider} upstream error (HTTP ${response.status})`,
          response.status,
          provider,
          "UPSTREAM_ERROR"
        );
      }

      return response;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;

      if (err instanceof HttpClientError) {
        if (err.code === "UNAUTHORIZED" || err.code === "FORBIDDEN") {
          throw err;
        }
        if (attempt === retries) throw err;
      } else if (err instanceof Error && err.name === "AbortError") {
        if (attempt === retries) {
          throw new HttpClientError(
            `${provider} request timed out after ${timeoutMs}ms`,
            408,
            provider,
            "TIMEOUT"
          );
        }
      } else if (attempt === retries) {
        const msg = err instanceof Error ? redactSensitiveText(err.message) : "Network error";
        throw new HttpClientError(
          `${provider} request failed: ${msg}`,
          503,
          provider,
          "NETWORK_ERROR"
        );
      }

      await new Promise((r) => setTimeout(r, backoffMs * Math.pow(2, attempt)));
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new HttpClientError(`${provider} failed`, 503, provider, "NETWORK_ERROR");
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TtlCache<T> {
  private store = new Map<string, CacheEntry<T>>();

  get(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number): void {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }

  clear(): void {
    this.store.clear();
  }
}
