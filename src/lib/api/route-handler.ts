import { NextResponse } from "next/server";
import { isDatabaseUnavailable } from "@/lib/db/mongodb";

/**
 * Wraps a route handler so that a database outage answers 503 with a message
 * the UI can show, instead of an empty 500. Anything else is a bug and keeps
 * failing loudly.
 */
export function routeHandler<Args extends unknown[]>(
  handler: (...args: Args) => Promise<Response>,
): (...args: Args) => Promise<Response> {
  return async (...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      if (!isDatabaseUnavailable(error)) {
        throw error;
      }
      console.error(error);
      return NextResponse.json(
        {
          error:
            "The service is temporarily unavailable. Please try again soon.",
        },
        { status: 503 },
      );
    }
  };
}
