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

3. **Firebase Console Setup (`padhado-ed5b3`)**:
   - **Authentication → Sign-in method**: enable **Email/Password** and **Google**; add `localhost` and `127.0.0.1` to **Authorized domains**.
   - **Firestore Database**: create database and deploy rules + vector/composite indexes:
     ```bash
     npx firebase-tools deploy --only firestore:rules,firestore:indexes --project padhado-ed5b3
     ```
   - **App Check** *(recommended for production)*: register reCAPTCHA v3 in Firebase Console → App Check and set `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`.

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
- [x] **Security Headers**: Strict CSP (allowing Firebase/Google Sign-In & local PDF worker), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP, and production HSTS in `src/proxy.ts`.
- [x] **Account Export & Permanent Deletion**: Full JSON data export (`/api/account/export`) and recursive Firestore + optional Storage + Firebase Auth deletion (`/api/account`).
- [x] **No Secrets in Repo or Client Code**: Verified by automated unit audit (`tests/unit/firebase-security-audit.test.ts`); no document contents or tokens logged.

---

## Known Limitations & Next Steps

- **Firestore Emulator Tests Require Java**: `tests/rules/firestore.rules.test.ts` is written for `@firebase/rules-unit-testing`, but running `npm run test:rules` locally requires Java JDK 11+ installed on the host machine.
- **Spark Plan Raw File Retention**: On the free Spark plan (`NEXT_PUBLIC_ENABLE_FIREBASE_STORAGE=false`), raw PDF/image binaries are parsed client-side / in memory rather than retained in Cloud Storage; retrying a file from a previous browser session prompts re-selecting the local file. Upgrading to Blaze and setting `NEXT_PUBLIC_ENABLE_FIREBASE_STORAGE=true` enables `storage.rules` retention.
- **Firestore Vector Index Build Time & Quotas**: Vector `findNearest` queries require `firestore.indexes.json` deployed (with a same-user in-process cosine fallback if the index is still building or running in an emulator), and Spark plan caps Firestore at 50k reads / 20k writes / 1 GiB storage per day.
- **Suggested Next Steps**: Enable App Check enforcement in Firebase Console before public launch, add Playwright authenticated E2E tests using Firebase Auth Emulator, and add PNG fallback icons alongside the SVG PWA icons for older iOS Safari versions.
