import type { Locator, Page } from "@playwright/test";

/**
 * Component object for the top navigation shown on every authenticated page.
 * Modeled separately from the page objects so each of them can compose it
 * instead of redeclaring the same locators.
 */
export class NavBar {
  readonly root: Locator;
  readonly userName: Locator;
  readonly dashboardLink: Locator;
  readonly transferLink: Locator;
  readonly historyLink: Locator;
  readonly logoutButton: Locator;

  constructor(private readonly page: Page) {
    this.root = page.getByTestId("app-nav");
    this.userName = page.getByTestId("nav-user");
    this.dashboardLink = page.getByTestId("nav-dashboard");
    this.transferLink = page.getByTestId("nav-transfer");
    this.historyLink = page.getByTestId("nav-history");
    this.logoutButton = page.getByTestId("nav-logout");
  }

  async goToDashboard(): Promise<void> {
    await this.dashboardLink.click();
  }

  async goToTransfer(): Promise<void> {
    await this.transferLink.click();
  }

  async goToHistory(): Promise<void> {
    await this.historyLink.click();
  }

  async logout(): Promise<void> {
    await this.logoutButton.click();
    await this.page.waitForURL("**/login");
  }
}
