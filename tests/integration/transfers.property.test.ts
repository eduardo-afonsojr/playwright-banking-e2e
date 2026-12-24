/**
 * Property tests for POST /api/transfers against a real MongoDB: whatever
 * the sequence or timing of transfers, money is never created, destroyed or
 * overdrawn. Expected balances are modeled in integer cents, so the model
 * itself cannot suffer from the rounding errors it is looking for.
 */
import { POST as transfersRoute } from "@/app/api/transfers/route";
import { seedDatabase, SEED_ACCOUNTS } from "@/lib/db/seed";
import { accountsCollection } from "@/lib/db/collections";
import { jsonRequest, loginAsSeedUser } from "../helpers/api";
import { setSessionToken } from "../helpers/mock-cookies";
import { closeDbClient } from "../helpers/db";
import { createRandom, PROPERTY_SEED, randomInt } from "../helpers/random";

jest.mock("next/headers", () => ({
  cookies: async () =>
    jest
      .requireActual<typeof import("../helpers/mock-cookies")>(
        "../helpers/mock-cookies",
      )
      .mockCookieStore(),
}));

type AccountKey = keyof typeof SEED_ACCOUNTS;

let ids: Record<AccountKey, string>;

async function readBalances(): Promise<Record<AccountKey, number>> {
  const all = await (await accountsCollection()).find({}).toArray();
  const balanceOf = (key: AccountKey) =>
    all.find((account) => account.name === SEED_ACCOUNTS[key].name)!.balance;
  return { checking: balanceOf("checking"), savings: balanceOf("savings") };
}

function transfer(
  from: AccountKey,
  to: AccountKey,
  amount: number,
): Promise<Response> {
  return transfersRoute(
    jsonRequest("/api/transfers", "POST", {
      fromAccountId: ids[from],
      toAccountId: ids[to],
      amount,
    }),
  );
}

beforeEach(async () => {
  await seedDatabase();
  const all = await (await accountsCollection()).find({}).toArray();
  const idOf = (key: AccountKey) =>
    all
      .find((account) => account.name === SEED_ACCOUNTS[key].name)!
      ._id.toHexString();
  ids = { checking: idOf("checking"), savings: idOf("savings") };
  setSessionToken(await loginAsSeedUser());
});

afterAll(async () => {
  await closeDbClient();
});

describe("POST /api/transfers properties", () => {
  it("keeps balances exact to the cent over a random sequence", async () => {
    const random = createRandom(PROPERTY_SEED);
    const cents: Record<AccountKey, number> = {
      checking: SEED_ACCOUNTS.checking.balance * 100,
      savings: SEED_ACCOUNTS.savings.balance * 100,
    };

    for (let step = 1; step <= 150; step++) {
      const [from, to]: [AccountKey, AccountKey] =
        random() < 0.5 ? ["checking", "savings"] : ["savings", "checking"];
      // Small amounts keep both accounts funded, so every step must succeed.
      const amountCents = randomInt(random, 1, 1_500);
      const response = await transfer(from, to, amountCents / 100);
      cents[from] -= amountCents;
      cents[to] += amountCents;

      expect({
        seed: PROPERTY_SEED,
        step,
        amount: amountCents / 100,
        status: response.status,
        balances: await readBalances(),
      }).toEqual({
        seed: PROPERTY_SEED,
        step,
        amount: amountCents / 100,
        status: 201,
        balances: {
          checking: cents.checking / 100,
          savings: cents.savings / 100,
        },
      });
    }
    // Each of the 150 transfers waits for the disk, which adds up.
  }, 30_000);

  it("can always transfer out the exact balance the user sees", async () => {
    // What the "Max" button submits: the balance formatted to two decimals.
    // Ten transfers of $0.10 are the textbook way to make floats drift.
    for (let i = 0; i < 10; i++) {
      expect((await transfer("checking", "savings", 0.1)).status).toBe(201);
    }
    const { checking } = await readBalances();
    const max = Number(checking.toFixed(2));

    expect((await transfer("checking", "savings", max)).status).toBe(201);
    expect(await readBalances()).toEqual({ checking: 0, savings: 12_500 });
  });

  it("never overdraws an account under concurrent transfers", async () => {
    // $2,500 covers two of these ten $1,000 transfers, whatever the timing.
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => transfer("checking", "savings", 1_000)),
    );
    const statuses = responses.map((response) => response.status).sort();

    expect({ statuses, balances: await readBalances() }).toEqual({
      statuses: [201, 201, 400, 400, 400, 400, 400, 400, 400, 400],
      balances: { checking: 500, savings: 12_000 },
    });
  });
});
