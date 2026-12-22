/**
 * What the API does when MongoDB is unreachable. The demo once went down this
 * way (the free cluster was paused), and every request ended in a crash.
 */
import { MongoClient } from "mongodb";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { seedDatabase, SEED_USER } from "@/lib/db/seed";
import { jsonRequest } from "../helpers/api";
import { closeDbClient } from "../helpers/db";

function login(): Promise<Response> {
  return loginRoute(
    jsonRequest("/api/auth/login", "POST", {
      username: SEED_USER.username,
      password: SEED_USER.password,
    }),
  );
}

beforeAll(async () => {
  await seedDatabase();
});

afterAll(async () => {
  await closeDbClient();
});

describe("database outage", () => {
  it("answers 503 with a clear message, then recovers by itself", async () => {
    const logged = jest.spyOn(console, "error").mockImplementation(() => {});
    const connect = jest
      .spyOn(MongoClient.prototype, "connect")
      .mockRejectedValueOnce(new Error("querySrv ENOTFOUND"));

    try {
      const during = await login();
      expect(during.status).toBe(503);
      expect(await during.json()).toEqual({
        error: "The service is temporarily unavailable. Please try again soon.",
      });
      // The cause goes to the log, not to the visitor.
      expect(logged).toHaveBeenCalled();

      // The failed connection must not be reused once the database is back.
      const after = await login();
      expect(after.status).toBe(200);
    } finally {
      connect.mockRestore();
      logged.mockRestore();
    }
  });
});
