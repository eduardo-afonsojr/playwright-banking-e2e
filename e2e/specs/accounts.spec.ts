import { test, expect } from "../fixtures/test";
import { SEED_ACCOUNTS } from "../fixtures/test-data";
import { formatCurrency } from "../../src/lib/format";

test.describe("Accounts dashboard", () => {
  test("lists the user's accounts with their balances and the total", async ({
    dashboardPage,
  }) => {
    const { checking, savings } = SEED_ACCOUNTS;
    await dashboardPage.goto();

    // Only this user's accounts, although other users exist in the database.
    await expect(dashboardPage.accountCards).toHaveCount(2);
    for (const { name, balance } of [checking, savings]) {
      await expect(dashboardPage.balanceOf(name)).toHaveText(
        formatCurrency(balance),
      );
    }
    await expect(dashboardPage.totalBalance).toContainText(
      formatCurrency(checking.balance + savings.balance),
    );
  });

  test("shows the five most recent transactions with a link to the history", async ({
    dashboardPage,
    page,
  }) => {
    await dashboardPage.goto();
    await expect(dashboardPage.recentActivity).toHaveCount(5);

    // Newest first.
    const dates = await dashboardPage.recentActivityDates.allInnerTexts();
    expect(dates).toHaveLength(5);
    expect(dates).toEqual([...dates].sort().reverse());

    await dashboardPage.viewAllActivity.click();
    await expect(page).toHaveURL(/\/history/);
  });
});
