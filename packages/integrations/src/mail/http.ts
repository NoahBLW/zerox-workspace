import { MailConnectionError, type MailErrorCode } from "./imap";

/**
 * HTTP plumbing for the provider APIs (Gmail, Microsoft Graph, OAuth token
 * endpoints): timeouts, no redirects, and errors reduced to a status and a
 * short machine-readable reason. Response bodies are never kept in errors or
 * logs, because they can contain personal data.
 */

export class ApiStatusError extends Error {
  constructor(
    public readonly status: number,
    /** A provider error code such as "invalid_grant" or "ErrorItemNotFound", never free text. */
    public readonly reason: string | null,
    /** Seconds the provider asked to wait (Retry-After), if any. */
    public readonly retryAfter: number | null = null,
  ) {
    super(`Provider API request failed: ${status}${reason ? ` (${reason})` : ""}`);
    this.name = "ApiStatusError";
  }
}

const CODE = /^[A-Za-z][\w.-]{0,63}$/;

async function errorReason(response: Response): Promise<string | null> {
  const body: unknown = await response.json().catch(() => null);
  if (!body || typeof body !== "object") return null;
  const error = (body as { error?: unknown }).error;
  const candidates: unknown[] = [];
  if (typeof error === "string") candidates.push(error);
  if (error && typeof error === "object") {
    const e = error as { code?: unknown; status?: unknown; errors?: { reason?: unknown }[] };
    candidates.push(e.errors?.[0]?.reason, e.code, e.status);
  }
  const reason = candidates.find((c): c is string => typeof c === "string" && CODE.test(c));
  return reason ?? null;
}

export interface HttpRequest {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  headers?: Record<string, string>;
  body?: string | Uint8Array | URLSearchParams;
  timeoutMs?: number;
}

/** fetch() with a timeout and without redirects. Throws ApiStatusError for HTTP errors. */
export async function httpRequest(url: string, init: HttpRequest = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method ?? "GET",
      headers: init.headers,
      body: init.body as BodyInit | undefined,
      redirect: "error",
      signal: AbortSignal.timeout(init.timeoutMs ?? 25_000),
    });
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    throw new MailConnectionError(name === "TimeoutError" || name === "AbortError" ? "timeout" : "connection_failed");
  }
  if (!response.ok) {
    const retryAfter = Number(response.headers.get("retry-after"));
    throw new ApiStatusError(
      response.status,
      await errorReason(response),
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
    );
  }
  return response;
}

const RATE_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded", "ApplicationThrottled", "TooManyRequests"]);

/** The provider asked to slow down (Gmail also answers 403 with a rate-limit reason). */
export function isThrottled(error: ApiStatusError): boolean {
  return error.status === 429 || (error.reason !== null && RATE_REASONS.has(error.reason));
}

/** Waits before retrying a throttled call: the provider's Retry-After (at most 5 s), else 1 s, then 2 s. */
export function throttleDelay(error: ApiStatusError, attempt: number): Promise<void> {
  const ms = Math.min((error.retryAfter ?? 2 ** attempt) * 1000, 5000);
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Calls the API with a fresh access token: once more with a refreshed token
 * after a 401, and up to twice more after being throttled.
 */
export async function withToken(
  accessToken: (refresh: boolean) => Promise<string>,
  send: (token: string) => Promise<Response>,
): Promise<Response> {
  let refreshed = false;
  let refresh = false;
  let throttled = 0;
  for (;;) {
    const token = await accessToken(refresh);
    refresh = false;
    try {
      return await send(token);
    } catch (error) {
      if (!(error instanceof ApiStatusError)) throw error;
      if (error.status === 401 && !refreshed) {
        refreshed = refresh = true;
        continue;
      }
      if (isThrottled(error) && throttled < 2) {
        await throttleDelay(error, throttled++);
        continue;
      }
      throw error;
    }
  }
}

/** What a failed provider call means for the person: sign in again, wait, or try later. */
export function apiErrorCode(error: ApiStatusError): MailErrorCode {
  if (error.status === 401) return "auth_failed";
  if (isThrottled(error)) return "rate_limited";
  if (error.status === 403) return "auth_failed";
  return "server_error";
}

/** Runs `fn` over `items` with at most `limit` calls in flight; results keep the input order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** Limits a byte stream; reading past `maxBytes` fails the stream instead of buffering more. */
export function limitStream(stream: ReadableStream<Uint8Array>, maxBytes: number): ReadableStream<Uint8Array> {
  let total = 0;
  return stream.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        total += chunk.byteLength;
        if (total > maxBytes) controller.error(new MailConnectionError("server_error"));
        else controller.enqueue(chunk);
      },
    }),
  );
}
