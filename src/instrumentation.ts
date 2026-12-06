export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { checkProductionSecurityConfig } = await import(
      "@/lib/security/startup-checks"
    );
    checkProductionSecurityConfig(process.env);
  }
}
