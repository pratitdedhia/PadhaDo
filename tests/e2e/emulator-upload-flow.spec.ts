import { expect, test } from "@playwright/test";

function buildMinimalPdfBuffer(text: string): Buffer {
  const safeText = text.replace(/[()\\]/g, " ");
  const contentStream = `BT\n/F1 12 Tf\n72 720 Td\n(${safeText}) Tj\nET\n`;
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    `5 0 obj\n<< /Length ${Buffer.byteLength(contentStream, "ascii")} >>\nstream\n${contentStream}endstream\nendobj\n`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "ascii"));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, "ascii");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, "ascii");
}

const VIEWPORTS = [
  { name: "mobile-360", width: 360, height: 800 },
  { name: "desktop-1280", width: 1280, height: 800 },
];

test.describe("Weak password rejection on registration", () => {
  for (const vp of VIEWPORTS) {
    test(`rejects weak passwords inline and allows strong password typing at ${vp.name}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/register");

      await page.getByLabel("Email").fill("asha.tester@college.edu");
      await page.getByLabel("Password", { exact: true }).fill("12345678");
      await expect(page.getByText(/Too common/i)).toBeVisible();

      await page.getByLabel("Confirm password").fill("12345678");
      await page.getByRole("checkbox").check();
      await page.getByRole("button", { name: "Sign up free" }).click();

      // Must block sign-up before leaving /register
      await expect(page).toHaveURL(/\/register/);
      await expect(
        page.getByRole("alert").filter({ hasText: /common|sequence/i })
      ).toBeVisible();

      // Email local-part check
      await page.getByLabel("Password", { exact: true }).fill("asha.tester99");
      await expect(page.getByText(/Don't include your email name/i)).toBeVisible();

      // Strong password shows Good/Strong
      await page.getByLabel("Password", { exact: true }).fill("StudyVault!942");
      await expect(page.getByText(/Strong|Good/)).toBeVisible();
    });
  }
});

test.describe("Full Firebase Emulator student journey (mobile & desktop)", () => {
  test.skip(
    process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS !== "true",
    "Requires NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true with Firebase Auth & Firestore Emulators"
  );

  for (const vp of VIEWPORTS) {
    test(`sign up -> create subject -> upload PDF ready -> auto-verify -> profile edits -> delete account (${vp.name})`, async ({
      page,
      request,
    }) => {
      const unique = `${vp.name.replace("-", "_")}_${Date.now()}`;
      const email = `beta_${unique}@example.com`;
      const initialPass = "StudyVault!942";
      const nextPass = "NextVault!842";
      const projectId =
        process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "padhado-ed5b3";

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/register");

      await page.getByLabel("Your name").fill("Asha Beta");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password", { exact: true }).fill(initialPass);
      await page.getByLabel("Confirm password").fill(initialPass);
      await page.getByRole("checkbox").check();
      await page.getByRole("button", { name: "Sign up free" }).click();

      await expect(page).toHaveURL(/\/dashboard/, { timeout: 15000 });

      // Skip onboarding if displayed
      const skipBtn = page.getByRole("button", { name: "Skip" });
      if (await skipBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await skipBtn.click();
      }

      // Create subject -> redirects straight to upload page with visible upload dropzone
      const subjectInput = page.getByLabel("Subject name");
      if (!(await subjectInput.isVisible({ timeout: 1500 }).catch(() => false))) {
        await page.getByRole("button", { name: "New Subject" }).click();
      }
      await subjectInput.fill(`OS ${unique}`);
      await page.getByRole("button", { name: "Create subject" }).click();

      await expect(page).toHaveURL(/\/subjects\/[^/]+\/upload/, { timeout: 15000 });
      await expect(
        page.getByRole("button", { name: "Choose Study Material" })
      ).toBeVisible();

      const rightsBox = page.getByRole("checkbox");
      if (await rightsBox.isVisible({ timeout: 2000 }).catch(() => false)) {
        await rightsBox.check();
      }

      const pdfBytes = buildMinimalPdfBuffer(
        "Process scheduling algorithms SJF Round Robin and Deadlock avoidance via Banker algorithm."
      );
      await page.locator('input[aria-label="Choose files to upload"]').setInputFiles({
        name: "os-notes.pdf",
        mimeType: "application/pdf",
        buffer: pdfBytes,
      });

      await expect(page.getByText(/is ready for topic mapping/i)).toBeVisible({
        timeout: 25000,
      });
      await expect(page.getByText("Ready", { exact: true })).toBeVisible();

      // Open Library: unverified user sees verify prompt with no "reload" hint
      await page.goto("/library");
      await expect(
        page.getByRole("button", { name: "I've verified my email" })
      ).toBeVisible();
      await page.getByRole("button", { name: "Resend verification email" }).click();
      await expect(page.getByText(/Verification link sent/i)).toBeVisible({
        timeout: 10000,
      });

      // Trigger verification link directly in Auth Emulator out-of-band, then verify auto-refresh WITHOUT page reload
      const oobRes = await request.get(
        `http://127.0.0.1:9099/emulator/v1/projects/${projectId}/oobCodes`
      );
      expect(oobRes.ok()).toBe(true);
      const oobJson = (await oobRes.json()) as {
        oobCodes?: Array<{ email?: string; oobLink?: string; requestType?: string }>;
      };
      const match = (oobJson.oobCodes ?? [])
        .reverse()
        .find((c) => c.email === email && c.oobLink);
      expect(match?.oobLink).toBeTruthy();
      await request.get(match!.oobLink!);

      // Tap button without reloading page — banner must disappear automatically
      await page.getByRole("button", { name: "I've verified my email" }).click();
      await expect(
        page.getByRole("button", { name: "I've verified my email" })
      ).toBeHidden({ timeout: 10000 });

      // Profile edits & account deletion in Settings
      await page.goto("/settings");
      await expect(page.getByText("Verified", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Storage & limits" })).toBeVisible();

      await page.getByLabel("Display name").fill("Asha Updated");
      await page.getByRole("button", { name: "Save name" }).click();
      await expect(page.getByText("Display name updated.")).toBeVisible({
        timeout: 10000,
      });

      await page.getByLabel("Current password", { exact: true }).fill(initialPass);
      await page.getByLabel("New password", { exact: true }).fill(nextPass);
      await page.getByLabel("Confirm new password", { exact: true }).fill(nextPass);
      await page.getByRole("button", { name: "Update password" }).click();
      await expect(page.getByText("Password updated successfully.")).toBeVisible({
        timeout: 10000,
      });

      // Delete account using case-insensitive confirmation phrase + new password
      await page
        .getByLabel("Current password to delete account")
        .fill(nextPass);
      await page
        .getByLabel("Confirmation phrase to delete account")
        .fill("delete my account");
      await page.getByRole("button", { name: "Delete my account and all data" }).click();

      await expect(page).toHaveURL(/\/$/, { timeout: 20000 });
    });
  }
});
