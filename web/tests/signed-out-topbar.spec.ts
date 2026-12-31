import { expect, test } from "@playwright/test";

/*
 * The signed-out top bar on small phones (#3030). "Create account" used to end
 * past the edge of a 360px screen, and `overflow-x: clip` on the page hides
 * that from a scroll-width check, so measure the buttons themselves.
 */
for (const { locale, name } of [
  { locale: "en-US", name: "Create account" },
  { locale: "fr-FR", name: "Créer un compte" },
]) {
  for (const width of [320, 360, 390]) {
    test(`sign-up fits a ${width}px screen in ${locale}`, async ({ browser }) => {
      const context = await browser.newContext({ locale, viewport: { width, height: 740 } });
      try {
        const page = await context.newPage();
        await page.goto("/");
        const button = page.locator(".app-topbar").getByRole("button", { name });
        await expect(button).toBeVisible();
        const clipped = await button.evaluate((el) => el.scrollWidth > el.clientWidth);
        const box = (await button.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.height).toBeGreaterThanOrEqual(40);
        expect(clipped).toBe(false);
      } finally {
        await context.close();
      }
    });
  }
}
