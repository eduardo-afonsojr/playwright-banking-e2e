import type { Locator, Page } from "@playwright/test";
import { NavBar } from "./components/NavBar";

/** Page object for the accounts dashboard (/). */
export class DashboardPage {
  readonly nav: NavBar;
  readonly heading: Locator;
  readonly accountCards: Locator;
  readonly totalBalance: Locator;
  readonly recentActivity: Locator;
  readonly recentActivityDates: Locator;
  readonly viewAllActivity: Locator;

  constructor(readonly page: Page) {
    this.nav = new NavBar(page);
    this.heading = page.getByRole("heading", { name: "Your accounts" });
    this.accountCards = page.getByTestId("account-card");
    this.totalBalance = page.getByTestId("total-balance");
    this.recentActivity = page.getByTestId("recent-activity-row");
    this.recentActivityDates = page.getByTestId("recent-activity-date");
    this.viewAllActivity = page.getByTestId("recent-activity-view-all");
  }

  /**
   * Opens the page and waits for its real content. Pages stream a loading
   * skeleton first, so a check that runs right after the navigation could
   * end up looking at the skeleton. Every page object does the same.
   */
  async goto(): Promise<void> {
    await this.page.goto("/");
    await this.heading.waitFor();
  }

  /** The card for a single account, addressed by its display name. */
  accountCard(accountName: string): Locator {
    return this.page.locator(
      `[data-testid="account-card"][data-account-name="${accountName}"]`,
    );
  }

  /** The formatted balance text (e.g. "$2,500.00") of a single account. */
  balanceOf(accountName: string): Locator {
    return this.accountCard(accountName).getByTestId("account-balance");
  }
}
