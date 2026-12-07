import "server-only";
import crypto from "node:crypto";
import { NextResponse } from "next/server";

export class ApiRouteError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiRouteError";
    this.status = status;
    this.code = code;
  }
}

export function generateRequestId(): string {
  return `req_${crypto.randomBytes(4).toString("hex")}`;
}

export function defaultCodeForStatus(status: number): string {
  switch (status) {
    case 400:
      return "BAD_REQUEST";
    case 401:
      return "UNAUTHORIZED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "CONFLICT";
    case 413:
      return "FILE_TOO_LARGE";
    case 429:
      return "RATE_LIMITED";
    case 503:
      return "SERVICE_UNAVAILABLE";
    default:
      return status >= 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR";
  }
}

function safeErrorHint(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  return raw
    .replace(/Bearer\s+\S+/gi, "[REDACTED_TOKEN]")
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[REDACTED_KEY]")
    .replace(/-----BEGIN[^-]+-----/g, "[REDACTED_KEY]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]")
    .replace(/[A-Za-z0-9+/=_-]{28,}/g, "[REDACTED_LONG]")
    .slice(0, 140);
}

function mapThrownError(err: unknown): {
  status: number;
  code: string;
  message: string;
} {
  if (err instanceof ApiRouteError) {
    return {
      status: err.status,
      code: err.code,
      message: err.message,
    };
  }

  const raw = err instanceof Error ? err.message : "";
  const errCode =
    err && typeof err === "object" && typeof (err as { code?: unknown }).code === "string"
      ? String((err as { code?: string }).code)
      : "";

  if (
    errCode === "ERR_REQUIRE_ESM" ||
    /ERR_REQUIRE_ESM|not configured|FIREBASE_PROJECT_ID|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|UNAVAILABLE/i.test(
      raw
    )
  ) {
    return {
      status: 503,
      code: "SERVER_UNAVAILABLE",
      message: "Our server is temporarily unavailable. Please try again in a moment.",
    };
  }

  if (/429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(raw)) {
    return {
      status: 429,
      code: "SERVICE_BUSY",
      message: "The service is busy right now. Please wait a moment and try again.",
    };
  }

  return {
    status: 500,
    code: "INTERNAL_ERROR",
    message:
      "Something went wrong on our side while handling your request. Please try again.",
  };
}

function extractRouteMeta(firstArg: unknown): { method: string; path: string | null } {
  if (!firstArg || typeof firstArg !== "object") {
    return { method: "UNKNOWN", path: null };
  }
  const req = firstArg as {
    method?: unknown;
    nextUrl?: { pathname?: unknown };
    url?: unknown;
  };
  const method = typeof req.method === "string" ? req.method : "UNKNOWN";
  if (req.nextUrl && typeof req.nextUrl.pathname === "string") {
    return { method, path: req.nextUrl.pathname };
  }
  if (typeof req.url === "string") {
    try {
      return { method, path: new URL(req.url).pathname };
    } catch {
      return { method, path: null };
    }
  }
  return { method, path: null };
}

/**
 * Wraps an API route handler so:
 * 1) Any uncaught exception is logged safely (no tokens/secrets/doc text) with a requestId
 *    and returned as structured JSON `{ error, code, requestId }`.
 * 2) Any JSON error response (status >= 400) guarantees `error`, `code`, and `requestId`.
 */
export function withApiErrorHandler<TArgs extends unknown[]>(
  handler: (
    ...args: TArgs
  ) => Promise<Response | undefined> | Response | undefined,
  routeLabel?: string
): (...args: TArgs) => Promise<Response> {
  return async (...args: TArgs): Promise<Response> => {
    const requestId = generateRequestId();
    const meta = extractRouteMeta(args[0]);

    try {
      const res = await handler(...args);
      if (!res) {
        return NextResponse.json(
          {
            error: "Something went wrong. Please try again.",
            code: "EMPTY_RESPONSE",
            requestId,
          },
          { status: 500, headers: { "X-Request-Id": requestId } }
        );
      }
      if (res.status < 400) {
        return res;
      }

      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        return res;
      }

      try {
        const clone = res.clone();
        const body = (await clone.json()) as Record<string, unknown>;
        const enriched = {
          ...body,
          error:
            typeof body.error === "string" && body.error
              ? body.error
              : "Something went wrong. Please try again.",
          code:
            typeof body.code === "string" && body.code
              ? body.code
              : defaultCodeForStatus(res.status),
          requestId:
            typeof body.requestId === "string" && body.requestId
              ? body.requestId
              : requestId,
        };
        const headers = new Headers(res.headers);
        headers.set("X-Request-Id", String(enriched.requestId));
        return NextResponse.json(enriched, {
          status: res.status,
          headers,
        });
      } catch {
        return res;
      }
    } catch (err) {
      const mapped = mapThrownError(err);
      console.error(
        JSON.stringify({
          ts: new Date().toISOString(),
          type: "api_route_error",
          requestId,
          route: routeLabel ?? meta.path,
          method: meta.method,
          status: mapped.status,
          code: mapped.code,
          errorName: err instanceof Error ? err.name : typeof err,
          hint: safeErrorHint(err),
        })
      );

      return NextResponse.json(
        {
          error: mapped.message,
          code: mapped.code,
          requestId,
        },
        {
          status: mapped.status,
          headers: { "X-Request-Id": requestId },
        }
      );
    }
  };
}
