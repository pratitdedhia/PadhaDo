export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const {
      checkProductionSecurityConfig,
      evaluateDeploymentReadiness,
    } = await import("@/lib/security/startup-checks");
    checkProductionSecurityConfig(process.env);
    if (process.env.NODE_ENV === "production") {
      const readiness = evaluateDeploymentReadiness(process.env);
      if (!readiness.geminiPaidTierConfirmed || !readiness.contactInboxConfigured) {
        console.warn(
          `[DEPLOYMENT READINESS WARNING] Missing production requirements: ${readiness.missing.join(", ")}`
        );
      }
    }
  }
}
