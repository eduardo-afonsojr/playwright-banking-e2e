import { randomUUID } from "crypto";
import { MongoClient } from "mongodb";
import type { APIRequest, APIRequestContext } from "@playwright/test";
import { createUser, resetAccounts } from "../../src/lib/db/seed";

type StorageState = Awaited<ReturnType<APIRequestContext["storageState"]>>;

/** A signed-in user that belongs to a single Playwright worker. */
export interface WorkerUser {
  storageState: StorageState;
  /** Puts this user's accounts and history back to the seeded state. */
  resetAccounts(): Promise<void>;
  dispose(): Promise<void>;
}

/**
 * Creates a user with its own accounts and signs in through the real login
 * API. The session lasts for the whole worker, so a spec that logs out must
 * sign in by itself instead of using this one.
 */
export async function createWorkerUser(options: {
  request: APIRequest;
  baseURL: string | undefined;
  workerIndex: number;
}): Promise<WorkerUser> {
  const { request, baseURL, workerIndex } = options;

  const client = await MongoClient.connect(
    process.env.MONGODB_URI ?? "mongodb://localhost:27017",
  );
  const db = client.db(process.env.MONGODB_DB ?? "banking");

  const credentials = {
    username: `e2e-worker-${workerIndex}-${randomUUID().slice(0, 8)}`,
    password: randomUUID(),
  };
  const userId = await createUser(db, {
    ...credentials,
    fullName: `Worker ${workerIndex}`,
  });

  const api = await request.newContext({ baseURL });
  const response = await api.post("/api/auth/login", { data: credentials });
  if (!response.ok()) {
    throw new Error(`Worker user could not sign in: ${response.status()}`);
  }
  const storageState = await api.storageState();
  await api.dispose();

  return {
    storageState,
    async resetAccounts() {
      await resetAccounts(db, userId);
    },
    async dispose() {
      await client.close();
    },
  };
}
