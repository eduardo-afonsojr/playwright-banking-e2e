/**
 * Integration tests for GET /api/cron/reset-demo, the job that puts the public
 * demo back to its seeded state. It changes data, so most of these tests are
 * about who is allowed to run it.
 */
import { GET as resetRoute } from "@/app/api/cron/reset-demo/route";
import {
  createUser,
  resetAccounts,
  seedDatabase,
  SEED_ACCOUNTS,
  SEED_TRANSFERS,
  SEED_USER,
} from "@/lib/db/seed";
import {
  accountsCollection,
  sessionsCollection,
  transactionsCollection,
  usersCollection,
} from "@/lib/db/collections";
import { getDb } from "@/lib/db/mongodb";
import { loginAsSeedUser } from "../helpers/api";
import { closeDbClient } from "../helpers/db";

const SECRET = "test-secret";

function resetRequest(authorization?: string): Request {
  return new Request("http://localhost/api/cron/reset-demo", {
    headers: authorization ? { authorization } : {},
  });
}

async function balancesOf(username: string): Promise<Record<string, number>> {
  const user = await (await usersCollection()).findOne({ username });
  const accounts = await (await accountsCollection())
    .find({ userId: user!._id })
    .toArray();
  return Object.fromEntries(accounts.map((a) => [a.name, a.balance]));
}

const SEEDED_BALANCES = {
  [SEED_ACCOUNTS.checking.name]: SEED_ACCOUNTS.checking.balance,
  [SEED_ACCOUNTS.savings.name]: SEED_ACCOUNTS.savings.balance,
};

beforeEach(async () => {
  process.env.CRON_SECRET = SECRET;
  await seedDatabase();
  await (await accountsCollection()).updateMany({}, { $set: { balance: 1 } });
});

afterAll(async () => {
  delete process.env.CRON_SECRET;
  await closeDbClient();
});

describe("GET /api/cron/reset-demo", () => {
  it("restores the demo user's balances and history", async () => {
    await (await transactionsCollection()).deleteMany({});

    const response = await resetRoute(resetRequest(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(await balancesOf(SEED_USER.username)).toEqual(SEEDED_BALANCES);
    expect(await (await transactionsCollection()).countDocuments()).toBe(
      SEED_TRANSFERS.length * 2,
    );
  });

  it("keeps visitors signed in and leaves other users alone", async () => {
    const token = await loginAsSeedUser();
    const db = await getDb();
    const other = { username: "other", password: "x", fullName: "Other" };
    await resetAccounts(db, await createUser(db, other));
    await (
      await accountsCollection()
    ).updateMany({}, { $set: { balance: 42 } });

    await resetRoute(resetRequest(`Bearer ${SECRET}`));

    expect(await (await sessionsCollection()).findOne({ token })).not.toBeNull();
    expect(Object.values(await balancesOf(other.username))).toEqual([42, 42]);
  });

  it.each([
    ["no credentials", undefined],
    ["a wrong secret", "Bearer wrong"],
    ["the secret without the Bearer scheme", SECRET],
  ])("rejects %s and changes nothing", async (_label, authorization) => {
    const response = await resetRoute(resetRequest(authorization));

    expect(response.status).toBe(401);
    expect(Object.values(await balancesOf(SEED_USER.username))).toEqual([1, 1]);
  });

  it.each(["Bearer undefined", "Bearer ", "Bearer"])(
    "stays closed when no secret is configured (%p)",
    async (authorization) => {
      delete process.env.CRON_SECRET;

      const response = await resetRoute(resetRequest(authorization));

      expect(response.status).toBe(401);
      expect(Object.values(await balancesOf(SEED_USER.username))).toEqual([
        1, 1,
      ]);
    },
  );
});
