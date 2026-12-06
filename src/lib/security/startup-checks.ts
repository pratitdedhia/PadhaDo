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
