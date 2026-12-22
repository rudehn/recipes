/**
 * The days the Groceries page opens on when its link names none.
 *
 * Settled once, so the page never shows one list and then swaps it for
 * another. Monday to Thursday it is this week at once. From Friday to Sunday
 * next week is often the one being shopped for, so the page waits for this
 * week's list (and next week's, if this one has nothing left to buy) before
 * choosing; a list that does not load leaves it on this week, which is where
 * the shopper is.
 */

import { useEffect, useState } from "react";

import { api } from "./api";
import {
  openingWeek,
  thisWeekIsDone,
  weekendLooksAhead,
  weekRanges,
  type Range,
} from "./groceryDates";

/** Null while it waits, and when the link has dates and there is nothing to settle. */
export function useOpeningRange(today: string, dated: boolean): Range | null {
  const waits = !dated && weekendLooksAhead(today);
  const [settled, setSettled] = useState<{ today: string; range: Range } | null>(null);

  useEffect(() => {
    if (!waits) return;
    let live = true;
    const { thisWeek, nextWeek } = weekRanges(today);
    void (async () => {
      let range = thisWeek;
      try {
        const mine = await api.groceryList(thisWeek.start, thisWeek.end);
        const next = thisWeekIsDone(mine)
          ? await api.groceryList(nextWeek.start, nextWeek.end)
          : null;
        range = openingWeek(today, mine, next);
      } catch {
        // This week, as it is when nothing has been learned.
      }
      if (live) setSettled({ today, range });
    })();
    return () => {
      live = false;
    };
  }, [waits, today]);

  if (dated) return null;
  if (!waits) return weekRanges(today).thisWeek;
  return settled?.today === today ? settled.range : null;
}
