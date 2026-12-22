import { createHash, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { routeHandler } from "@/lib/api/route-handler";
import { getDb } from "@/lib/db/mongodb";
import { usersCollection } from "@/lib/db/collections";
import { resetAccounts, SEED_USER } from "@/lib/db/seed";

export const dynamic = "force-dynamic";

function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Vercel sends CRON_SECRET as a bearer token. Without one, nobody gets in. */
function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const received = request.headers.get("authorization") ?? "";
  return (
    !!secret && timingSafeEqual(sha256(received), sha256(`Bearer ${secret}`))
  );
}

/**
 * GET /api/cron/reset-demo, called once a day by Vercel Cron (vercel.json).
 *
 * Puts the public demo user back to the seeded state: undoes what visitors
 * changed and keeps the history dates recent. The daily query also stops
 * MongoDB Atlas from pausing the free cluster for inactivity. Sessions are
 * kept, so nobody is signed out.
 */
export const GET = routeHandler(async (request: Request) => {
  if (!isAuthorized(request)) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const users = await usersCollection();
  const demoUser = await users.findOne({ username: SEED_USER.username });
  if (!demoUser) {
    throw new Error("The demo user does not exist. Run `npm run seed` first.");
  }

  const transactionCount = await resetAccounts(await getDb(), demoUser._id);
  return NextResponse.json({ transactionCount });
});
