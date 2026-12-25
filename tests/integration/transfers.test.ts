/**
 * Integration tests for POST /api/transfers against a real MongoDB.
 * The database is reseeded before each test: transfers mutate balances, so
 * every test starts from the exact same state.
 */
import { Collection, MongoClient, MongoNetworkError, ObjectId } from "mongodb";
import { POST as transfersRoute } from "@/app/api/transfers/route";
import { getDb } from "@/lib/db/mongodb";
import {
  seedDatabase,
  SEED_ACCOUNTS,
  SEED_TRANSFERS,
} from "@/lib/db/seed";
import {
  accountsCollection,
  transactionsCollection,
} from "@/lib/db/collections";
import { jsonRequest, loginAsSeedUser } from "../helpers/api";
import { setSessionToken } from "../helpers/mock-cookies";
import { closeDbClient } from "../helpers/db";

jest.mock("next/headers", () => ({
  cookies: async () =>
    jest
      .requireActual<typeof import("../helpers/mock-cookies")>(
        "../helpers/mock-cookies",
      )
      .mockCookieStore(),
}));

interface AccountIds {
  checking: string;
  savings: string;
}

async function getAccountIds(): Promise<AccountIds> {
  const accounts = await accountsCollection();
  const all = await accounts.find({}).toArray();
  const byName = (name: string) =>
    all.find((account) => account.name === name)!._id.toHexString();
  return {
    checking: byName(SEED_ACCOUNTS.checking.name),
    savings: byName(SEED_ACCOUNTS.savings.name),
  };
}

async function getBalance(idHex: string): Promise<number> {
  const accounts = await accountsCollection();
  const account = await accounts.findOne({ _id: new ObjectId(idHex) });
  return account!.balance;
}

function transferRequest(body: unknown, idempotencyKey?: string): Request {
  const request = jsonRequest("/api/transfers", "POST", body);
  if (idempotencyKey !== undefined) {
    request.headers.set("Idempotency-Key", idempotencyKey);
  }
  return request;
}

let ids: AccountIds;

beforeEach(async () => {
  await seedDatabase();
  ids = await getAccountIds();
  setSessionToken(await loginAsSeedUser());
});

afterAll(async () => {
  await closeDbClient();
});

describe("POST /api/transfers", () => {
  it("returns 401 without a session", async () => {
    setSessionToken(undefined);
    const response = await transfersRoute(
      transferRequest({
        fromAccountId: ids.checking,
        toAccountId: ids.savings,
        amount: 100,
      }),
    );
    expect(response.status).toBe(401);
  });

  it("moves money and records a debit/credit transaction pair", async () => {
    const response = await transfersRoute(
      transferRequest({
        fromAccountId: ids.checking,
        toAccountId: ids.savings,
        amount: 100,
      }),
    );

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.fromAccount.balance).toBe(
      SEED_ACCOUNTS.checking.balance - 100,
    );
    expect(body.toAccount.balance).toBe(SEED_ACCOUNTS.savings.balance + 100);

    // Balances are persisted, not just echoed back.
    expect(await getBalance(ids.checking)).toBe(
      SEED_ACCOUNTS.checking.balance - 100,
    );
    expect(await getBalance(ids.savings)).toBe(
      SEED_ACCOUNTS.savings.balance + 100,
    );

    // Both ledger entries exist for the new transfer.
    const transactions = await transactionsCollection();
      const outgoing = await transactions.findOne({
      accountId: new ObjectId(ids.checking),
      type: "transfer_out",
      amount: 100,
    });
    const incoming = await transactions.findOne({
      accountId: new ObjectId(ids.savings),
      type: "transfer_in",
      amount: 100,
    });
    expect(outgoing).not.toBeNull();
    expect(incoming).not.toBeNull();
  });

  it.each([
    ["insufficient funds", 999999, "INSUFFICIENT_FUNDS"],
    ["a negative amount", -10, "INVALID_AMOUNT"],
    ["a zero amount", 0, "INVALID_AMOUNT"],
    ["sub-cent precision", 10.123, "INVALID_AMOUNT"],
  ])("rejects %s with 400 and does not change balances", async (
    _label,
    amount,
    code,
  ) => {
    const response = await transfersRoute(
      transferRequest({
        fromAccountId: ids.checking,
        toAccountId: ids.savings,
        amount,
      }),
    );

    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe(code);
    expect(await getBalance(ids.checking)).toBe(
      SEED_ACCOUNTS.checking.balance,
    );
    expect(await getBalance(ids.savings)).toBe(SEED_ACCOUNTS.savings.balance);
  });

  it("rejects a same-account transfer with 400", async () => {
    const response = await transfersRoute(
      transferRequest({
        fromAccountId: ids.checking,
        toAccountId: ids.checking,
        amount: 10,
      }),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("SAME_ACCOUNT");
  });

  it("rejects an unknown account with 404", async () => {
    const response = await transfersRoute(
      transferRequest({
        fromAccountId: "000000000000000000000000",
        toAccountId: ids.savings,
        amount: 10,
      }),
    );
    expect(response.status).toBe(404);
    expect((await response.json()).code).toBe("ACCOUNT_NOT_FOUND");
  });

  it("rejects a malformed body with 400", async () => {
    const response = await transfersRoute(
      transferRequest({ fromAccountId: ids.checking, amount: "100" }),
    );
    expect(response.status).toBe(400);
  });

  describe("when it fails halfway", () => {
    async function expectNothingChanged(): Promise<void> {
      expect(await getBalance(ids.checking)).toBe(
        SEED_ACCOUNTS.checking.balance,
      );
      expect(await getBalance(ids.savings)).toBe(
        SEED_ACCOUNTS.savings.balance,
      );
      // Every seeded transfer is a debit/credit pair.
      const transactions = await transactionsCollection();
      expect(await transactions.countDocuments()).toBe(
        SEED_TRANSFERS.length * 2,
      );
    }

    // MongoDB itself refuses one of the writes, through a validation rule, so
    // these tests hold no matter how the transfer is implemented.
    it.each([
      [
        "the money cannot reach the destination",
        "accounts",
        { balance: { $lte: SEED_ACCOUNTS.savings.balance } },
      ],
      [
        "the history cannot be written",
        "transactions",
        { amount: { $ne: 100 } },
      ],
    ])("changes nothing if %s", async (_label, collection, validator) => {
      const db = await getDb();
      await db.command({ collMod: collection, validator });

      try {
        await expect(
          transfersRoute(
            transferRequest({
              fromAccountId: ids.checking,
              toAccountId: ids.savings,
              amount: 100,
            }),
          ),
        ).rejects.toThrow("Document failed validation");
      } finally {
        await db.command({ collMod: collection, validator: {} });
      }

      await expectNothingChanged();
    });

    it("changes nothing if the destination is removed meanwhile", async () => {
      // Removes the account after the transfer has checked that it exists,
      // right before the writes.
      const withSession = MongoClient.prototype.withSession;
      const spy = jest
        .spyOn(MongoClient.prototype, "withSession")
        .mockImplementationOnce(async function (this: MongoClient, ...args) {
          const accounts = await accountsCollection();
          await accounts.deleteOne({ _id: new ObjectId(ids.savings) });
          return withSession.apply(this, args);
        });

      try {
        const response = await transfersRoute(
          transferRequest({
            fromAccountId: ids.checking,
            toAccountId: ids.savings,
            amount: 100,
          }),
        );
        expect(response.status).toBe(404);
        expect(await getBalance(ids.checking)).toBe(
          SEED_ACCOUNTS.checking.balance,
        );
      } finally {
        spy.mockRestore();
      }
    });

    it("answers 503 if the connection drops, and trying again charges once", async () => {
      const body = {
        fromAccountId: ids.checking,
        toAccountId: ids.savings,
        amount: 100,
      };
      const logged = jest.spyOn(console, "error").mockImplementation(() => {});
      const dropped = new MongoNetworkError("connection closed");
      dropped.addErrorLabel("TransientTransactionError");
      const insertMany = jest
        .spyOn(Collection.prototype, "insertMany")
        .mockRejectedValueOnce(dropped);

      try {
        const during = await transfersRoute(transferRequest(body));
        expect(during.status).toBe(503);
        await expectNothingChanged();

        const after = await transfersRoute(transferRequest(body));
        expect(after.status).toBe(201);
        expect(await getBalance(ids.checking)).toBe(
          SEED_ACCOUNTS.checking.balance - 100,
        );
        expect(await getBalance(ids.savings)).toBe(
          SEED_ACCOUNTS.savings.balance + 100,
        );
      } finally {
        insertMany.mockRestore();
        logged.mockRestore();
      }
    });
  });

  describe("when the same transfer is sent again", () => {
    const send = (amount: number, key: string) =>
      transfersRoute(
        transferRequest(
          { fromAccountId: ids.checking, toAccountId: ids.savings, amount },
          key,
        ),
      );

    async function expectMovedOnce(amount: number): Promise<void> {
      expect(await getBalance(ids.checking)).toBe(
        SEED_ACCOUNTS.checking.balance - amount,
      );
      expect(await getBalance(ids.savings)).toBe(
        SEED_ACCOUNTS.savings.balance + amount,
      );
      const transactions = await transactionsCollection();
      expect(await transactions.countDocuments()).toBe(
        SEED_TRANSFERS.length * 2 + 2,
      );
    }

    // The whole balance is the hard case: by the second request there is no
    // money left, and it must still answer success.
    it.each([100, SEED_ACCOUNTS.checking.balance])(
      "moves $%d once and answers success both times",
      async (amount) => {
        const first = await send(amount, "key-1");
        const second = await send(amount, "key-1");

        expect([first.status, second.status]).toEqual([201, 201]);
        expect(await second.json()).toEqual(await first.json());
        await expectMovedOnce(amount);
      },
    );

    it.each([100, SEED_ACCOUNTS.checking.balance])(
      "moves $%d once when the requests arrive together",
      async (amount) => {
        const responses = await Promise.all(
          Array.from({ length: 5 }, () => send(amount, "key-1")),
        );

        expect(responses.map(({ status }) => status)).toEqual(
          Array(5).fill(201),
        );
        await expectMovedOnce(amount);
      },
    );

    it("treats another key as another transfer", async () => {
      await send(50, "key-1");
      await send(50, "key-2");
      expect(await getBalance(ids.checking)).toBe(
        SEED_ACCOUNTS.checking.balance - 100,
      );
    });

    it("refuses a key already used for a different transfer", async () => {
      await send(100, "key-1");
      const response = await send(200, "key-1");

      expect(response.status).toBe(422);
      expect((await response.json()).code).toBe("IDEMPOTENCY_KEY_REUSED");
      await expectMovedOnce(100);
    });

    it("does not use up the key when the transfer is refused", async () => {
      expect((await send(999_999, "key-1")).status).toBe(400);
      expect((await send(100, "key-1")).status).toBe(201);
      await expectMovedOnce(100);
    });

    it.each(["", "x".repeat(101)])("rejects an invalid key", async (key) => {
      expect((await send(100, key)).status).toBe(400);
    });
  });
});
