/**
 * Resets the database to a known, deterministic state used by every test
 * layer (Playwright, Jest integration, Postman/Newman). Safe to run
 * repeatedly: it empties the relevant collections before re-seeding.
 *
 * Exposed as plain functions so the CLI script (scripts/seed.ts), the
 * Playwright setup project and the per-worker users of the E2E suite all
 * share the exact same data.
 */
import { MongoClient, ObjectId, type Db } from "mongodb";
import { hashPassword } from "../auth/password";

export interface SeedUser {
  username: string;
  password: string;
  fullName: string;
}

export const SEED_USER: SeedUser = {
  username: "jane.doe",
  password: "Password123!",
  fullName: "Jane Doe",
};

export const SEED_ACCOUNTS = {
  checking: { name: "Checking", balance: 2500 },
  savings: { name: "Savings", balance: 10000 },
};

/** Seeded transfers, in days-ago offsets from "now" at seed time. */
export const SEED_TRANSFERS = [
  { from: "checking", to: "savings", amount: 200, daysAgo: 35 },
  { from: "savings", to: "checking", amount: 150, daysAgo: 28 },
  { from: "checking", to: "savings", amount: 75, daysAgo: 20 },
  { from: "savings", to: "checking", amount: 300, daysAgo: 14 },
  { from: "checking", to: "savings", amount: 50, daysAgo: 7 },
  { from: "savings", to: "checking", amount: 120, daysAgo: 2 },
] as const;

function daysAgo(days: number): Date {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date;
}

/** Inserts a user who can sign in, without any accounts yet. */
export async function createUser(db: Db, user: SeedUser): Promise<ObjectId> {
  const userId = new ObjectId();
  await db.collection("users").insertOne({
    _id: userId,
    username: user.username,
    passwordHash: await hashPassword(user.password),
    fullName: user.fullName,
    createdAt: daysAgo(90),
  });
  return userId;
}

/**
 * Puts one user's accounts and transactions back to the seeded state and
 * returns the number of transactions. Other users are never touched, which
 * is what lets E2E workers reset their own data while the rest keep running.
 */
export async function resetAccounts(db: Db, userId: ObjectId): Promise<number> {
  const accounts = db.collection("accounts");
  const transactions = db.collection("transactions");

  const previous = await accounts.find({ userId }).toArray();
  await transactions.deleteMany({
    accountId: { $in: previous.map((account) => account._id) },
  });
  await accounts.deleteMany({ userId });
  await db.collection("idempotencyKeys").deleteMany({ userId });

  const accountIds = {
    checking: new ObjectId(),
    savings: new ObjectId(),
  };

  await accounts.insertMany([
    {
      _id: accountIds.checking,
      userId,
      name: SEED_ACCOUNTS.checking.name,
      type: "checking",
      currency: "USD",
      balance: SEED_ACCOUNTS.checking.balance,
      createdAt: daysAgo(90),
    },
    {
      _id: accountIds.savings,
      userId,
      name: SEED_ACCOUNTS.savings.name,
      type: "savings",
      currency: "USD",
      balance: SEED_ACCOUNTS.savings.balance,
      createdAt: daysAgo(90),
    },
  ]);

  // Each seeded transfer produces a debit/credit transaction pair, spread
  // over the last 35 days so date-range filtering has meaningful data.
  const transactionDocs = SEED_TRANSFERS.flatMap(
    ({ from, to, amount, daysAgo: age }) => {
      const createdAt = daysAgo(age);
      return [
        {
          _id: new ObjectId(),
          accountId: accountIds[from],
          counterpartyAccountId: accountIds[to],
          type: "transfer_out",
          amount,
          description: "Transfer",
          createdAt,
        },
        {
          _id: new ObjectId(),
          accountId: accountIds[to],
          counterpartyAccountId: accountIds[from],
          type: "transfer_in",
          amount,
          description: "Transfer",
          createdAt,
        },
      ];
    },
  );
  await transactions.insertMany(transactionDocs);

  return transactionDocs.length;
}

export interface SeedSummary {
  dbName: string;
  transactionCount: number;
}

export async function seedDatabase(options?: {
  uri?: string;
  dbName?: string;
}): Promise<SeedSummary> {
  const uri =
    options?.uri ?? process.env.MONGODB_URI ?? "mongodb://localhost:27017";
  const dbName = options?.dbName ?? process.env.MONGODB_DB ?? "banking";

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);

  try {
    // Emptied rather than dropped: a replica set keeps the files of dropped
    // collections open for minutes, and a test run that seeds hundreds of
    // times would exhaust them and crash MongoDB.
    await Promise.all(
      [
        "users",
        "accounts",
        "transactions",
        "sessions",
        "idempotencyKeys",
      ].map((name) => db.collection(name).deleteMany({})),
    );

    await db
      .collection("users")
      .createIndex({ username: 1 }, { unique: true });
    await db.collection("sessions").createIndex({ token: 1 }, { unique: true });
    await db
      .collection("sessions")
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });

    const userId = await createUser(db, SEED_USER);
    const transactionCount = await resetAccounts(db, userId);

    return { dbName, transactionCount };
  } finally {
    await client.close();
  }
}
