import { test, expect } from "../fixtures/test";
import { SEED_ACCOUNTS, SEED_TRANSFERS } from "../fixtures/test-data";
import { TRANSACTIONS_PAGE_SIZE } from "../../src/lib/pagination";

const CHECKING = SEED_ACCOUNTS.checking.name;
const SAVINGS = SEED_ACCOUNTS.savings.name;
/** Every transfer is recorded twice: a debit and a credit. */
const SEEDED_ENTRIES = SEED_TRANSFERS.length * 2;

/** YYYY-MM-DD for `days` days ago, in UTC (matches how dates render). */
function isoDaysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

test.describe("Transaction history", () => {
  test("shows the first page of history by default", async ({
    historyPage,
  }) => {
    await historyPage.goto();

    await expect(historyPage.rows).toHaveCount(TRANSACTIONS_PAGE_SIZE);
    await expect(historyPage.pageInfo).toHaveText(
      `Showing 1-${TRANSACTIONS_PAGE_SIZE} of ${SEEDED_ENTRIES}`,
    );
    await expect(historyPage.pageNumber).toHaveText("Page 1 of 2");
    await expect(historyPage.prevPage).toHaveAttribute("aria-disabled", "true");
    // More than one page exists, so Next must be an actionable link.
    await expect(historyPage.nextPage).not.toHaveAttribute("aria-disabled");
  });

  test("navigates between pages, keeping row order stable", async ({
    historyPage,
  }) => {
    await historyPage.goto();
    const firstPageDates = await historyPage.rowDates();

    await historyPage.goToNextPage();
    await expect(historyPage.page).toHaveURL(/[?&]page=2/);
    await expect(historyPage.pageNumber).toHaveText("Page 2 of 2");
    await expect(historyPage.nextPage).toHaveAttribute("aria-disabled", "true");

    await expect(historyPage.rows).toHaveCount(
      SEEDED_ENTRIES - TRANSACTIONS_PAGE_SIZE,
    );

    // Newest-first order continues across the page boundary.
    const dates = [...firstPageDates, ...(await historyPage.rowDates())];
    expect(dates).toEqual([...dates].sort().reverse());

    await historyPage.goToPreviousPage();
    await expect(historyPage.pageNumber).toHaveText("Page 1 of 2");
    await expect(historyPage.rows).toHaveCount(TRANSACTIONS_PAGE_SIZE);
  });

  test("offers clear-filters whenever a filter is active", async ({
    historyPage,
  }) => {
    await historyPage.goto();

    // No filters yet: nothing to clear.
    await expect(historyPage.clearFilters).not.toBeVisible();

    // With an active filter (and results on screen), the escape hatch shows.
    await historyPage.applyFilters({ account: CHECKING });
    await expect(historyPage.rows).not.toHaveCount(0);
    await expect(historyPage.clearFilters).toBeVisible();

    await historyPage.clearFilters.click();
    await expect(historyPage.page).toHaveURL(/\/history$/);
    await expect(historyPage.rows).toHaveCount(TRANSACTIONS_PAGE_SIZE);
    await expect(historyPage.clearFilters).not.toBeVisible();
  });

  test("disables pagination when everything fits one page", async ({
    historyPage,
  }) => {
    await historyPage.goto();
    await historyPage.applyFilters({ account: SAVINGS });

    await expect(historyPage.pageNumber).toContainText("Page 1 of 1");
    await expect(historyPage.prevPage).toHaveAttribute("aria-disabled", "true");
    await expect(historyPage.nextPage).toHaveAttribute("aria-disabled", "true");
  });

  test("filters by account", async ({ historyPage }) => {
    await historyPage.goto();
    await historyPage.applyFilters({ account: SAVINGS });

    // Filter state survives the reload and lands in the URL (linkable).
    await expect(historyPage.page).toHaveURL(/accountId=/);

    await expect(historyPage.rows).toHaveCount(SEED_TRANSFERS.length);
    for (const row of await historyPage.rows.all()) {
      await expect(historyPage.rowAccountName(row)).toHaveText(SAVINGS);
    }
  });

  test("filters by date range", async ({ historyPage }) => {
    // Leaves the oldest seeded transfer (35 days ago) out of the range.
    const from = isoDaysAgo(30);
    const to = isoDaysAgo(1);

    await historyPage.goto();
    await historyPage.applyFilters({ from, to });

    const expected = SEED_TRANSFERS.filter(
      (transfer) => transfer.daysAgo <= 30 && transfer.daysAgo >= 1,
    ).length;
    await expect(historyPage.rows).toHaveCount(expected * 2);

    for (const date of await historyPage.rowDates()) {
      expect(date >= from && date <= to).toBe(true);
    }
  });

  test("combines account and date filters", async ({ historyPage }) => {
    const from = isoDaysAgo(30);
    const to = isoDaysAgo(1);

    await historyPage.goto();
    await historyPage.applyFilters({ account: CHECKING, from, to });

    const expected = SEED_TRANSFERS.filter(
      (transfer) => transfer.daysAgo <= 30 && transfer.daysAgo >= 1,
    ).length;
    // Every transfer touches both accounts (one debit, one credit), so a
    // single-account view shows exactly one row per transfer in range.
    await expect(historyPage.rows).toHaveCount(expected);
    for (const row of await historyPage.rows.all()) {
      await expect(historyPage.rowAccountName(row)).toHaveText(CHECKING);
    }
  });

  test("shows an empty state when no transactions match", async ({
    historyPage,
  }) => {
    await historyPage.goto();
    await historyPage.applyFilters({
      from: isoDaysAgo(365),
      to: isoDaysAgo(300),
    });

    await expect(historyPage.emptyState).toBeVisible();
    await expect(historyPage.rows).toHaveCount(0);

    // The empty state offers a way back to the unfiltered view.
    await historyPage.clearFilters.click();
    await expect(historyPage.rows).not.toHaveCount(0);
  });
});
