function cleanOptional(value: string | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  if (/^<.*>$/.test(trimmed) || /example\.com$/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export interface SiteLegalConfig {
  operatorName: string;
  contactEmail: string | null;
  copyrightEmail: string | null;
  grievanceOfficerName: string | null;
  grievanceEmail: string | null;
  grievanceAddress: string | null;
  legalLastUpdated: string;
}

export function getSiteLegalConfig(): SiteLegalConfig {
  const contactEmail = cleanOptional(process.env.NEXT_PUBLIC_CONTACT_EMAIL);
  const copyrightEmail =
    cleanOptional(process.env.NEXT_PUBLIC_COPYRIGHT_EMAIL) ?? contactEmail;
  const grievanceEmail =
    cleanOptional(process.env.NEXT_PUBLIC_GRIEVANCE_EMAIL) ?? contactEmail;

  return {
    operatorName:
      cleanOptional(process.env.NEXT_PUBLIC_OPERATOR_NAME) ?? "PadhaDo",
    contactEmail,
    copyrightEmail,
    grievanceOfficerName: cleanOptional(
      process.env.NEXT_PUBLIC_GRIEVANCE_OFFICER_NAME
    ),
    grievanceEmail,
    grievanceAddress: cleanOptional(process.env.NEXT_PUBLIC_GRIEVANCE_ADDRESS),
    legalLastUpdated:
      cleanOptional(process.env.NEXT_PUBLIC_LEGAL_LAST_UPDATED) ?? "2026-12-06",
  };
}
