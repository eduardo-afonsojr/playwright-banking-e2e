import type { Locator, Page } from "@playwright/test";
import { test, expect } from "../fixtures/test";
import { ANONYMOUS } from "../fixtures/test-data";

/**
 * Layout checks that only a real browser can answer. They run at the desktop
 * and phone sizes defined in playwright.config.ts.
 */

/** How many pixels of the page are hidden past the right edge. */
function sidewaysOverflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
}

/**
 * Compares positions instead of using toBeVisible(), which passes for content
 * that is rendered but sits outside the screen or is clipped by its parent.
 */
async function expectInsideScreenWidth(locator: Locator): Promise<void> {
  const box = await locator.boundingBox();
  const screen = locator.page().viewportSize();
  expect(box, `${locator} should be rendered`).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(screen!.width);
}

test.describe("Responsive layout", () => {
  test("the dashboard fits the screen width", async ({
    dashboardPage,
    page,
  }) => {
    await dashboardPage.goto();
    expect(await sidewaysOverflow(page)).toBe(0);
  });

  test("the transfer page fits the screen width", async ({
    transferPage,
    page,
  }) => {
    await transferPage.goto();
    expect(await sidewaysOverflow(page)).toBe(0);
  });

  test("the history fits the screen width", async ({ historyPage, page }) => {
    await historyPage.goto();
    expect(await sidewaysOverflow(page)).toBe(0);
  });

  test("keeps every navigation control on screen", async ({
    dashboardPage,
  }) => {
    const { nav } = dashboardPage;
    await dashboardPage.goto();
    for (const control of [
      nav.dashboardLink,
      nav.transferLink,
      nav.historyLink,
      nav.logoutButton,
    ]) {
      await expectInsideScreenWidth(control);
    }
  });

  test("keeps Log out next to the user name on the narrowest phones", async ({
    dashboardPage,
    page,
  }) => {
    const { nav } = dashboardPage;
    await page.setViewportSize({ width: 320, height: 640 });
    await dashboardPage.goto();

    const user = await nav.userName.boundingBox();
    const logout = await nav.logoutButton.boundingBox();
    // Same row: the button starts above the point where the name ends.
    expect(logout!.y).toBeLessThan(user!.y + user!.height);
    await expectInsideScreenWidth(nav.logoutButton);
  });

  test("keeps the amount of every transaction on screen", async ({
    historyPage,
  }) => {
    await historyPage.goto();
    for (const row of await historyPage.rows.all()) {
      await expectInsideScreenWidth(historyPage.rowAmount(row));
    }
  });

  test.describe("signed out", () => {
    test.use({ storageState: ANONYMOUS });

    test("the login page fits the screen width", async ({ loginPage, page }) => {
      await loginPage.goto();
      expect(await sidewaysOverflow(page)).toBe(0);
    });
  });
});
