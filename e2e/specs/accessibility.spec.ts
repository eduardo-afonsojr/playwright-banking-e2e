import { test, expect } from "../fixtures/test";
import { ANONYMOUS, SEED_ACCOUNTS, SEED_USER } from "../fixtures/test-data";

/**
 * Automated WCAG 2.1 A/AA scans (axe-core) of every page, in both themes and
 * including the states a user only sees after acting: success and error
 * messages, active filters, no results.
 *
 * Automated rules catch only part of the real problems. Whether messages are
 * announced to screen readers is covered by the component tests.
 */
const CHECKING = SEED_ACCOUNTS.checking.name;
const SAVINGS = SEED_ACCOUNTS.savings.name;

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`Accessibility, ${colorScheme} theme`, () => {
    test.use({ colorScheme });

    test("dashboard", async ({ dashboardPage, findAccessibilityViolations }) => {
      await dashboardPage.goto();
      expect(await findAccessibilityViolations()).toEqual([]);
    });

    test("transfer, with a success and an error message", async ({
      transferPage,
      findAccessibilityViolations,
    }) => {
      await transferPage.goto();

      await transferPage.submitTransfer({
        from: CHECKING,
        to: SAVINGS,
        amount: "10",
      });
      await expect(transferPage.successMessage).toBeVisible();
      expect(await findAccessibilityViolations()).toEqual([]);

      await transferPage.submitTransfer({
        from: CHECKING,
        to: CHECKING,
        amount: "10",
      });
      await expect(transferPage.errorMessage).toBeVisible();
      expect(await findAccessibilityViolations()).toEqual([]);
    });

    test("history, unfiltered and with no results", async ({
      historyPage,
      findAccessibilityViolations,
    }) => {
      await historyPage.goto();
      expect(await findAccessibilityViolations()).toEqual([]);

      await historyPage.applyFilters({ to: "2000-01-01" });
      await expect(historyPage.emptyState).toBeVisible();
      expect(await findAccessibilityViolations()).toEqual([]);
    });

    test.describe("signed out", () => {
      test.use({ storageState: ANONYMOUS });

      test("login, with an error message", async ({
        loginPage,
        findAccessibilityViolations,
      }) => {
        await loginPage.goto();
        await loginPage.signIn(SEED_USER.username, "wrong-password");
        await expect(loginPage.errorMessage).toBeVisible();
        expect(await findAccessibilityViolations()).toEqual([]);
      });
    });
  });
}
