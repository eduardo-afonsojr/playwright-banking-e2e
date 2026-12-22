import { test, expect } from "../fixtures/test";
import { ANONYMOUS } from "../fixtures/test-data";

/**
 * Cross-cutting UI concerns: theming, navigation state, loading states and
 * page titles.
 */

test.describe("Theming", () => {
  test("uses the light theme by default", async ({ page }) => {
    await page.goto("/");
    const background = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    );
    expect(background).toBe("rgb(244, 245, 248)");
  });

  test("follows the OS dark-mode preference", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    const background = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    );
    expect(background).toBe("rgb(15, 17, 21)");
  });
});

test.describe("Navigation", () => {
  test("highlights the section the user is on", async ({ historyPage }) => {
    const { nav } = historyPage;

    await historyPage.goto();
    await expect(nav.historyLink).toHaveAttribute("aria-current", "page");
    await expect(nav.dashboardLink).not.toHaveAttribute("aria-current");

    await nav.goToDashboard();
    await expect(nav.dashboardLink).toHaveAttribute("aria-current", "page");
  });
});

test.describe("Loading states", () => {
  test("streams a skeleton while a slow navigation loads", async ({
    page,
    dashboardPage,
    historyPage,
  }) => {
    await dashboardPage.goto();

    // Delay only the React Server Component payload of the history page:
    // locally the round trip is too fast to ever observe the skeleton, so
    // the test manufactures the latency it needs to pin the state down.
    // Prefetches go through untouched, because they are what brings the
    // skeleton to the browser before the click.
    await page.route("**/history*", async (route) => {
      const headers = route.request().headers();
      if (headers["rsc"] && !headers["next-router-prefetch"]) {
        await new Promise((resolve) => setTimeout(resolve, 700));
      }
      await route.continue();
    });

    await dashboardPage.nav.goToHistory();
    await expect(historyPage.loadingSkeleton).toBeVisible();

    // The real content replaces the skeleton once the payload arrives.
    await expect(historyPage.table).toBeVisible();
    await expect(historyPage.loadingSkeleton).not.toBeVisible();
  });
});

test.describe("Page titles", () => {
  test("each page sets its own document title", async ({
    page,
    transferPage,
    historyPage,
  }) => {
    await page.goto("/");
    await expect(page).toHaveTitle("Dashboard · Mini Bank");

    await transferPage.goto();
    await expect(page).toHaveTitle("Transfer · Mini Bank");

    await historyPage.goto();
    await expect(page).toHaveTitle("History · Mini Bank");
  });

  test.describe("signed out", () => {
    test.use({ storageState: ANONYMOUS });

    test("the login page sets its title", async ({ loginPage, page }) => {
      await loginPage.goto();
      await expect(page).toHaveTitle("Sign in · Mini Bank");
    });
  });
});
