#!/usr/bin/env node
/**
 * Deployment readiness check for production releases.
 * Fails (exit 1) when required security, privacy/billing, or monitored contact configuration is missing.
 */
import process from "node:process";

const PLACEHOLDER_EMAIL_DOMAINS = [
  "example.com",
  "example.org",
  "example.net",
  "test.com",
  "localhost",
];

function isValidConfiguredEmail(value) {
  const trimmed = (value ?? "").trim();
  if (!trimmed || /^<.*>$/.test(trimmed) || trimmed.startsWith("your-")) {
    return false;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
    return false;
  }
  const domain = trimmed.split("@")[1]?.toLowerCase() ?? "";
  return !PLACEHOLDER_EMAIL_DOMAINS.some(
    (d) => domain === d || domain.endsWith(`.${d}`)
  );
}

const errors = [];

if (process.env.APP_CHECK_ENFORCED !== "true") {
  errors.push("APP_CHECK_ENFORCED must be \"true\" in production.");
}
if (!(process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY ?? "").trim()) {
  errors.push("NEXT_PUBLIC_RECAPTCHA_SITE_KEY must be set before enabling App Check.");
}
if (process.env.GEMINI_PAID_TIER_CONFIRMED !== "true") {
  errors.push(
    "GEMINI_PAID_TIER_CONFIRMED must be \"true\" after confirming Google Gemini Paid Services billing (required for non-training privacy terms and EEA/UK/CH compliance)."
  );
}
if (!isValidConfiguredEmail(process.env.NEXT_PUBLIC_CONTACT_EMAIL)) {
  errors.push("NEXT_PUBLIC_CONTACT_EMAIL must be a valid monitored email address.");
}
if (!isValidConfiguredEmail(process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL ?? process.env.NEXT_PUBLIC_CONTACT_EMAIL)) {
  errors.push("NEXT_PUBLIC_GRIEVANCE_EMAIL (or NEXT_PUBLIC_CONTACT_EMAIL) must be a valid monitored email address.");
}
if (!isValidConfiguredEmail(process.env.NEXT_PUBLIC_COPYRIGHT_EMAIL ?? process.env.NEXT_PUBLIC_CONTACT_EMAIL)) {
  errors.push("NEXT_PUBLIC_COPYRIGHT_EMAIL (or NEXT_PUBLIC_CONTACT_EMAIL) must be a valid monitored email address.");
}
if (!(process.env.NEXT_PUBLIC_OPERATOR_NAME ?? "").trim()) {
  errors.push("NEXT_PUBLIC_OPERATOR_NAME should identify the operator/entity.");
}

if (errors.length > 0) {
  console.error("[DEPLOY READINESS FAILED]");
  for (const err of errors) {
    console.error(` - ${err}`);
  }
  process.exit(1);
}

console.log("[DEPLOY READINESS OK] App Check, Gemini Paid Tier flag, and monitored contact configuration are present.");
