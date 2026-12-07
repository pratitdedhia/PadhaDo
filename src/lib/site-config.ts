const PLACEHOLDER_EMAIL_DOMAINS = [
  "example.com",
  "example.org",
  "example.net",
  "test.com",
  "localhost",
];

function cleanOptional(value: string | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  if (/^<.*>$/.test(trimmed) || /^your-/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function cleanValidEmail(value: string | undefined): string | null {
  const cleaned = cleanOptional(value);
  if (!cleaned) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned)) {
    return null;
  }
  const domain = cleaned.split("@")[1]?.toLowerCase() ?? "";
  if (
    PLACEHOLDER_EMAIL_DOMAINS.some(
      (d) => domain === d || domain.endsWith(`.${d}`)
    )
  ) {
    return null;
  }
  return cleaned;
}

export interface SiteLegalConfig {
  operatorName: string;
  contactEmail: string | null;
  copyrightEmail: string | null;
  grievanceOfficerName: string | null;
  grievanceEmail: string | null;
  grievanceAddress: string | null;
  legalLastUpdated: string;
  contactSlaConfirmed: boolean;
}

export function getSiteLegalConfig(
  env: Record<string, string | undefined> = process.env
): SiteLegalConfig {
  const contactEmail = cleanValidEmail(env.NEXT_PUBLIC_CONTACT_EMAIL);
  const copyrightEmail =
    cleanValidEmail(env.NEXT_PUBLIC_COPYRIGHT_EMAIL) ?? contactEmail;
  const grievanceEmail =
    cleanValidEmail(env.NEXT_PUBLIC_GRIEVANCE_EMAIL) ?? contactEmail;
  const contactSlaConfirmed = Boolean(
    contactEmail &&
      grievanceEmail &&
      (env.NEXT_PUBLIC_CONTACT_SLA_CONFIRMED ?? "").trim().toLowerCase() === "true"
  );

  return {
    operatorName: cleanOptional(env.NEXT_PUBLIC_OPERATOR_NAME) ?? "PadhaDo",
    contactEmail,
    copyrightEmail,
    grievanceOfficerName: cleanOptional(env.NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME),
    grievanceEmail,
    grievanceAddress: cleanOptional(env.NEXT_PUBLIC_GRIEVANCE_ADDRESS),
    legalLastUpdated:
      cleanOptional(env.NEXT_PUBLIC_LEGAL_LAST_UPDATED) ?? "2026-12-07",
    contactSlaConfirmed,
  };
}
