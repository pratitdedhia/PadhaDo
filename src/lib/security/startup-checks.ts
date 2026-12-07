import { cleanValidEmail } from "@/lib/site-config";

export interface DeploymentReadinessResult {
  ready: boolean;
  appCheckEnforced: boolean;
  recaptchaConfigured: boolean;
  geminiPaidTierConfirmed: boolean;
  contactInboxConfigured: boolean;
  missing: string[];
}

/**
 * Validates critical production security configuration at server startup.
 */
export function checkProductionSecurityConfig(
  env: Record<string, string | undefined> = process.env
): { appCheckEnforced: boolean; warned: boolean } {
  const isProd = env.NODE_ENV === "production";
  const appCheckEnforced = env.APP_CHECK_ENFORCED === "true";

  if (isProd && !appCheckEnforced) {
    console.warn(
      "\n" +
        "========================================================================\n" +
        "[SECURITY WARNING] APP_CHECK_ENFORCED is NOT set to \"true\" in production!\n" +
        "API routes will accept requests without verifying X-Firebase-AppCheck.\n" +
        "Register reCAPTCHA v3 in Firebase App Check, set NEXT_PUBLIC_RECAPTCHA_SITE_KEY,\n" +
        "and set APP_CHECK_ENFORCED=true in your production environment.\n" +
        "========================================================================\n"
    );
    return { appCheckEnforced: false, warned: true };
  }

  return { appCheckEnforced, warned: false };
}

/**
 * Evaluates full production readiness across App Check, Gemini billing/data-use tier,
 * and monitored contact/grievance inbox configuration.
 */
export function evaluateDeploymentReadiness(
  env: Record<string, string | undefined> = process.env
): DeploymentReadinessResult {
  const appCheckEnforced = env.APP_CHECK_ENFORCED === "true";
  const recaptchaConfigured = Boolean((env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY ?? "").trim());
  const geminiPaidTierConfirmed = env.GEMINI_PAID_TIER_CONFIRMED === "true";
  const contactEmail = cleanValidEmail(env.NEXT_PUBLIC_CONTACT_EMAIL);
  const grievanceEmail =
    cleanValidEmail(env.NEXT_PUBLIC_GRIEVANCE_EMAIL) ?? contactEmail;
  const copyrightEmail =
    cleanValidEmail(env.NEXT_PUBLIC_COPYRIGHT_EMAIL) ?? contactEmail;

  const missing: string[] = [];
  if (!appCheckEnforced) missing.push("APP_CHECK_ENFORCED");
  if (!recaptchaConfigured) missing.push("NEXT_PUBLIC_RECAPTCHA_SITE_KEY");
  if (!geminiPaidTierConfirmed) missing.push("GEMINI_PAID_TIER_CONFIRMED");
  if (!contactEmail) missing.push("NEXT_PUBLIC_CONTACT_EMAIL");
  if (!grievanceEmail) missing.push("NEXT_PUBLIC_GRIEVANCE_EMAIL");
  if (!copyrightEmail) missing.push("NEXT_PUBLIC_COPYRIGHT_EMAIL");

  const contactInboxConfigured = Boolean(
    contactEmail && grievanceEmail && copyrightEmail
  );

  return {
    ready: missing.length === 0,
    appCheckEnforced,
    recaptchaConfigured,
    geminiPaidTierConfirmed,
    contactInboxConfigured,
    missing,
  };
}
