import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { GET as healthGet } from "@/app/api/health/route";
import { withApiErrorHandler } from "@/lib/security/api-error";
import {
  formatParsedApiError,
  getCatchErrorMessage,
  readApiError,
} from "@/lib/client/api-error";

describe("Item 0: /api/health resilience & minimal public surface", () => {
  it("returns minimal readiness JSON without operational internals or secrets", async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.ok).toBe("boolean");
    expect(body.ok).toBe(true);
    expect(body.status).toBe("ok");

    // Must not expose internal configuration or runtime details publicly
    expect(body).not.toHaveProperty("adminConfigured");
    expect(body).not.toHaveProperty("clientConfigured");
    expect(body).not.toHaveProperty("nodeVersion");
    expect(body).not.toHaveProperty("appCheckEnforced");

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("PRIVATE KEY");
    expect(serialized).not.toContain("FIREBASE_PRIVATE_KEY");
    expect(serialized).not.toContain("GEMINI_API_KEY");
  });

  it("does not import firebase-admin or firebase at module load time and pins Node 24.x", () => {
    const healthSource = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/health/route.ts"),
      "utf8"
    );
    expect(healthSource).not.toContain("firebase-admin");
    expect(healthSource).not.toContain("@/lib/firebase");

    const pkg = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")
    ) as { engines?: { node?: string } };
    expect(pkg.engines?.node).toBe("24.x");
  });
});

describe("Item 1: API error wrapper & client friendly error formatting", () => {
  it("catches forced thrown errors and returns JSON { error, code, requestId } without leaking secrets", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const wrapped = withApiErrorHandler(async (req: NextRequest) => {
        expect(req.method).toBe("POST");
        throw new Error(
          "Unexpected DB error with Bearer supersecrettoken123456 and user@secret.edu"
        );
      }, "/api/test-crash");

      const req = new NextRequest("http://localhost/api/test-crash", {
        method: "POST",
      });
      const res = await wrapped(req);

      expect(res.status).toBe(500);
      expect(res.headers.get("content-type")).toContain("application/json");
      const json = await res.json();
      expect(json.code).toBe("INTERNAL_ERROR");
      expect(typeof json.requestId).toBe("string");
      expect(json.requestId).toMatch(/^req_[a-f0-9]{8}$/);
      expect(res.headers.get("X-Request-Id")).toBe(json.requestId);
      expect(json.error).toBe(
        "Something went wrong on our side while handling your request. Please try again."
      );
      expect(JSON.stringify(json)).not.toContain("supersecrettoken");

      expect(errorSpy).toHaveBeenCalledTimes(1);
      const logged = String(errorSpy.mock.calls[0]?.[0] ?? "");
      expect(logged).toContain(json.requestId);
      expect(logged).not.toContain("supersecrettoken123456");
      expect(logged).not.toContain("user@secret.edu");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("maps ERR_REQUIRE_ESM / unavailable errors to 503 JSON and enriches >=400 responses", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const crashWrapped = withApiErrorHandler(async (req: NextRequest) => {
        expect(req.url).toContain("/api/subjects");
        const err = new Error("require() of ES Module failed") as Error & {
          code?: string;
        };
        err.code = "ERR_REQUIRE_ESM";
        throw err;
      }, "/api/subjects");

      const res = await crashWrapped(new NextRequest("http://localhost/api/subjects"));
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.code).toBe("SERVER_UNAVAILABLE");
      expect(body.requestId).toMatch(/^req_/);

      const errResponseWrapped = withApiErrorHandler(async (req: NextRequest) => {
        expect(req.url).toContain("/api/topics");
        return NextResponse.json({ error: "Invalid subject." }, { status: 400 });
      }, "/api/topics");

      const errRes = await errResponseWrapped(
        new NextRequest("http://localhost/api/topics")
      );
      expect(errRes.status).toBe(400);
      const errBody = await errRes.json();
      expect(errBody.error).toBe("Invalid subject.");
      expect(errBody.code).toBe("BAD_REQUEST");
      expect(errBody.requestId).toMatch(/^req_/);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("reads server error message + requestId and reserves 'Network error' for real fetch failures", async () => {
    const serverRes = new Response(
      JSON.stringify({
        error: "Our server is temporarily unavailable.",
        code: "SERVER_UNAVAILABLE",
        requestId: "req_1234abcd",
      }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
    const parsed = await readApiError(serverRes, "Fallback message");
    expect(parsed.isNetworkError).toBe(false);
    expect(formatParsedApiError(parsed)).toBe(
      "Our server is temporarily unavailable. (Code: req_1234abcd)"
    );
    expect(formatParsedApiError(parsed)).not.toContain("Network error");

    const fetchErr = new TypeError("Failed to fetch");
    expect(getCatchErrorMessage(fetchErr, "creating subject")).toContain(
      "Network error"
    );

    const htmlErrRes = new Response("<html>500 Error</html>", {
      status: 500,
      headers: { "Content-Type": "text/html" },
    });
    const htmlParsed = await readApiError(htmlErrRes, "Could not create subject.");
    expect(formatParsedApiError(htmlParsed)).toBe("Could not create subject. (HTTP_500)");
  });
});
