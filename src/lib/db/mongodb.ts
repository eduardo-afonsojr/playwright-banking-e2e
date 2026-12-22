import {
  MongoClient,
  MongoNetworkError,
  MongoServerSelectionError,
  type Db,
} from "mongodb";

const uri = process.env.MONGODB_URI ?? "mongodb://localhost:27017";
const dbName = process.env.MONGODB_DB ?? "banking";

declare global {
  // eslint-disable-next-line no-var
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
