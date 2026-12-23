import { test, expect } from "../fixtures/test";
import {
  ANONYMOUS,
  SEED_ACCOUNTS,
  SEED_TRANSFERS,
  SEED_USER,
} from "../fixtures/test-data";
import { formatCurrency } from "../../src/lib/format";

const CHECKING = SEED_ACCOUNTS.checking.name;
const SAVINGS = SEED_ACCOUNTS.savings.name;

/**
 * The browser's Back button restores pages from the router's cache instead of
 * asking the server again. That is fine for reading, but in a bank it must
 * never bring back balances from before a transfer, or from before a logout.
 */
test.describe("Browser Back button", () => {
  test("shows the new balances on the dashboard after a transfer", async ({
    dashboardPage,
    transferPage,
    page,
  }) => {
    await dashboardPage.goto();
    await dashboardPage.nav.goToTransfer();
    await transferPage.submitTransfer({
      from: CHECKING,
      to: SAVINGS,
      amount: "100",
    });
    await expect(transferPage.successMessage).toBeVisible();

    await page.goBack();

    await expect(dashboardPage.balanceOf(CHECKING)).toHaveText(
      formatCurrency(SEED_ACCOUNTS.checking.balance - 100),
    );
    await expect(dashboardPage.balanceOf(SAVINGS)).toHaveText(
      formatCurrency(SEED_ACCOUNTS.savings.balance + 100),
    );
  });

  test("shows the new transaction in the history after a transfer", async ({
    historyPage,
    transferPage,
    page,
  }) => {
    await historyPage.goto();
    await historyPage.nav.goToTransfer();
    await transferPage.submitTransfer({
      from: CHECKING,
      to: SAVINGS,
      amount: "100",
    });
    await expect(transferPage.successMessage).toBeVisible();

    await page.goBack();

    // One transfer adds two entries: a debit and a credit.
    await expect(historyPage.pageInfo).toContainText(
      `of ${SEED_TRANSFERS.length * 2 + 2}`,
    );
  });

  test.describe("after signing out", () => {
    // Signs in by itself: logging out ends the session for good, and the
    // worker's session is shared by the other tests.
    test.use({ storageState: ANONYMOUS });

    test("does not bring the account back", async ({
      loginPage,
      dashboardPage,
      page,
    }) => {
      await loginPage.goto();
      await loginPage.signIn(SEED_USER.username, SEED_USER.password);
      await expect(dashboardPage.accountCards).toHaveCount(2);
      await dashboardPage.nav.logout();
      await expect(loginPage.heading).toBeVisible();

      await page.goBack();

      await expect(loginPage.heading).toBeVisible();
      await expect(dashboardPage.accountCards).toHaveCount(0);
    });
  });
});
