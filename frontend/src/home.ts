/**
 * What Home says, worked out from the plan, the grocery list and the
 * ingredients. Plain functions of their inputs, so each rule is tested alone
 * and the page only lays the results out.
 */

import type {
  GroceryList,
  IngredientProblem,
  IngredientSummary,
  PlannedMeal,
  RecipeCost,
} from "./api";
import { money } from "./components/planner/plan";
import { addDays, formatDate, fromISODate, thisWeek, toISODate } from "./dates";
import { needsLook } from "./ingredients";
import { timeLine } from "./recipeCards";

/** The first dinner planned for today, in the order given. */
export function tonightsDinner(meals: PlannedMeal[], today: string): PlannedMeal | null {
  return meals.find((m) => m.plan_date === today && m.meal === "dinner") ?? null;
}

/** What a send already put in the cart for one night, by the day it went. */
export interface SentGroup {
  /** The day the send was made, ISO. */
  day: string;
  names: string[];
  /** Kroger did not answer, so nobody knows these reached the cart. */
  uncertain: boolean;
}

export interface TonightGroceries {
  /** The lines still to buy for it. */
  names: string[];
  /** The lines a send covers, which are not to buy. */
  sent: SentGroup[];
}

/**
 * What the list says of tonight's meal: the lines still to buy for it and the
 * lines already sent. Null for a list that does not cover today: another
 * week's list has no lines for tonight, and that is not "nothing to get".
 * A line counts for tonight only when its use is on tonight's date.
 */
export function tonightGroceries(
  list: GroceryList,
  recipeId: number,
  today: string,
): TonightGroceries | null {
  if (today < list.start || today > list.end) return null;
  const tonights = list.items.filter((i) =>
    i.uses.some((u) => u.recipe_id === recipeId && u.plan_date === today),
  );
  const groups = new Map<string, SentGroup>();
  for (const item of tonights.filter((i) => i.status === "sent" && i.sent)) {
    const { sent_at, uncertain } = item.sent!;
    const day = toISODate(new Date(sent_at));
    const key = `${day}/${uncertain}`;
    const group = groups.get(key) ?? { day, names: [], uncertain };
    group.names.push(item.name);
    groups.set(key, group);
  }
  return {
    names: tonights.filter((i) => i.status === "to_buy").map((i) => i.name),
    sent: [...groups.values()].sort((a, b) => a.day.localeCompare(b.day)),
  };
}

export interface SentSummary {
  count: number;
  at: string;
  uncertain: boolean;
}

const allLines = (list: GroceryList) => [...list.items, ...list.pantry_restock];

/**
 * How much of the week a send covers: how many lines, when the last went, and
 * whether any of them is a send Kroger did not answer. Null when none is.
 */
export function sentSummary(list: GroceryList): SentSummary | null {
  const sent = allLines(list).flatMap((i) => (i.status === "sent" && i.sent ? [i.sent] : []));
  if (sent.length === 0) return null;
  return {
    count: sent.length,
    at: sent.map((s) => s.sent_at).reduce((a, b) => (a > b ? a : b)),
    uncertain: sent.some((s) => s.uncertain),
  };
}

/**
 * What next week's list says on Home: how many lines are to buy, counted as
 * the list counts them so the number matches what opens. Null when the week
 * has no meals: a staple that is out is on every list, and says nothing of
 * the week. A line with uses is what makes it a week with meals, sent or not.
 */
export function nextWeekShop(list: GroceryList): { toBuy: number } | null {
  return allLines(list).some((i) => i.uses.length > 0) ? { toBuy: toBuyCount(list) } : null;
}

/** How many lines the shop is for, restocks included. */
export function toBuyCount(list: GroceryList): number {
  return allLines(list).filter((i) => i.status === "to_buy").length;
}

/**
 * The staples the list will buy, by name. Read from the list and not from the
 * staples' own stock: one marked Have it is not bought, in stock or out.
 */
export function staplesToBuy(list: GroceryList): string[] {
  return [...list.items, ...list.pantry_restock]
    .filter((i) => i.from_pantry && i.status === "to_buy")
    .map((i) => i.name)
    .sort((a, b) => a.localeCompare(b));
}

/** A range of days in short: "Dec 14 - 20", "Dec 28 - Jan 3" over a month's end, "Dec 14" for one. */
export function rangeLabel(start: string, end: string): string {
  const [from, to] = [fromISODate(start), fromISODate(end)];
  if (start === end) return formatDate(from);
  const sameMonth = from.getMonth() === to.getMonth();
  return `${formatDate(from)} - ${sameMonth ? to.getDate() : formatDate(to)}`;
}

export type Night = {
  date: string;
  state: "past" | "tonight" | "ahead";
  dinner: PlannedMeal | null;
  /** Dinners after the first. */
  more: number;
};

/** The week's seven nights, Monday to Sunday around today. */
export function weekNights(meals: PlannedMeal[], today: string): Night[] {
  const monday = fromISODate(thisWeek(fromISODate(today)).start);
  return Array.from({ length: 7 }, (_, i) => {
    const date = toISODate(addDays(monday, i));
    const dinners = meals.filter((m) => m.plan_date === date && m.meal === "dinner");
    const state = date < today ? "past" : date === today ? "tonight" : "ahead";
    return {
      date,
      state,
      dinner: dinners[0] ?? null,
      more: Math.max(0, dinners.length - 1),
    };
  });
}

/** Time, servings and cost: "20 min · serves 6 · $1.24 a serving, 7 of 8 lines priced". */
export function tonightMeta(meal: PlannedMeal, cost: RecipeCost | null): string {
  const servings = meal.servings ?? meal.recipe.servings;
  const parts = [timeLine({ ...meal.recipe, servings })];
  if (cost && cost.priced > 0 && cost.per_serving != null) {
    const base = `${money(cost.per_serving)} a serving`;
    parts.push(
      cost.priced < cost.total_lines
        ? `${base}, ${cost.priced} of ${cost.total_lines} lines priced`
        : base,
    );
  }
  return parts.filter(Boolean).join(" · ");
}

/** Where Cook mode for a meal opens, at the planned servings when they are not the recipe's. */
export function cookPath(meal: PlannedMeal): string {
  const path = `/recipes/${meal.recipe.id}/cook`;
  const { servings } = meal;
  return servings != null && servings !== meal.recipe.servings
    ? `${path}?servings=${servings}`
    : path;
}

/** The first `max` names joined with dots, then how many more. */
export function namesLine(names: string[], max: number): string {
  const shown = names.slice(0, max).join(" · ");
  const rest = names.length - max;
  return rest > 0 ? `${shown} and ${rest} more` : shown;
}

const REASONS: Record<Exclude<IngredientProblem, "merge">, [one: string, many: string]> = {
  no_food: ["has no nutrition food", "have no nutrition food"],
  no_match: ["has no Kroger product", "have no Kroger product"],
  fix_line: ["has a recipe line to fix", "have a recipe line to fix"],
};

/** The one problem an ingredient has, merges aside; null when it has none or several. */
function soleProblem(item: IngredientSummary): Exclude<IngredientProblem, "merge"> | null {
  const problems = item.problems.filter((p) => p !== "merge");
  return problems.length === 1 ? problems[0] : null;
}

/**
 * How many ingredients need a look, and which of them this week's meals use.
 * The reason follows the names only when every one of them shares it.
 */
export function lookLine(items: IngredientSummary[]): string | null {
  const look = items.filter(needsLook);
  if (look.length === 0) return null;
  const head =
    look.length === 1 ? "1 ingredient needs a look." : `${look.length} ingredients need a look.`;

  const planned = look.filter((i) => i.planned_recipes.length > 0);
  if (planned.length === 0) return head;

  const first = soleProblem(planned[0]);
  const shared = first !== null && planned.every((i) => soleProblem(i) === first) ? first : null;
  const shown = planned.slice(0, 3).map((i) => i.name);
  const rest = planned.length - shown.length;
  const names = rest > 0 ? `${shown.join(", ")} and ${rest} more` : shown.join(", ");
  const detail = shared ? `${names} ${REASONS[shared][planned.length === 1 ? 0 : 1]}` : names;
  const are = planned.length === 1 ? "is" : "are";
  return `${head} ${planned.length} ${are} in this week's meals (${detail}).`;
}
