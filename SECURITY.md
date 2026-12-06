# PadhaDo Security Policy & Threat Model

## Architecture & Trust Boundaries

1. **Tenant Isolation (`users/{uid}/...`)**
   - All private study data (uploaded metadata, extracted text chunks, syllabus topics, PYQs, progress, mastery, quizzes, and usage quotas) lives under `users/{uid}/...`.
   - `firestore.rules` enforces strict owner-only read access and default-denies all top-level collections (`_rateLimits`, `publicPacks`, `blockedPublishers`, `copyrightReports`).
   - All mutating operations and AI calls go through authenticated Next.js App Router API routes backed by the Firebase Admin SDK. Every route derives `uid` exclusively from the verified Firebase ID token (`verifyIdToken(..., true)`), never from request query strings or JSON bodies.

2. **Email Verification, App Check & Admin Claims**
   - Upload, Public Library browsing, publishing, importing, and reporting require `email_verified === true` on the verified Firebase token (Google sign-in satisfies this automatically).
   - Firebase App Check (reCAPTCHA v3) verifies client requests via `X-Firebase-AppCheck` when `APP_CHECK_ENFORCED="true"`, alongside Console enforcement for Cloud Firestore and Authentication.
   - Admin moderation (`admin === true` custom claim) is provisioned offline via `scripts/set-admin-claim.mjs` using the Firebase Admin SDK and verified server-side on every `/api/admin/*` route.

3. **Prompt Injection & XSS Defense (Public Library & User Material)**
   - Both user-uploaded study notes and shared Public Library pack content are treated as untrusted input and isolated inside `<UNTRUSTED_STUDY_MATERIAL>` prompt boundaries.
   - Lessons and pack summaries are rendered exclusively as React plain text (never `dangerouslySetInnerHTML`), and external URLs are stripped from AI lesson text.
   - Public Library snapshots copy only an explicit allowlist of non-sensitive fields and exclude emails, user IDs, original filenames, progress, feedback, and usage records.

4. **Rate Limiting & Trusted Client IP Resolution**
   - PadhaDo enforces transactional per-IP and per-user fixed-window rate limits stored in `_rateLimits` (configured with Firestore TTL on `expiresAt`).
   - PadhaDo targets **Vercel** by default (`TRUSTED_PROXY_PLATFORM=vercel`), reading `x-vercel-forwarded-for` (overwritten at the trusted edge) rather than trusting client-spoofable raw `x-forwarded-for`. Supported configurations:
     - `TRUSTED_PROXY_PLATFORM=vercel` (default): reads `x-vercel-forwarded-for`, falling back to `x-real-ip`.
     - `TRUSTED_PROXY_PLATFORM=cloudflare`: reads `cf-connecting-ip`.
     - `TRUSTED_PROXY_PLATFORM=firebase`: reads the rightmost non-internal hop set by Google Front End in `x-forwarded-for`.

5. **CSP & Security Headers**
   - Every HTML route receives a per-request cryptographic nonce via `src/proxy.ts` (`x-nonce` + `Content-Security-Policy`) with `script-src 'self' 'nonce-...' 'strict-dynamic'` (zero `'unsafe-inline'` scripts).

6. **Audit Logging**
   - Security and moderation events (auth failures, App Check failures, unverified email blocks, rate-limit hits, pack publish/unpublish/import/report/takedown, admin actions) are emitted as structured JSON logs with SHA-256 truncated actor/IP hashes and **never** log document text, filenames, emails, or tokens.

## Reporting a Vulnerability

If you discover a security vulnerability, privacy issue, or data leak:
- Use your repository's private **Security Advisories** channel or contact the deployment's Grievance / Security contact listed on `/contact` with steps to reproduce and affected endpoints.
- Please do not test against other students' accounts or publicly disclose details until we investigate and deploy a fix.
- We aim to acknowledge reports within **48 hours** and resolve verified security issues promptly.
