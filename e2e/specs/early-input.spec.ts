import type { Page } from "@playwright/test";
import { formatCurrency } from "../../src/lib/format";
import { test, expect } from "../fixtures/test";
import { ANONYMOUS, SEED_ACCOUNTS, SEED_USER } from "../fixtures/test-data";

/**
 * On a slow connection the forms are on screen before the page's JavaScript
 * has loaded. What the user enters in that moment must not be lost.
 */
const CHECKING = SEED_ACCOUNTS.checking.name;
const SAVINGS = SEED_ACCOUNTS.savings.name;

/** Holds the page's scripts back until the returned function is called. */
async function holdScripts(page: Page): Promise<() => void> {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/_next/static/**/*.js*", async (route) => {
    await released;
    await route.continue();
  });
  return release;
}

test.describe("Using a form before the page has finished loading", () => {
  test("transfers from the account that was chosen", async ({
    transferPage,
    page,
  }) => {
    const releaseScripts = await holdScripts(page);
    await page.goto("/transfer", { waitUntil: "commit" });
    await expect(transferPage.submitButton).toBeVisible();

    // Playwright waits for a disabled field, as a user would.
    const choosing = transferPage.fromSelect.selectOption({ label: SAVINGS });
    // Long enough for the choice to land early if the field accepts it.
    await page.waitForTimeout(300);
    releaseScripts();
    await choosing;
    await page.waitForLoadState("load");
    await transferPage.toSelect.selectOption({ label: CHECKING });
    await transferPage.amountInput.fill("100");
    await transferPage.submitButton.click();

    await expect(transferPage.successMessage).toBeVisible();
    await expect(transferPage.balances).toContainText(
      `${SAVINGS}: ${formatCurrency(SEED_ACCOUNTS.savings.balance - 100)}`,
    );
  });

  test.describe("signed out", () => {
    test.use({ storageState: ANONYMOUS });

    test("keeps a username typed early", async ({
      loginPage,
      dashboardPage,
      page,
    }) => {
      const releaseScripts = await holdScripts(page);
      await page.goto("/login", { waitUntil: "commit" });
      await loginPage.usernameInput.fill(SEED_USER.username);
      releaseScripts();
      await page.waitForLoadState("networkidle");

      await loginPage.passwordInput.fill(SEED_USER.password);
      await expect(loginPage.usernameInput).toHaveValue(SEED_USER.username);
      await loginPage.submitButton.click();

      await expect(dashboardPage.accountCards).toHaveCount(2);
    });
  });
});
