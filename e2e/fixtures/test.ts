/**
 * Custom test fixture. It gives every spec two things:
 *
 * 1. Ready-made page objects, instead of instantiating them by hand:
 *
 *      test("...", async ({ loginPage, dashboardPage }) => { ... });
 *
 * 2. Isolated data. Each worker owns a user, and that user's accounts go
 *    back to the seeded state before every test. Workers never see each
 *    other's transfers, so specs can move money in parallel and still assert
 *    exact balances. Specs that need a signed-out browser opt out with
 *    test.use({ storageState: ANONYMOUS }).
 *
 * Extend this file instead of importing @playwright/test directly in specs.
 */
import { test as base } from "@playwright/test";
import { LoginPage } from "../pages/LoginPage";
import { DashboardPage } from "../pages/DashboardPage";
import { TransferPage } from "../pages/TransferPage";
import { HistoryPage } from "../pages/HistoryPage";
import { createWorkerUser, type WorkerUser } from "./worker-user";

interface TestFixtures {
  loginPage: LoginPage;
  dashboardPage: DashboardPage;
  transferPage: TransferPage;
  historyPage: HistoryPage;
}

interface WorkerFixtures {
  workerUser: WorkerUser;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  workerUser: [
    async ({ playwright }, use, workerInfo) => {
      const user = await createWorkerUser({
        request: playwright.request,
        baseURL: workerInfo.project.use.baseURL,
        workerIndex: workerInfo.workerIndex,
      });
      await use(user);
      await user.dispose();
    },
    { scope: "worker" },
  ],
  storageState: async ({ workerUser }, use) => {
    await workerUser.resetAccounts();
    await use(workerUser.storageState);
  },
  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },
  dashboardPage: async ({ page }, use) => {
    await use(new DashboardPage(page));
  },
  transferPage: async ({ page }, use) => {
    await use(new TransferPage(page));
  },
  historyPage: async ({ page }, use) => {
    await use(new HistoryPage(page));
  },
});

export { expect } from "@playwright/test";
