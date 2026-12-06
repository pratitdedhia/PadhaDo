/**
 * Sanitizes untrusted strings for safe display and storage.
 * Strips null bytes and ASCII control characters (preserving tabs/newlines when desired).
 */
export function sanitizePlainText(input: string, maxLength = 500): string {
  return input
    .replace(/\0/g, "")
    .replace(/[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .trim()
    .slice(0, maxLength);
}

/**
 * Strips path separators and unsafe characters from user-supplied filenames
 * for display only. Actual storage keys always use randomized UUIDs.
 */
export function sanitizeDisplayFilename(filename: string): string {
  const base = filename.split(/[\\/]/).pop() || "document";
  const cleaned = base
    .replace(/[\x00-\x1F\x7F<>:"|?*]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || "document").slice(0, 200);
}

/**
 * Returns a safe user-facing error message without leaking stack traces,
 * SQL errors, file paths, or internal provider details.
 */
export function toPublicErrorMessage(
  err: unknown,
  fallback = "Something went wrong. Please try again."
): string {
  if (err && typeof err === "object" && "publicMessage" in err) {
    const msg = (err as { publicMessage?: unknown }).publicMessage;
    if (typeof msg === "string" && msg.length > 0) return msg;
  }
  return fallback;
}
