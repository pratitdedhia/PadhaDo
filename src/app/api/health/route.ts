import { NextResponse } from "next/server";
import { withApiErrorHandler } from "@/lib/security/api-error";

function isNonPlaceholder(val: string | undefined): boolean {
  const clean = (val ?? "").trim();
  return Boolean(
    clean &&
      !clean.startsWith("your-") &&
      !clean.includes("xxxxx") &&
      !clean.includes("YOUR_PRIVATE_KEY_HERE")
  );
}

export const GET = withApiErrorHandler(async function GET() {
  try {
    const adminConfigured = Boolean(
      isNonPlaceholder(process.env.FIREBASE_PROJECT_ID) &&
        isNonPlaceholder(process.env.FIREBASE_CLIENT_EMAIL) &&
        isNonPlaceholder(process.env.FIREBASE_PRIVATE_KEY)
    );

    const clientConfigured = Boolean(
      isNonPlaceholder(process.env.NEXT_PUBLIC_FIREBASE_API_KEY) &&
        isNonPlaceholder(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN) &&
        isNonPlaceholder(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID) &&
        isNonPlaceholder(process.env.NEXT_PUBLIC_FIREBASE_APP_ID)
    );

    const nodeVersion =
      typeof process !== "undefined" && typeof process.version === "string"
        ? process.version
        : "unknown";

    const appCheckEnforced = process.env.APP_CHECK_ENFORCED === "true";

    return NextResponse.json({
      ok: true,
      adminConfigured,
      clientConfigured,
      nodeVersion,
      appCheckEnforced,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        adminConfigured: false,
        clientConfigured: false,
        nodeVersion: "unknown",
        appCheckEnforced: false,
      },
      { status: 200 }
    );
  }
}, "/api/health");
