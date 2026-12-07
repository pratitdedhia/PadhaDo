export function buildSecurityHeaders(options?: {
  isDev?: boolean;
  nonce?: string;
}) {
  const isDev = options?.isDev ?? process.env.NODE_ENV !== "production";
  const nonce = options?.nonce || Buffer.from(crypto.randomUUID()).toString("base64");
  const emulatorConnectSrc =
    process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true"
      ? " http://127.0.0.1:9099 http://127.0.0.1:8080 http://localhost:9099 http://localhost:8080"
      : "";

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""} https://apis.google.com https://accounts.google.com https://*.firebaseapp.com https://www.google.com https://www.gstatic.com https://www.recaptcha.net`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.googleusercontent.com https://www.gstatic.com https://firebasestorage.googleapis.com",
    "font-src 'self' data:",
    `connect-src 'self'${emulatorConnectSrc} https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firebaseappcheck.googleapis.com https://accounts.google.com https://www.google.com https://www.gstatic.com https://www.recaptcha.net`,
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://www.google.com https://www.recaptcha.net",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  const headers: Record<string, string> = {
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    "X-DNS-Prefetch-Control": "off",
  };

  if (!isDev) {
    headers["Strict-Transport-Security"] =
      "max-age=63072000; includeSubDomains; preload";
  }

  return headers;
}
