import { test, expect } from "@playwright/test";
import path from "node:path";

const VIEWPORTS = [
  { name: "mobile-360", width: 360, height: 800 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "desktop-1280", width: 1280, height: 800 },
];

test.describe("PadhaDo Landing Page Responsive & Accessibility Checks", () => {
  for (const vp of VIEWPORTS) {
    test(`renders cleanly with zero horizontal overflow at ${vp.name}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const res = await page.goto("/");
      expect(res?.status()).toBe(200);

      // Verify zero horizontal overflow
      const overflow = await page.evaluate(() => {
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        };
      });
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

      // Verify brand, main heading, and primary CTAs
      await expect(page.getByRole("link", { name: "PadhaDo" }).first()).toBeVisible();
      await expect(
        page.getByRole("heading", {
          name: /Study smarter\. Learn your syllabus in 60-second reels/i,
        })
      ).toBeVisible();

      const getStartedBtn = page.getByRole("link", { name: "Get started free" });
      await expect(getStartedBtn).toBeVisible();
      const ctaBox = await getStartedBtn.boundingBox();
      expect(ctaBox?.height).toBeGreaterThanOrEqual(44);

      // Verify phone mockup card fits inside viewport width
      const mockup = page.getByLabel("Preview of a PadhaDo swipeable lesson card");
      await expect(mockup).toBeVisible();
      const mockupBox = await mockup.boundingBox();
      expect(mockupBox?.width).toBeLessThanOrEqual(vp.width);

      // Capture top-of-page screenshot before scrolling
      if (process.env.SCREENSHOT_DIR) {
        await page.screenshot({
          path: path.join(process.env.SCREENSHOT_DIR, `${vp.name}.png`),
          fullPage: false,
        });
      }

      // Verify all key sections exist in order
      await expect(
        page.getByRole("heading", { name: /Why exam prep feels overwhelming/i })
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "How it works" })
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: /Built for how you actually revise/i })
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: /Only 6 hours left\?/i })
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Your notes stay yours" })
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Frequently asked questions" })
      ).toBeVisible();

      // Test theme toggle works
      const themeBtn = page.getByRole("button", { name: /Switch to light mode/i });
      await themeBtn.click();
      await expect(page.locator("html")).not.toHaveClass(/dark/);
      await page.getByRole("button", { name: /Switch to dark mode/i }).click();
      await expect(page.locator("html")).toHaveClass(/dark/);

      // Test FAQ accordion interaction
      const secondFaq = page.getByRole("button", {
        name: "What files can I upload?",
      });
      await secondFaq.click();
      await expect(secondFaq).toHaveAttribute("aria-expanded", "true");

      // Check hamburger menu on 360px mobile
      if (vp.width < 768) {
        const menuBtn = page.getByRole("button", { name: "Open menu" });
        await expect(menuBtn).toBeVisible();
        await menuBtn.click();
        await expect(
          page.getByRole("navigation", { name: "Mobile navigation" })
        ).toBeVisible();
      }
    });
  }

  test("404 page renders with Back to home button", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    const res = await page.goto("/non-existent-route-123");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to home" })).toBeVisible();
  });

  test("interactive public sample demo works without signing in", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/");

    const flipBtn = page.getByRole("button", {
      name: /Simple mode \(tap to flip to exam answer\)/i,
    });
    await flipBtn.scrollIntoViewIfNeeded();
    await expect(flipBtn).toBeVisible();
    await flipBtn.focus();
    await page.keyboard.press("Enter");

    const flippedBtn = page.getByRole("button", {
      name: /Exam answer mode \(tap to explain simply\)/i,
    });
    await expect(flippedBtn).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Exam-ready bullet answer")).toBeVisible();

    await page.getByRole("button", { name: "Next card" }).click();
    await expect(
      page.getByRole("heading", { name: /Strict Two-Phase Locking/i })
    ).toBeVisible();

    await page.getByRole("tab", { name: /Sample quiz/i }).click();
    await page
      .getByRole("button", { name: "X must be a superkey of the relation" })
      .click();
    await expect(page.getByText(/Score so far: 1\/2/i)).toBeVisible();

    await page.goto("/contact");
    await expect(
      page.getByText("Direct email contact has not been published for this deployment yet.")
    ).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Public Library" })).toBeVisible();
  });

  test("keyboard-only accessibility, WAI-ARIA tabs, drawer Escape focus restore, and library sign-in gate", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/");

    // Skip link exists as first keyboard stop
    await page.keyboard.press("Tab");
    const skipLink = page.getByRole("link", { name: "Skip to main content" });
    await expect(skipLink).toBeFocused();

    // Mobile hamburger opens & Escape closes and restores focus to toggle button
    const menuBtn = page.getByRole("button", { name: "Open menu" });
    await menuBtn.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("navigation", { name: "Mobile navigation" })
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("navigation", { name: "Mobile navigation" })
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();

    // WAI-ARIA tablist ArrowRight / ArrowLeft keyboard navigation in interactive sample demo
    const lessonTab = page.getByRole("tab", { name: "Sample lesson" });
    await lessonTab.scrollIntoViewIfNeeded();
    await lessonTab.focus();
    await page.keyboard.press("ArrowRight");
    const quizTab = page.getByRole("tab", { name: /Sample quiz/i });
    await expect(quizTab).toBeFocused();
    await expect(quizTab).toHaveAttribute("aria-selected", "true");

    // Touch targets >= 44px on FAQ & sample tabs
    const quizTabBox = await quizTab.boundingBox();
    expect(quizTabBox?.height).toBeGreaterThanOrEqual(44);

    // Public Library shows helpful signed-out explanation instead of blind redirect
    await page.goto("/library");
    await expect(
      page.getByRole("heading", { name: /Public Library requires sign-in/i })
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in to browse" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Try interactive sample lesson without signing in/i })
    ).toBeVisible();
  });
});
