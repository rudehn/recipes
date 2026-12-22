/**
 * What the Plan page says about a week, worked out from its meals and picks.
 * Plain functions of their inputs, so each rule is tested alone.
 */

import type { PlannedMeal, PlanPick } from "../../api";

/**
 * The nights still to fill: today's and later with no dinner. Asked of the
 * whole plan, never of what a label filter shows, or a dinner it hides would
 * read as an open night.
 */
export function openNights(days: string[], meals: PlannedMeal[], today: string): string[] {
  const taken = new Set(meals.filter((m) => m.meal === "dinner").map((m) => m.plan_date));
  return days.filter((date) => date >= today && !taken.has(date));
}

/** Suggested picks on no day of the week, in any slot. */
export function waitingPicks(picks: PlanPick[], meals: PlannedMeal[]): PlanPick[] {
  const planned = new Set(meals.map((m) => m.recipe.id));
  return picks.filter((p) => p.suggested && !planned.has(p.recipe.id));
}

/**
 * The suggestion each open night shows on a phone: the next one waiting, in
 * order. Only how they are laid out; a suggestion is not tied to a night
 * until it is put there (ADR 13).
 */
export function pairNights(open: string[], waiting: PlanPick[]): Map<string, PlanPick> {
  return new Map(open.slice(0, waiting.length).map((date, i) => [date, waiting[i]]));
}

/**
 * The picks after one was turned down, with the one that came back in its
 * place. The server lists a new pick last, which would move every later
 * night's suggestion up by one. Of its answer only that new one is taken,
 * found by what there was when it was asked (`before`): a pick added or
 * removed since is in `now`, and not in the answer.
 */
export function replacePick(
  before: PlanPick[],
  now: PlanPick[],
  after: PlanPick[],
  goneId: number,
): PlanPick[] {
  const known = new Set([...before, ...now].map((p) => p.id));
  const added = after.filter((p) => !known.has(p.id));
  return now.flatMap((p) => (p.id === goneId ? added : [p]));
}

/** What the Dinner view leaves out, so no meal is planned without a word. */
export function otherMealsLine(meals: PlannedMeal[]): string {
  const others = meals.filter((m) => m.meal !== "dinner").length;
  return `Breakfast, lunch and snacks: ${others === 0 ? "nothing" : others} planned this week`;
}

/**
 * A day in one line: its dinner, or its first meal, and how many more.
 * `planned` is how many meals the day has, shown or not, so a day whose meals
 * the view or the label filter leaves out is not said to have none.
 */
export function foldedLine(meals: PlannedMeal[], planned: number): string {
  if (meals.length === 0) {
    return planned === 0
      ? "Nothing planned"
      : `${planned} ${planned === 1 ? "meal" : "meals"} not shown`;
  }
  const first = meals.find((m) => m.meal === "dinner") ?? meals[0];
  const more = meals.length - 1;
  return more > 0 ? `${first.recipe.title} and ${more} more` : first.recipe.title;
}

/** What the picks' own row says: how many there are on the plan. */
export function picksLabel(total: number, planned: number): string {
  return `This week's picks, ${total === 0 ? "none yet" : `${planned} planned`}`;
}

/** Whether the week shows dinners alone, or all four meals. */
export type View = "dinner" | "all";

const VIEW_KEY = "plan-view";

export function storedView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "all" ? "all" : "dinner";
  } catch {
    return "dinner";
  }
}

export function storeView(view: View) {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // A per-device convenience; nothing is lost if it cannot be kept.
  }
}
