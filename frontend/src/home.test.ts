import { describe, expect, it } from "vitest";

import type { IngredientProblem, RecipeCost } from "./api";
import {
  cookPath,
  lookLine,
  namesLine,
  rangeLabel,
  sentForWeek,
  staplesToBuy,
  stillToGet,
  tonightMeta,
  tonightsDinner,
  toBuyCount,
  waitingSuggestions,
  weekNights,
} from "./home";
import {
  groceryItem,
  groceryList,
  ingredientSummary,
  plannedMeal,
  recipeSummary,
} from "./test/fixtures";

// Friday, in the week of Monday 2026-12-14.
const TODAY = "2026-12-18";

const cost = (overrides: Partial<RecipeCost> = {}): RecipeCost => ({
  store: { location_id: "1", name: "Kroger", address: "", chain: "KROGER" },
  total: 7.44,
  per_serving: 1.24,
  priced: 8,
  total_lines: 8,
  lines: [],
  ...overrides,
});

const use = (recipe_id: number) => ({
  recipe_id,
  recipe_title: "r",
  ingredient_id: 1,
  quantity: null,
  unit: null,
});

describe("tonightsDinner", () => {
  it("is the first dinner today, in the order given", () => {
    const first = plannedMeal({ plan_date: TODAY, meal: "dinner" });
    const second = plannedMeal({ plan_date: TODAY, meal: "dinner" });
    expect(tonightsDinner([second, first], TODAY)).toBe(second);
  });

  it("is null when today has only a lunch, or the dinner is another day", () => {
    const lunch = plannedMeal({ plan_date: TODAY, meal: "lunch" });
    const tomorrow = plannedMeal({ plan_date: "2026-12-19", meal: "dinner" });
    expect(tonightsDinner([lunch, tomorrow], TODAY)).toBeNull();
  });
});

describe("stillToGet", () => {
  it("names the to_buy items the recipe uses, and does not read the pantry", () => {
    const list = groceryList({
      items: [
        groceryItem({ name: "rice", uses: [use(1), use(2)] }),
        groceryItem({ name: "kale", uses: [use(2)] }),
        groceryItem({ name: "salt", uses: [use(1)], status: "have" }),
      ],
      in_pantry: [groceryItem({ name: "oil", uses: [use(1)] })],
    });
    expect(stillToGet(list, 1)).toEqual(["rice"]);
  });
});

describe("toBuyCount", () => {
  it("counts to_buy items and restock lines", () => {
    const list = groceryList({
      items: [groceryItem(), groceryItem({ status: "have" }), groceryItem()],
      pantry_restock: [groceryItem(), groceryItem({ status: "have" })],
      in_pantry: [groceryItem()],
    });
    expect(toBuyCount(list)).toBe(3);
  });
});

describe("staplesToBuy", () => {
  const staple = (name: string, overrides = {}) =>
    groceryItem({ name, from_pantry: true, ...overrides });

  it("names the staples to buy from both sections, by name", () => {
    const list = groceryList({
      items: [staple("tortillas"), groceryItem({ name: "kale" }), staple("Butter")],
      pantry_restock: [staple("eggs"), staple("2% milk")],
    });
    expect(staplesToBuy(list)).toEqual(["2% milk", "Butter", "eggs", "tortillas"]);
  });

  it("leaves out one marked Have it, and one in stock", () => {
    const list = groceryList({
      items: [staple("rice", { status: "have" })],
      in_pantry: [staple("olive oil")],
      pantry_restock: [staple("eggs", { status: "have" })],
    });
    expect(staplesToBuy(list)).toEqual([]);
  });
});

describe("sentForWeek", () => {
  const MONDAY = "2026-12-14";
  /** A local time, as the server would give it. */
  const at = (...when: [number, number, number, number, number]) => new Date(...when).toISOString();

  it("keeps a send from the day before the week, as the board has it", () => {
    const sent = at(2026, 11, 13, 17, 0);
    expect(sentForWeek(sent, MONDAY)).toBe(sent);
  });

  it("keeps a send from within the week", () => {
    const sent = at(2026, 11, 16, 9, 0);
    expect(sentForWeek(sent, MONDAY)).toBe(sent);
  });

  it("keeps one from seven days before its Monday, and drops one from the day before that", () => {
    const first = at(2026, 11, 7, 0, 0);
    expect(sentForWeek(first, MONDAY)).toBe(first);
    expect(sentForWeek(at(2026, 11, 6, 23, 59), MONDAY)).toBeNull();
  });

  it("is null when the list was never sent", () => {
    expect(sentForWeek(null, MONDAY)).toBeNull();
  });
});

describe("rangeLabel", () => {
  it("names the month once, and both when the range runs over one", () => {
    expect(rangeLabel("2026-12-14", "2026-12-20")).toBe("Dec 14 - 20");
    expect(rangeLabel("2026-12-28", "2027-01-03")).toBe("Dec 28 - Jan 3");
  });

  it("names a single day once", () => {
    expect(rangeLabel("2026-12-14", "2026-12-14")).toBe("Dec 14");
  });
});

describe("weekNights", () => {
  it("runs Monday to Sunday with each night's state, first dinner and the rest counted", () => {
    const a = plannedMeal({ plan_date: "2026-12-14", meal: "dinner" });
    const b = plannedMeal({ plan_date: TODAY, meal: "dinner" });
    const c = plannedMeal({ plan_date: TODAY, meal: "dinner" });
    const lunch = plannedMeal({ plan_date: "2026-12-19", meal: "lunch" });
    const nights = weekNights([a, b, c, lunch], TODAY);
    expect(nights.map((n) => n.date)).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    expect(nights.map((n) => n.state)).toEqual([
      "past",
      "past",
      "past",
      "past",
      "tonight",
      "ahead",
      "ahead",
    ]);
    expect(nights[0]).toMatchObject({ dinner: a, more: 0 });
    expect(nights[4]).toMatchObject({ dinner: b, more: 1 });
    expect(nights[5]).toMatchObject({ dinner: null, more: 0 });
  });
});

describe("waitingSuggestions", () => {
  it("counts suggested picks whose recipe is not planned this week in any slot", () => {
    const planned = recipeSummary();
    const waiting = recipeSummary();
    const picks = [
      { id: 1, week_start: "2026-12-14", recipe: planned, suggested: true },
      { id: 2, week_start: "2026-12-14", recipe: waiting, suggested: true },
      { id: 3, week_start: "2026-12-14", recipe: recipeSummary(), suggested: false },
    ];
    const meals = [plannedMeal({ meal: "lunch", recipe: planned })];
    expect(waitingSuggestions(picks, meals)).toBe(1);
  });
});

describe("tonightMeta", () => {
  const meal = plannedMeal({
    servings: null,
    recipe: recipeSummary({ prep_minutes: 5, cook_minutes: 15, servings: 6 }),
  });

  it("joins time, servings and cost with coverage when partial", () => {
    expect(tonightMeta(meal, cost({ priced: 7 }))).toBe(
      "20 min · serves 6 · $1.24 a serving, 7 of 8 lines priced",
    );
  });

  it("drops the coverage when every line is priced", () => {
    expect(tonightMeta(meal, cost())).toBe("20 min · serves 6 · $1.24 a serving");
  });

  it("drops the cost when nothing is priced, never saying $0.00", () => {
    expect(tonightMeta(meal, cost({ priced: 0, per_serving: 0 }))).toBe("20 min · serves 6");
    expect(tonightMeta(meal, cost({ per_serving: null }))).toBe("20 min · serves 6");
    expect(tonightMeta(meal, null)).toBe("20 min · serves 6");
  });

  it("uses the planned servings over the recipe's", () => {
    expect(tonightMeta({ ...meal, servings: 2 }, null)).toBe("20 min · serves 2");
  });

  it("drops minutes when zero and servings when unknown", () => {
    const bare = plannedMeal({
      recipe: recipeSummary({ prep_minutes: null, cook_minutes: 0, servings: null }),
    });
    expect(tonightMeta(bare, cost())).toBe("$1.24 a serving");
    expect(tonightMeta(bare, null)).toBe("");
  });
});

describe("cookPath", () => {
  it("adds servings only when planned differs from the recipe's", () => {
    const recipe = recipeSummary({ servings: 4 });
    expect(cookPath(plannedMeal({ recipe, servings: null }))).toBe(`/recipes/${recipe.id}/cook`);
    expect(cookPath(plannedMeal({ recipe, servings: 4 }))).toBe(`/recipes/${recipe.id}/cook`);
    expect(cookPath(plannedMeal({ recipe, servings: 2 }))).toBe(
      `/recipes/${recipe.id}/cook?servings=2`,
    );
  });
});

describe("namesLine", () => {
  it("joins with a dot and says how many more", () => {
    expect(namesLine(["a", "b"], 3)).toBe("a · b");
    expect(namesLine(["a", "b", "c", "d", "e"], 3)).toBe("a · b · c and 2 more");
  });
});

describe("lookLine", () => {
  const bad = (name: string, problems: IngredientProblem[], planned = false) =>
    ingredientSummary({
      key: name,
      name,
      problems,
      planned_recipes: planned ? ["Burgers"] : [],
    });
  const many = (n: number) => Array.from({ length: n }, (_, i) => bad(`x${i}`, ["no_food"]));

  it("is null when none need a look, merges aside", () => {
    expect(lookLine([bad("a", ["merge"], true), bad("b", [])])).toBeNull();
  });

  it("says how many, when none are planned", () => {
    expect(lookLine(many(18))).toBe("18 ingredients need a look.");
  });

  it("names the planned ones with a shared reason", () => {
    const items = [
      ...many(16),
      bad("burger seasoning", ["no_food"], true),
      bad("ranch seasoning mix", ["no_food"], true),
    ];
    expect(lookLine(items)).toBe(
      "18 ingredients need a look. 2 are in this week's meals " +
        "(burger seasoning, ranch seasoning mix have no nutrition food).",
    );
  });

  it("reads right for one planned name", () => {
    expect(lookLine([...many(2), bad("burger seasoning", ["no_food"], true)])).toBe(
      "3 ingredients need a look. 1 is in this week's meals " +
        "(burger seasoning has no nutrition food).",
    );
  });

  it("has the other shared reasons", () => {
    expect(lookLine([bad("a", ["no_match"], true), bad("b", ["no_match"], true)])).toBe(
      "2 ingredients need a look. 2 are in this week's meals (a, b have no Kroger product).",
    );
    expect(lookLine([bad("a", ["fix_line"], true)])).toBe(
      "1 ingredient needs a look. 1 is in this week's meals (a has a recipe line to fix).",
    );
    expect(lookLine([bad("a", ["fix_line"], true), bad("b", ["fix_line"], true)])).toContain(
      "(a, b have a recipe line to fix)",
    );
  });

  it("ignores merge when finding the shared reason", () => {
    const items = [bad("a", ["no_food", "merge"], true), bad("b", ["no_food"], true)];
    expect(lookLine(items)).toContain("(a, b have no nutrition food)");
  });

  it("gives names alone for mixed reasons, or one ingredient with two problems", () => {
    expect(lookLine([bad("a", ["no_food"], true), bad("b", ["no_match"], true)])).toBe(
      "2 ingredients need a look. 2 are in this week's meals (a, b).",
    );
    expect(lookLine([bad("a", ["no_food", "no_match"], true), bad("b", ["no_food"], true)])).toBe(
      "2 ingredients need a look. 2 are in this week's meals (a, b).",
    );
  });

  it("names at most three, then says how many more, keeping a shared reason", () => {
    const five = ["a", "b", "c", "d", "e"].map((n) => bad(n, ["no_food"], true));
    expect(lookLine(five)).toBe(
      "5 ingredients need a look. 5 are in this week's meals " +
        "(a, b, c and 2 more have no nutrition food).",
    );
    const mixed = [...five.slice(0, 4), bad("e", ["no_match"], true)];
    expect(lookLine(mixed)).toContain("(a, b, c and 2 more).");
  });

  it("says the same two sentences when all that need a look are planned", () => {
    expect(lookLine([bad("a", ["no_food"], true)])).toBe(
      "1 ingredient needs a look. 1 is in this week's meals (a has no nutrition food).",
    );
  });

  it("does not count a planned ingredient with only a merge", () => {
    expect(lookLine([bad("a", ["no_food"]), bad("m", ["merge"], true)])).toBe(
      "1 ingredient needs a look.",
    );
  });
});
