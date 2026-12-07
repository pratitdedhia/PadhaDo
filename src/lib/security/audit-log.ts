import "server-only";
import crypto from "node:crypto";

export type SecurityAuditEvent =
  | "auth_failure"
  | "app_check_failure"
  | "email_unverified"
  | "admin_denied"
  | "rate_limit_hit"
  | "pack_publish"
  | "pack_unpublish"
  | "pack_import"
  | "pack_report"
  | "pack_auto_hidden"
  | "pack_flagged_admin_review"
  | "copyright_report"
  | "admin_action"
  | "auth_sessions_revoked"
  | "account_delete";

function hashIdentifier(value: string | null | undefined): string | null {
  if (!value) return null;
  return crypto.createHash("sha256").update(value).digest("hex").slice(0, 12);
}

/**
 * Emits structured server-side security & moderation audit logs.
 * Strictly avoids logging document text, filenames, raw IPs, emails, or tokens.
 */
export function logSecurityEvent(params: {
  event: SecurityAuditEvent;
  outcome: "allow" | "deny" | "warn" | "error";
  actorUid?: string | null;
  ip?: string | null;
  scope?: string;
  targetId?: string;
  reasonCode?: string;
}): void {
  const payload = {
    ts: new Date().toISOString(),
    type: "security_audit",
    event: params.event,
    outcome: params.outcome,
    actorHash: hashIdentifier(params.actorUid),
    ipHash: hashIdentifier(params.ip),
    scope: params.scope ?? null,
    targetId: params.targetId ?? null,
    reasonCode: params.reasonCode ?? null,
  };

  if (params.outcome === "deny" || params.outcome === "warn" || params.outcome === "error") {
    console.warn(JSON.stringify(payload));
  } else {
    console.info(JSON.stringify(payload));
  }
}
