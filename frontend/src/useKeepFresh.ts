/**
 * Keep a page that is left open all day current.
 *
 * Home stands on a tablet in the kitchen, or is resumed on a phone hours
 * later, while the plan and the list change elsewhere. Its loads are asked for
 * again when the page is looked at and every few minutes while it is. A
 * reload keeps the last answer up until the next one lands, and through a
 * failure, so nothing on screen moves unless something changed.
 *
 * This is the only thing that decides when such a page asks again, so its
 * loads turn `useLoad`'s own repair off: two deciding apart would ask twice.
 * A new day is the one exception. The loads are keyed by the day and ask for
 * themselves when it changes, so a wake that finds a new date leaves it to them.
 */

import { useEffect, useRef } from "react";

import { toISODate } from "./dates";
import type { Load } from "./useLoad";

/** Looking at the page again this soon after the last ask asks nothing. */
const RECENT_MS = 60_000;
const EVERY_MS = 5 * 60_000;
/** The events of one return to the page arrive together, well within this. */
const SAME_WAKE_MS = 1_000;

type Refreshable = Pick<Load<unknown>, "error" | "reload">;

/** `today` is the day the loads are keyed by, as `useToday` gives it. */
export function useKeepFresh(today: string, loads: Refreshable[]): void {
  const latest = useRef(loads);
  useEffect(() => {
    latest.current = loads;
  });

  useEffect(() => {
    // Mounting, or a new day, has just asked for everything.
    let asked = Date.now();
    let timer: ReturnType<typeof setInterval>;
    const arm = () => {
      clearInterval(timer);
      timer = setInterval(wake, EVERY_MS);
    };

    /** Whether the last ask was within `ms`; a clock set back since makes it no guide. */
    const askedWithin = (ms: number) => {
      const since = Date.now() - asked;
      return since >= 0 && since <= ms;
    };

    const canAsk = () =>
      document.visibilityState === "visible" && toISODate(new Date()) === today;

    /** Ask for everything again, unless that was just done. */
    const wake = () => {
      if (!canAsk() || askedWithin(RECENT_MS)) return;
      asked = Date.now();
      arm();
      for (const load of latest.current) load.reload();
    };

    /**
     * Try what failed again at once: a launch or a wake that raced the network
     * would succeed now, and what is on screen instead may be hours old. Unless
     * this same wake has already asked.
     */
    const repair = () => {
      if (!canAsk() || askedWithin(SAME_WAKE_MS)) return;
      for (const load of latest.current) {
        if (load.error !== null) load.reload();
      }
    };

    const shown = () => {
      wake();
      repair();
    };

    arm();
    document.addEventListener("visibilitychange", shown);
    window.addEventListener("focus", wake);
    window.addEventListener("online", repair);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", shown);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", repair);
    };
  }, [today]);
}
