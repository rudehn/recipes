/**
 * What a recipe card says, worked out from a recipe summary: its time and
 * cost lines, the mark that ties it to this week's plan, and the count above
 * the list. Kept apart from the page so each is a plain function to test.
 */

import type { Meal, PlannedMeal, PlanPick, RecipeSummary, ServingCost } from "./api";
import { formatDay, fromISODate } from "./dates";
import { money } from "./components/planner/plan";

/** Prep plus cook and the servings, as TimeChips counts them: "20 min · serves 6". */
export function timeLine(
  r: Pick<RecipeSummary, "prep_minutes" | "cook_minutes" | "servings">,
): string | null {
  const minutes = (r.prep_minutes ?? 0) + (r.cook_minutes ?? 0);
  const parts = [
    ...(minutes > 0 ? [`${minutes} min`] : []),
    ...(r.servings != null ? [`serves ${r.servings}`] : []),
  ];
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** Joins words with non-breaking spaces, so they wrap as one piece. */
const together = (...words: (string | number)[]) => words.join("\u00a0");

/**
 * A serving's price, with how much of the recipe is priced when some of it is
 * not. Each half holds together, so a narrow card breaks the line after the
 * comma rather than leaving "priced" or "5 priced" on a line of its own.
 */
export function costLine(c: ServingCost | null): string | null {
  if (!c) return null;
  const price = together(money(c.per_serving), "a", "serving");
  return c.priced === c.total_lines ? price : `${price}, ${together(c.priced, "of", c.total_lines, "priced")}`;
}

export type WeekMark =
  | { kind: "planned"; day: string }
  | { kind: "picked" }
  | { kind: "suggested" };

/**
 * Which recipes are in this week, keyed by recipe id. Being on the plan wins
 * over being picked. A planned recipe names its next day, "today" or a short
 * weekday; one whose days are all behind names the latest. ISO dates compare
 * as text, which saves parsing them.
 */
export function weekMarks(
  meals: PlannedMeal[],
  picks: PlanPick[],
  today: string,
): Map<number, WeekMark> {
  const days = new Map<number, { next: string | null; last: string | null }>();
  for (const { plan_date: date, recipe } of meals) {
    const seen = days.get(recipe.id) ?? { next: null, last: null };
    if (date >= today) {
      if (seen.next === null || date < seen.next) seen.next = date;
    } else if (seen.last === null || date > seen.last) {
      seen.last = date;
    }
    days.set(recipe.id, seen);
  }

  const marks = new Map<number, WeekMark>();
  for (const { recipe, suggested } of picks) {
    marks.set(recipe.id, suggested ? { kind: "suggested" } : { kind: "picked" });
  }
  for (const [id, { next, last }] of days) {
    const date = next ?? last;
    if (date === null) continue;
    marks.set(id, {
      kind: "planned",
      day: date === today ? "today" : formatDay(fromISODate(date)),
    });
  }
  return marks;
}

const PLURALS: Record<Meal, [string, string]> = {
  breakfast: ["breakfast", "breakfasts"],
  lunch: ["lunch", "lunches"],
  dinner: ["dinner", "dinners"],
  snack: ["snack", "snacks"],
};

/** The count above the list: "40 dinners", or "60 recipes" with no meal chosen. */
export function resultCount(total: number, meal: Meal | null): string {
  const [one, many] = meal ? PLURALS[meal] : ["recipe", "recipes"];
  return `${total} ${total === 1 ? one : many}`;
}
