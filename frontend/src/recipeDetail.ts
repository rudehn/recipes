// The recipe page's text rules: pure, so the header, the cards and the Add to plan chooser say the
// same thing and the wording can be tested without rendering.
import type { Meal, PlannedMeal, Recipe, RecipeCost, RecipeNutrition } from "./api";
import { money } from "./components/planner/plan";
import { addDays, formatDate, formatDay, fromISODate, startOfWeek, toISODate } from "./dates";

/**
 * The parts of "Prep 10 min · cook 10 min · serves 6", each missing part
 * dropped and the first capitalised; apart, so a line can wrap between them.
 */
export function metaParts(
  r: Pick<Recipe, "prep_minutes" | "cook_minutes" | "servings">,
): string[] {
  const parts: string[] = [];
  if (r.prep_minutes != null) parts.push(`prep ${r.prep_minutes} min`);
  if (r.cook_minutes != null) parts.push(`cook ${r.cook_minutes} min`);
  if (r.servings != null) parts.push(`serves ${r.servings}`);
  return parts.map((part, i) => (i === 0 ? part.replace(/^./, (c) => c.toUpperCase()) : part));
}

/** This week's Monday to next week's Sunday: the days the page looks at for "on the plan". */
export function planWindow(today: string): { start: string; end: string } {
  const monday = startOfWeek(fromISODate(today));
  return { start: toISODate(monday), end: toISODate(addDays(monday, 13)) };
}

/** Where this recipe next sits on the plan, else where it last did; null when nowhere. */
export function planMark(
  meals: PlannedMeal[],
  recipeId: number,
  today: string,
  short: boolean,
): string | null {
  const mine = meals.filter((m) => m.recipe.id === recipeId);
  // ISO dates sort as text.
  const upcoming = mine.filter((m) => m.plan_date >= today).map((m) => m.plan_date);
  const past = mine.filter((m) => m.plan_date < today).map((m) => m.plan_date);
  const date = upcoming.length > 0 ? upcoming.sort()[0] : past.sort().at(-1);
  if (date === undefined) return null;

  const d = fromISODate(date);
  let when: string | null = null;
  if (date === today) {
    const dinner = mine.some((m) => m.plan_date === date && m.meal === "dinner");
    when = dinner ? "tonight" : "today";
  }
  const day = `${formatDay(d)} ${formatDate(d)}`;
  if (short) {
    // A weekday alone names one day only in the six ahead: a week on, or one
    // gone, it would read as the next of that name.
    const soon = date > today && date < toISODate(addDays(fromISODate(today), 7));
    return `On the plan · ${when ?? (soon ? formatDay(d) : day)}`;
  }
  return `On the plan · ${day}${when ? `, ${when}` : ""}`;
}

/** Two weeks of seven days from this Monday, for the Add to plan chooser. */
export function chooserWeeks(today: string): {
  label: "This week" | "Next week";
  days: { date: string; past: boolean }[];
}[] {
  const monday = startOfWeek(fromISODate(today));
  const week = (offset: number) =>
    Array.from({ length: 7 }, (_, i) => {
      const date = toISODate(addDays(monday, offset + i));
      return { date, past: date < today };
    });
  return [
    { label: "This week", days: week(0) },
    { label: "Next week", days: week(7) },
  ];
}

/** "Thu Dec 17": a day as the Add to plan button and its status line name it. */
export function dayName(date: string): string {
  const d = fromISODate(date);
  return `${formatDay(d)} ${formatDate(d)}`;
}

/** Dinner, unless the recipe names its meals and dinner is not one of them. */
export function defaultMeal(meals: Meal[]): Meal {
  return meals.length > 0 && !meals.includes("dinner") ? meals[0] : "dinner";
}

const spaced = (key: string) => key.replace(/-/g, " ");
const capitalised = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "a", "a and b", "a, b and c". */
function joined(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The cost's headline and its coverage, which scales with the servings shown as amounts do. */
export function costLines(
  cost: RecipeCost,
  shownServings: number | null,
  recipeServings: number | null,
  short: boolean,
): { headline: string; detail: string } {
  const headline =
    cost.per_serving !== null
      ? `${money(cost.per_serving)} a serving`
      : `est. ${money(cost.total)}`;

  const names: string[] = [];
  for (const line of cost.lines) {
    const name = spaced(line.key);
    if (line.cost === null && !names.includes(name)) names.push(name);
  }

  let coverage: string;
  if (cost.priced >= cost.total_lines) {
    coverage = short
      ? "all priced"
      : cost.total_lines === 1
        ? "its one line priced"
        : `all ${cost.total_lines} lines priced`;
  } else if (short) {
    coverage = `${cost.priced} of ${cost.total_lines} priced`;
  } else {
    coverage = `${cost.priced} of ${cost.total_lines} lines priced`;
    if (names.length > 0) {
      const shown =
        names.length > 3
          ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`
          : joined(names);
      coverage += `; ${shown} ${names.length === 1 ? "is" : "are"} not`;
    }
  }

  if (shownServings === null) return { headline, detail: coverage };
  const scale = recipeServings ? shownServings / recipeServings : 1;
  return { headline, detail: `${money(cost.total * scale)} for ${shownServings} · ${coverage}` };
}

const whole = (n: number) => Math.round(n).toLocaleString("en-US");

/** The nutrition's headline, and what is behind it; null when the recipe has no ingredients. */
export function nutritionLines(
  n: RecipeNutrition,
  short: boolean,
): { headline: string; detail: string } | null {
  if (n.total_lines === 0) return null;
  const figure = n.per_serving;
  if (!figure) {
    const blocked = n.total_lines - n.counted;
    return {
      headline: "Nutrition unavailable",
      detail:
        blocked > 0
          ? `${blocked} of ${plural(n.total_lines, "ingredient")} can't be counted.`
          : "The recipe doesn't say how many it serves.",
    };
  }

  // Skipped wins over unmeasured: the owner's choice is the more useful thing to say.
  const noAmount: string[] = [];
  const leftOut: string[] = [];
  for (const line of n.lines) {
    if (line.measured && !line.skipped) continue;
    const name = spaced(line.ingredient_key || line.key);
    const group = line.skipped ? leftOut : noAmount;
    if (!noAmount.includes(name) && !leftOut.includes(name)) group.push(name);
  }
  const notCounted = noAmount.length + leftOut.length;
  const headline = `${whole(figure.kcal)} kcal`;

  if (short) {
    const protein = `${whole(figure.protein_g)} g protein`;
    if (notCounted === 0) return { headline, detail: protein };
    const only = noAmount[0] ?? leftOut[0];
    const note = notCounted === 1 ? `${only} not counted` : `${notCounted} not counted`;
    return { headline, detail: `${protein} · ${note}` };
  }

  let detail =
    `${whole(figure.protein_g)} g protein · ${whole(figure.fat_g)} g fat · ` +
    `${whole(figure.carbs_g)} g carbs · ${whole(figure.sodium_mg)} mg sodium.`;
  if (noAmount.length === 1 && leftOut.length === 0) {
    detail += ` ${capitalised(noAmount[0])} has no amount, so it is not counted.`;
  } else if (leftOut.length === 1 && noAmount.length === 0) {
    detail += ` ${capitalised(leftOut[0])} is left out, as you chose.`;
  } else if (notCounted > 1) {
    const groups: string[] = [];
    if (noAmount.length > 0) groups.push(`${joined(noAmount)} (no amount)`);
    if (leftOut.length > 0) groups.push(`${joined(leftOut)} (left out)`);
    detail += ` Not counted: ${groups.join(", ")}.`;
  }
  return { headline, detail };
}
