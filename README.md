# PadhaDo (StudyReels)

Mobile-first PWA where students upload their college notes and past-year question papers (PYQs), see which topics matter most, and revise in Instagram-Reels-style vertical swipe cards.

---

## Tech Stack

- **Frontend / Backend**: Next.js 16 (App Router), TypeScript, Tailwind CSS
- **Auth & Database (Firebase Spark Free Plan)**: Firebase Auth (Email/Password + Google), Cloud Firestore (`users/{uid}/...` hierarchy + `firestore.rules` + vector search `findNearest` with `dimension: 768`)
- **Document Extraction**: Client-side `pdfjs-dist` (local `/pdf.worker.min.mjs`), `mammoth` (DOCX), `jszip` (PPTX), plus server-side Gemini multimodal OCR for scanned pages and images
- **AI Provider**: Gemini API (`@google/genai`) behind `src/lib/ai/provider.ts` (`gemini-3.5-flash-lite` + `gemini-embedding-001` at `768` dimensions)
- **Validation & Testing**: Zod, Vitest, `@firebase/rules-unit-testing`, Playwright

---

## Setup Instructions

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure `.env.local`** (copy from `.env.example`, never commit `.env.local`):
   | Variable | Scope | Description |
   |---|---|---|
   | `NEXT_PUBLIC_FIREBASE_API_KEY` | Client | Firebase Web App API key |
   | `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Client | `<project-id>.firebaseapp.com` |
   | `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Client | Firebase project ID (`padhado-ed5b3`) |
   | `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Client | Firebase storage bucket |
   | `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Client | Messaging sender ID |
   | `NEXT_PUBLIC_FIREBASE_APP_ID` | Client | Web App ID |
   | `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` | Client | Optional App Check reCAPTCHA v3 site key |
   | `NEXT_PUBLIC_ENABLE_FIREBASE_STORAGE` | Client | Keep `false` on free Spark plan |
   | `NEXT_PUBLIC_APP_URL` | Client | `http://localhost:3000` |
   | `FIREBASE_PROJECT_ID` | Server | Service account `project_id` |
   | `FIREBASE_CLIENT_EMAIL` | Server | Service account `client_email` |
   | `FIREBASE_PRIVATE_KEY` | Server | Service account `private_key` (with `\n`) |
   | `GEMINI_API_KEY` | Server | Server-only Gemini API key |
   | `GEMINI_MODEL` | Server | Default `gemini-3.5-flash-lite` |
   | `GEMINI_EMBEDDING_MODEL` | Server | Default `gemini-embedding-001` |
   | `GEMINI_PAID_TIER_CONFIRMED` | Server | Set `"true"` after confirming Paid Services billing (required for non-training privacy & EEA/UK/CH compliance) |
   | `APP_CHECK_ENFORCED` | Server | Set `"true"` in production to require `X-Firebase-AppCheck` tokens |
   | `TRUSTED_PROXY_PLATFORM` | Server | `"vercel"` (default), `"cloudflare"`, or `"firebase"` for IP rate limits |
   | `NEXT_PUBLIC_CONTACT_EMAIL` / `NEXT_PUBLIC_GRIEVANCE_EMAIL` / `NEXT_PUBLIC_COPYRIGHT_EMAIL` | Client | Monitored support, grievance, and copyright contact emails (`npm run check:deploy` validates readiness) |
   | `NEXT_PUBLIC_CONTACT_SLA_CONFIRMED` | Client | Set `"true"` only when monitored inbox staffing supports advertised turnaround timelines |

3. **Firebase Console Setup (`padhado-ed5b3`)**:
   - **Authentication → Sign-in method & Password Policy**:
     - Enable **Email/Password** and **Google**; add `localhost` and `127.0.0.1` to **Authorized domains**.
     - *(Recommended)* In **Authentication → Settings → Password policy** (available on the free Spark plan in `Require` mode; Spark Auth caps at 3,000 DAU / 150 reset emails/day), enable minimum 8 characters + complexity rules. Note: PadhaDo's UI enforces common-password, sequence, and email-name checks on sign-up, password reset (`/auth/action`), and password change; Firebase Password Policy adds server-side length/complexity enforcement, whereas custom dictionary blocking on direct REST calls would require Identity Platform blocking functions (Blaze).
     - *(Optional for custom password-reset UI)* In **Authentication → Templates → Customize action URL**, point to `https://<your-domain>/auth/action` so password reset links use PadhaDo's strength checker.
   - **Firestore Database (Required Indexes & Rules)**: create a Firestore database and deploy `firestore.rules` + `firestore.indexes.json` (**required** before vector search `findNearest` works):
     ```bash
     npx firebase-tools deploy --only firestore:rules,firestore:indexes --project padhado-ed5b3
     ```
   - **Firestore TTL Policy for Rate Limits**: in Google Cloud / Firebase Console (**Firestore → Time-to-live**), create a TTL policy on collection group `_rateLimits` targeting field `expiresAt` so expired rate-limit bucket documents are automatically purged.
   - **App Check (reCAPTCHA v3)** *(strongly recommended — roll out in two steps so live users are never locked out)*:
     1. Open [Google reCAPTCHA Admin Console](https://www.google.com/recaptcha/admin/create), choose **Score based (v3)**, add your production domain(s) (and `localhost` for local testing if needed), and copy both the **Site key** and **Secret key**.
     2. In **Firebase Console → Build → App Check → Apps**, register your PadhaDo web app with **reCAPTCHA v3**, paste the reCAPTCHA **Secret key**, and set a token TTL (e.g. `1 hour`).
     3. **Step A (Client tokens first — keep `APP_CHECK_ENFORCED=false`)**: Set `NEXT_PUBLIC_RECAPTCHA_SITE_KEY=<your-recaptcha-v3-site-key>` in Vercel Project Settings → Environment Variables, redeploy, and verify in **Firebase Console → Build → App Check → APIs** that requests begin showing verified App Check tokens. (`NEXT_PUBLIC_*` keys are baked into the client bundle at build time, so a redeploy is required after setting it.)
     4. **Step B (Enforce only after Step A is verified)**: In Vercel Project Settings → Environment Variables, set `APP_CHECK_ENFORCED=true` and redeploy; then in **Firebase Console → Build → App Check → APIs**, click **Enforce** on **Cloud Firestore** and **Authentication**. Enabling `APP_CHECK_ENFORCED=true` before `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` is active on clients will reject authenticated requests with `401`.
     5. In production, if `APP_CHECK_ENFORCED` is not `"true"`, server startup emits a prominent security warning in logs.
   - **Admin Moderator Claims**:
     Assign moderator custom claims strictly from the server CLI (never from web UI):
     ```bash
     node scripts/set-admin-claim.mjs --email moderator@example.com
     ```

4. **Run the app**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

5. **Demo Reference Data**:
   Sample syllabus, grounded lesson, and PYQ reference pack is provided in [seed/demo-study-pack.json](seed/demo-study-pack.json).

---

## Test Commands

- `npm test` — Vitest unit & security audit suite
- `npm run test:rules` — Firestore Emulator security rules tests (requires Java JDK 11+)
- `npm run test:e2e` — Playwright mobile/tablet/desktop responsive & accessibility checks
- `npm run lint` — ESLint
- `npm run build` — Next.js production build

---

## Security Checklist (Implemented)

- [x] **Managed Auth & Server Token Verification**: Firebase Auth (Email + Google); all API routes verify the Firebase ID token via `firebase-admin` (`verifyIdToken`) and never trust client-supplied `uid`.
- [x] **Per-User Data Isolation**: All user data lives under `users/{uid}/...`; `firestore.rules` defaults to deny all and restricts reads/writes to `request.auth.uid == userId`.
- [x] **Server-Controlled Fields Protected**: `usage`, `documents`, `jobs`, `chunks`, `topics`, `papers`, `questions`, `lessons`, `quizzes`, `quizAttempts`, `streakCount`, `documentCount`, `leitnerBox`, `masteryPct`, and `nextReviewAt` reject client writes in `firestore.rules`.
- [x] **Input & File Content Validation**: Zod schemas on every API route; magic-byte + OOXML internal inspection (`detectFileTypeByContent`), 25 MB/file and 20 files/subject caps.
- [x] **Prompt-Injection Defence & Grounding**: Document text wrapped in `<UNTRUSTED_STUDY_MATERIAL>` delimiters with explicit ignore-instructions directives, zero model tools/secrets, `sourceCitations` (`file + page`) required, and `insufficientMaterial` handling.
- [x] **Rate Limiting & Daily Caps**: Transactional Firestore rate limits (`_rateLimits/{hash}`) per-IP and per-user, plus daily AI/upload quotas (`users/{uid}/usage/{date}`).
- [x] **Security Headers**: Nonce-based script CSP (`'strict-dynamic'`, zero `'unsafe-inline'` scripts) per request via `src/proxy.ts` + `src/app/layout.tsx`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP, and production HSTS.
- [x] **Verified Email, App Check & Admin Claims**: Uploads, Public Library browsing/publishing/importing enforce `email_verified`; `APP_CHECK_ENFORCED` verifies `X-Firebase-AppCheck`; `/admin` and `/api/admin/*` require custom claim `admin === true`.
- [x] **Public Library Opt-In & Moderation**: `publicPacks` is client deny-all (`allow read, write: if false`), snapshots copy allowlisted fields only (no emails, UIDs, or filenames), linked subjects share pack content without duplicating chunks, and distinct-reporter auto-hide + admin takedown protect users.
- [x] **Structured Security Audit Logs & `SECURITY.md`**: Auth failures, rate-limit hits, library publish/unpublish/import/report events, and admin moderation actions log structured redacted events; threat model & disclosure documented in [SECURITY.md](SECURITY.md).
- [x] **Account Export & Permanent Deletion**: Full JSON data export (`/api/account/export`) and recursive Firestore + optional Storage + Firebase Auth deletion (`/api/account`), plus local IndexedDB & Cache Storage cleanup on sign-out/deletion.
- [x] **No Secrets in Repo or Client Code**: Verified by automated unit audit (`tests/unit/firebase-security-audit.test.ts`); no document contents or tokens logged.

---

## Known Limitations & Operational Notes

- **Spark Plan Raw File Retention**: On the free Spark plan (`NEXT_PUBLIC_ENABLE_FIREBASE_STORAGE=false`), raw PDF/image binaries are parsed client-side / in memory rather than retained in Cloud Storage; retrying a file from a previous browser session prompts re-selecting the local file.
- **Firestore Indexes & Quotas**: Vector `findNearest` queries and Public Library filters require `firestore.indexes.json` deployed (outside emulators, unindexed vector search fails closed with `"Search index is not ready"`). Spark plan caps Firestore at 50k reads / 20k writes / 1 GiB storage per day.
- **Editable Fork Step**: Linked library subjects are read-only; *"Make my own editable copy"* is proposed cleanly as a later step once chunked copy quotas are budgeted.
