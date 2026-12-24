import {
  MongoClient,
  MongoNetworkError,
  MongoServerSelectionError,
  type ClientSession,
  type Db,
} from "mongodb";

const uri = process.env.MONGODB_URI ?? "mongodb://localhost:27017";
const dbName = process.env.MONGODB_DB ?? "banking";

declare global {
  var _mongoClientPromise: Promise<MongoClient> | undefined;
}

class DatabaseUnavailableError extends Error {
  name = "DatabaseUnavailableError";
}

/** Whether an error means "MongoDB cannot be reached" and not a bug. */
export function isDatabaseUnavailable(error: unknown): boolean {
  return (
    error instanceof DatabaseUnavailableError ||
    error instanceof MongoServerSelectionError ||
    error instanceof MongoNetworkError
  );
}

/**
 * Connects on first use and shares the client across hot reloads in dev and
 * across invocations in prod, so we don't exhaust MongoDB connections. A
 * failed attempt is forgotten, so the next request tries again.
 */
export async function getClient(): Promise<MongoClient> {
  const attempt = (global._mongoClientPromise ??= new MongoClient(uri, {
    // The default of 30 seconds would leave visitors staring at a spinner.
    serverSelectionTimeoutMS: 5_000,
  }).connect());

  try {
    return await attempt;
  } catch (cause) {
    // Another request may already be retrying: only forget our own attempt.
    if (global._mongoClientPromise === attempt) {
      global._mongoClientPromise = undefined;
    }
    throw new DatabaseUnavailableError("Could not connect to MongoDB", {
      cause,
    });
  }
}

export async function getDb(): Promise<Db> {
  return (await getClient()).db(dbName);
}

/**
 * Runs `work` as a single unit: either all of its writes are saved or none
 * is. Every operation must receive the session, or it is left out of the
 * transaction. The driver runs `work` again when another request changes the
 * same documents, so it must not have side effects outside the database.
 *
 * Needs a replica set: a standalone MongoDB has no transactions.
 */
export async function runInTransaction<T>(
  work: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const client = await getClient();
  return client.withSession((session) =>
    session.withTransaction(async () => {
      try {
        return await work(session);
      } catch (error) {
        if (!isDatabaseUnavailable(error)) {
          throw error;
        }
        // The driver would retry an outage for two minutes. Nothing has been
        // saved yet, so it is safe to give up now and let the visitor retry.
        throw new DatabaseUnavailableError("Lost MongoDB in a transaction", {
          cause: error,
        });
      }
    }),
  );
}
