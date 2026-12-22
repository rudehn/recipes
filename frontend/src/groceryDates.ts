/**
 * Which days a grocery list is for, and which week it opens on.
 *
 * Plain functions of the date, so each rule is tested alone. A list is a week
 * Monday to Sunday that starts today once today is in it: the days already
 * gone are not shopped for (ADR 15).
 */

import type { GroceryList } from "./api";
import { addDays, fromISODate, startOfWeek, toISODate } from "./dates";

export type Range = { start: string; end: string };

/** The Monday-to-Sunday week from `monday`, starting today when today is in it. */
export function listRange(monday: string, today: string): Range {
  const end = toISODate(addDays(fromISODate(monday), 6));
  return { start: today > monday && today <= end ? today : monday, end };
}

/** This week's list and next week's, as the header's switch and Home name them. */
export function weekRanges(today: string): { thisWeek: Range; nextWeek: Range } {
  const monday = startOfWeek(fromISODate(today));
  return {
    thisWeek: listRange(toISODate(monday), today),
    nextWeek: listRange(toISODate(addDays(monday, 7)), today),
  };
}

/** Friday to Sunday, when next week is often shopped for before this one has been cooked. */
export function weekendLooksAhead(today: string): boolean {
  const day = fromISODate(today).getDay();
  return day === 5 || day === 6 || day === 0;
}

/** Whether a week's list has lines that come from meals, with some of them still to buy. */
const hasMealsToBuy = (list: GroceryList) =>
  list.items.some((item) => item.uses.length > 0 && item.status === "to_buy");

/** Whether this week's list leaves a reason to look at next week's before opening on it. */
export const thisWeekIsDone = (list: GroceryList) => !hasMealsToBuy(list);

const hasMeals = (list: GroceryList) => list.items.some((item) => item.uses.length > 0);

/**
 * The week the page opens on when the link names no dates: this one, except
 * from Friday to Sunday once this week has nothing left to buy for its meals
 * and next week has meals. A list that is missing, because it failed to load,
 * is no reason to leave this week: that is where the shopper is.
 */
export function openingWeek(
  today: string,
  thisWeekList: GroceryList | null,
  nextWeekList: GroceryList | null,
): Range {
  const { thisWeek, nextWeek } = weekRanges(today);
  if (!weekendLooksAhead(today) || !thisWeekList || !nextWeekList) return thisWeek;
  return !hasMealsToBuy(thisWeekList) && hasMeals(nextWeekList) ? nextWeek : thisWeek;
}
