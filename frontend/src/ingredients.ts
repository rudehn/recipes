/**
 * What the Ingredients pages say about an ingredient, in one place.
 *
 * The list and the ingredient's own page describe the same facts, and two
 * copies of the wording drift apart; the recipe-side reasons already did
 * once, which is why `issues.ts` exists. The words for what is wrong come
 * from there.
 */

import type { IngredientProblem, IngredientSummary, MergeSuggestion } from "./api";
import { ISSUE_LABELS } from "./issues";

const money = (n: number) => `$${n.toFixed(2)}`;

/** How many recipes use an ingredient: "no recipes", "1 recipe", "3 recipes". */
export function recipeCount(count: number): string {
  return count === 0 ? "no recipes" : `${count} recipe${count === 1 ? "" : "s"}`;
}

/** The muted line under a name: its recipes, its standing at the store, its food. */
export function summaryLine(item: IngredientSummary): string {
  const parts = [recipeCount(item.recipe_count)];

  const standing = item.product;
  if (standing) {
    const picked = standing.status === "picked" || standing.status === "auto";
    if (picked && standing.product) {
      const p = standing.product;
      parts.push(`${p.description} ${money(p.promo ?? p.regular)}`);
    } else if (picked) {
      parts.push("product picked");
    } else if (standing.status === "not_priced") {
      parts.push("not priced");
    } else if (standing.status === "no_match") {
      parts.push(ISSUE_LABELS.no_match);
    }
  }

  // Also when only a line lacks one: "cooked rice" is a food of its own, and
  // "counted" beside the row's "no food chosen" tag said two things at once.
  const food = item.food.status;
  const missing = food === "none" || item.problems.includes("no_food");
  parts.push(missing ? ISSUE_LABELS.no_food : food === "skipped" ? "doesn't count" : "counted");
  // A no-break space before each dot keeps it with the part before it, so a
  // wrapped line never starts "· counted".
  return parts.join("\u00a0· ");
}

/** A suggested merge's identity among the others: its row's key, and how its "Not the same" is found. */
export const suggestionKey = (s: MergeSuggestion) => `${s.from_key}|${s.to_key}`;

export const PROBLEM_LABELS: Record<IngredientProblem, string> = {
  merge: "might be a duplicate",
  no_match: ISSUE_LABELS.no_match,
  no_food: ISSUE_LABELS.no_food,
  fix_line: "line to fix",
};

/**
 * The Needs a look groups an ingredient can fall under, in the order they are
 * worked through. Suggested merges come first and are listed from the
 * suggestions themselves, not from here.
 */
export const PROBLEM_GROUPS: readonly (readonly [IngredientProblem, string])[] = [
  ["no_match", "No product at your store"],
  ["no_food", "No food for nutrition"],
  ["fix_line", "Recipe lines to fix"],
];

export type LookFilter = "all" | "no_match" | "no_food" | "fix_line";

export const LOOK_FILTER_LABELS: Record<LookFilter, string> = {
  all: "All",
  no_match: "No Kroger product",
  no_food: "No nutrition food",
  fix_line: "Line to fix",
};

/** Whether anything about an ingredient needs a look, merges aside. */
export const needsLook = (item: IngredientSummary) => item.problems.some((p) => p !== "merge");

/** How many ingredients each Needs a look filter would show. */
export function lookCounts(items: IngredientSummary[]): Record<LookFilter, number> {
  const counts: Record<LookFilter, number> = { all: 0, no_match: 0, no_food: 0, fix_line: 0 };
  for (const item of items) {
    if (needsLook(item)) counts.all++;
    for (const p of ["no_match", "no_food", "fix_line"] as const) {
      if (item.problems.includes(p)) counts[p]++;
    }
  }
  return counts;
}

/** This week's ingredients first, then the most used, then by name: what to fix before it costs a meal. */
export function byLookOrder(a: IngredientSummary, b: IngredientSummary): number {
  const planned = Number(b.planned_recipes.length > 0) - Number(a.planned_recipes.length > 0);
  const byName = a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  return planned || b.recipe_count - a.recipe_count || byName;
}

/** What is wrong with a Needs a look row, in a sentence; a missing food says whose calories it costs. */
export function problemLine(item: IngredientSummary): string {
  const noMatch = item.problems.includes("no_match");
  const noFood = item.problems.includes("no_food");
  const fixLine = item.problems.includes("fix_line");

  let line: string;
  if (noMatch && noFood) {
    line = "No Kroger product and no nutrition food";
  } else if (noMatch) {
    line = "Kroger has no product for it at this store";
  } else if (noFood) {
    const planned = item.planned_recipes;
    const who =
      planned.length === 1
        ? `${planned[0]} has`
        : planned.length > 1
          ? `${planned.length} of this week's meals have`
          : `${recipeCount(item.recipe_count)} ${item.recipe_count === 1 ? "has" : "have"}`;
    line = `No nutrition food, so ${who} no calories`;
  } else {
    return "A recipe line needs fixing";
  }
  return fixLine ? `${line}, and a recipe line needs fixing` : line;
}

/** The button on a Needs a look row: the first thing to do about it. */
export function fixAction(item: IngredientSummary): string {
  const noMatch = item.problems.includes("no_match");
  const noFood = item.problems.includes("no_food");
  if (noMatch && noFood) return "Fix both";
  if (noMatch) return "Find a product";
  if (noFood) return "Pick a food";
  return "Fix the line";
}

/** Whether a search finds an ingredient, by its name or any merged into it. */
export function matchesSearch(item: IngredientSummary, query: string): boolean {
  const wanted = query.trim().toLocaleLowerCase();
  if (!wanted) return true;
  return [item.name, ...item.also_called].some((name) => name.toLocaleLowerCase().includes(wanted));
}

/**
 * Which way to propose a merge: [the name going away, the one that survives].
 *
 * A staple survives first, because its name is the one on the shopping list
 * and in the cupboard; then a hand-picked product, because that choice is
 * the owner's work; then the name with fewer words, the more general one
 * ("cumin" over "ground cumin"); then the one more recipes use. The dialog
 * offers Swap whatever this proposes.
 */
export function proposeDirection(
  a: IngredientSummary,
  b: IngredientSummary,
): [IngredientSummary, IngredientSummary] {
  const weight = (i: IngredientSummary) =>
    [
      i.staple ? 1 : 0,
      i.product?.status === "picked" ? 1 : 0,
      -i.key.split("-").length,
      i.recipe_count,
    ] as const;
  const [wa, wb] = [weight(a), weight(b)];
  for (let n = 0; n < wa.length; n++) {
    if (wa[n] !== wb[n]) return wa[n] > wb[n] ? [b, a] : [a, b];
  }
  return a.key < b.key ? [b, a] : [a, b];
}
