/**
 * Today's date, kept current.
 *
 * Home is left open on a tablet overnight, and "tonight" must not stay
 * yesterday's. The date is read again when the page comes back into view, when
 * the window gets focus, and at the next local midnight, which re-arms itself.
 * Local dates throughout: the plan's days are the owner's, not UTC's.
 */

import { useEffect, useState } from "react";

import { toISODate } from "./dates";

const nowISO = () => toISODate(new Date());

/** Milliseconds from now to the next local midnight. */
function untilMidnight(): number {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
}

export function useToday(): string {
  const [today, setToday] = useState(nowISO);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(check, untilMidnight());
    };
    // Setting the same string again does not render.
    const check = () => {
      setToday(nowISO());
      arm();
    };
    arm();
    // A clock that moved while the page was away can have moved the midnight too.
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);

  return today;
}
