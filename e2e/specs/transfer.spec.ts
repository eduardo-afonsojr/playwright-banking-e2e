import { test, expect } from "../fixtures/test";
import { SEED_ACCOUNTS } from "../fixtures/test-data";
import { formatCurrency } from "../../src/lib/format";
import type { APIRequestContext } from "@playwright/test";

const CHECKING = SEED_ACCOUNTS.checking.name;
const SAVINGS = SEED_ACCOUNTS.savings.name;

/** What the API reports, to check persistence and not just the screen. */
async function getBalances(
  request: APIRequestContext,
): Promise<Record<string, number>> {
  const response = await request.get("/api/accounts");
  expect(response.ok()).toBeTruthy();
  const { accounts } = (await response.json()) as {
    accounts: { name: string; balance: number }[];
  };
  return Object.fromEntries(accounts.map((a) => [a.name, a.balance]));
}

test.describe("Transfers", () => {
  test("moves money between accounts and updates the balances", async ({
    transferPage,
    request,
  }) => {
    const amount = 100;
    const expected = {
      [CHECKING]: SEED_ACCOUNTS.checking.balance - amount,
      [SAVINGS]: SEED_ACCOUNTS.savings.balance + amount,
    };

    await transferPage.goto();
    await transferPage.submitTransfer({
      from: CHECKING,
      to: SAVINGS,
      amount: String(amount),
    });

    await expect(transferPage.successMessage).toHaveText(
      "Transfer completed successfully.",
    );
    // The balances card re-renders in place after the transfer.
    await expect(transferPage.balances).toContainText(
      `${CHECKING}: ${formatCurrency(expected[CHECKING])}`,
    );
    await expect(transferPage.balances).toContainText(
      `${SAVINGS}: ${formatCurrency(expected[SAVINGS])}`,
    );
    expect(await getBalances(request)).toEqual(expected);
  });

  test("rejects a transfer with insufficient funds and keeps balances intact", async ({
    transferPage,
    request,
  }) => {
    await transferPage.goto();
    await transferPage.submitTransfer({
      from: CHECKING,
      to: SAVINGS,
      amount: "999999",
    });

    await expect(transferPage.errorMessage).toHaveText(
      "Insufficient funds in the source account.",
    );

    expect(await getBalances(request)).toEqual({
      [CHECKING]: SEED_ACCOUNTS.checking.balance,
      [SAVINGS]: SEED_ACCOUNTS.savings.balance,
    });
  });

  test("rejects a transfer to the same account", async ({ transferPage }) => {
    await transferPage.goto();
    await transferPage.submitTransfer({
      from: CHECKING,
      to: CHECKING,
      amount: "10",
    });

    await expect(transferPage.errorMessage).toHaveText(
      "Source and destination accounts must be different.",
    );
  });

  test("dashboard shows fresh balances right after a transfer", async ({
    transferPage,
    dashboardPage,
  }) => {
    // Regression test for a user-reported bug: visiting the dashboard primes
    // the client-side router cache, and navigating back to it right after a
    // transfer served the stale cached balances for up to 30 seconds.
    const amount = 50;

    // Prime the cache exactly like a real session: dashboard first.
    await dashboardPage.goto();
    await dashboardPage.nav.goToTransfer();

    await transferPage.submitTransfer({
      from: SAVINGS,
      to: CHECKING,
      amount: String(amount),
    });
    await expect(transferPage.successMessage).toBeVisible();

    // Client-side navigation back to the dashboard must show live data.
    await transferPage.nav.goToDashboard();
    await expect(dashboardPage.balanceOf(CHECKING)).toHaveText(
      formatCurrency(SEED_ACCOUNTS.checking.balance + amount),
    );
    await expect(dashboardPage.balanceOf(SAVINGS)).toHaveText(
      formatCurrency(SEED_ACCOUNTS.savings.balance - amount),
    );
  });

  test("quick-amount buttons fill the amount from the source balance", async ({
    transferPage,
  }) => {
    await transferPage.goto();
    await transferPage.fromSelect.selectOption({ label: CHECKING });

    await transferPage.quickAmount(100).click();
    await expect(transferPage.amountInput).toHaveValue("2500.00");

    await transferPage.quickAmount(25).click();
    await expect(transferPage.amountInput).toHaveValue("625.00");
    // No submit: this spec only verifies the input plumbing.
  });

  test("blocks negative amounts through native form validation", async ({
    transferPage,
  }) => {
    // Negative amounts never reach the API from the UI: the input declares
    // min="0", so the browser blocks submission. The API-level rejection is
    // covered by the unit, integration, and Postman layers.
    await transferPage.goto();
    await transferPage.fromSelect.selectOption({ label: CHECKING });
    await transferPage.toSelect.selectOption({ label: SAVINGS });
    await transferPage.amountInput.fill("-5");
    await transferPage.submitButton.click();

    const rangeUnderflow = await transferPage.amountInput.evaluate(
      (input: HTMLInputElement) => input.validity.rangeUnderflow,
    );
    expect(rangeUnderflow).toBe(true);
    // No request was made, so neither outcome message is shown.
    await expect(transferPage.errorMessage).not.toBeVisible();
    await expect(transferPage.successMessage).not.toBeVisible();
  });
});
