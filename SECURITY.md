# PadhaDo Security Policy & Threat Model

## Architecture & Trust Boundaries

1. **Tenant Isolation (`users/{uid}/...`)**
   - All private study data (uploaded metadata, extracted text chunks, syllabus topics, PYQs, progress, mastery, quizzes, and usage quotas) lives under `users/{uid}/...`.
   - `firestore.rules` enforces strict owner-only read access and default-denies all top-level collections (`_rateLimits`, `publicPacks`, `blockedPublishers`, `copyrightReports`).
   - All mutating operations and AI calls go through authenticated Next.js App Router API routes backed by the Firebase Admin SDK. Every route derives `uid` exclusively from the verified Firebase ID token (`verifyIdToken(..., true)`), never from request query strings or JSON bodies.

2. **Email Verification, Password Policy, App Check & Admin Claims**
   - Unverified email/password accounts may create personal subjects and upload/study their own notes under half starter daily quotas (`UNVERIFIED_DAILY_CAPS`); Public Library browsing, publishing, importing, and reporting enforce `email_verified === true` on the Firebase token (Google sign-in satisfies this automatically).
   - **Password rules & Firebase Spark plan limits**: PadhaDo enforces an 8-character minimum plus checks against common passwords, sequential/repeated characters, and the user's email name on sign-up, `/auth/action` password reset, and Settings password change. Because Firebase client Auth talks directly to `identitytoolkit.googleapis.com`, client-side dictionary/sequence checks can be bypassed by direct REST calls unless backed by server/provider enforcement: **Firebase Console → Authentication → Settings → Password policy** (available on the Spark plan in `Require` mode, with Spark's 3,000 DAU / 150 reset emails/day limits) can enforce minimum length and character-class complexity server-side, while full server-side custom dictionary/pwned-password checks require a Firebase Auth blocking function (Identity Platform / Blaze).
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
- Use your repository's private **Security Advisories** channel or email the deployment's monitored Grievance / Security address listed on `/contact` (when configured).
- Please do not test against other students' accounts or publicly disclose details until the operator has investigated and deployed a fix.
- Response commitments apply once the deployment owner configures and staffs the monitored inbox (`NEXT_PUBLIC_CONTACT_EMAIL` / `NEXT_PUBLIC_GRIEVANCE_EMAIL` with `NEXT_PUBLIC_CONTACT_SLA_CONFIRMED=true`).
