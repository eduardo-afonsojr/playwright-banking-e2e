import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * False in the HTML sent by the server, true once React controls the page.
 * A form used before that is visible, but nothing reacts to it yet.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
