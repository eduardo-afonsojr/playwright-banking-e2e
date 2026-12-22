import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { routeHandler } from "@/lib/api/route-handler";
import { destroySession, SESSION_COOKIE } from "@/lib/auth/session";

export const POST = routeHandler(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) {
    await destroySession(token);
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.delete(SESSION_COOKIE);
  return response;
});
