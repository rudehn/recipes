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
  PlanPick,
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

/** What a recipe still needs from the store: the names of its lines to buy. */
export function stillToGet(list: GroceryList, recipeId: number): string[] {
  return list.items
    .filter((i) => i.status === "to_buy" && i.uses.some((u) => u.recipe_id === recipeId))
    .map((i) => i.name);
}

/** How many lines the shop is for, restocks included. */
export function toBuyCount(list: GroceryList): number {
  return [...list.items, ...list.pantry_restock].filter((i) => i.status === "to_buy").length;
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

/**
 * When the list was sent, if that can be this week's shop: no more than seven
 * days before the week's Monday, so a Sunday's send for the week ahead counts
 * and one from a trip long done does not.
 */
export function sentForWeek(sentAt: string | null, monday: string): string | null {
  if (sentAt === null) return null;
  const earliest = toISODate(addDays(fromISODate(monday), -7));
  return toISODate(new Date(sentAt)) >= earliest ? sentAt : null;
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

/** Suggested picks not planned this week in any slot; a suggestion is never tied to a night. */
export function waitingSuggestions(picks: PlanPick[], meals: PlannedMeal[]): number {
  const planned = new Set(meals.map((m) => m.recipe.id));
  return picks.filter((p) => p.suggested && !planned.has(p.recipe.id)).length;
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
