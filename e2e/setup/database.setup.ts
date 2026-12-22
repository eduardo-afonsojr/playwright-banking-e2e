/**
 * Setup project that runs once before every browser project and resets the
 * database: collections, indexes and the demo user the login specs sign in
 * with. All other specs use a user of their own (see fixtures/test.ts).
 */
import { test as setup, expect } from "@playwright/test";
import { seedDatabase, SEED_USER } from "../fixtures/test-data";

setup("seed database and warm up routes", async ({ request }) => {
  await seedDatabase();

  const response = await request.post("/api/auth/login", {
    data: {
      username: SEED_USER.username,
      password: SEED_USER.password,
    },
  });
  expect(response.ok(), "seed user should be able to log in").toBeTruthy();

  // Warm up the app routes. Meaningless against the production build the
  // CI uses, but the local dev server compiles routes on demand, and a
  // first-hit compile mid-test can abort an RSC fetch (Next then falls
  // back to a full browser navigation, wiping client state under test).
  await Promise.all(
    ["/", "/transfer", "/history", "/login"].map((path) =>
      request.get(path),
    ),
  );
});
