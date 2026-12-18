import { describe, expect, it } from "vitest";
import type {
  CostLine,
  Meal,
  NutritionLine,
  PlannedMeal,
  RecipeCost,
  RecipeNutrition,
} from "./api";
import {
  chooserWeeks,
  costLines,
  dayName,
  defaultMeal,
  metaParts,
  nutritionLines,
  planMark,
  planWindow,
} from "./recipeDetail";

describe("metaParts", () => {
  it("gives prep, cook and servings, the first capitalised", () => {
    expect(metaParts({ prep_minutes: 10, cook_minutes: 10, servings: 6 })).toEqual([
      "Prep 10 min",
      "cook 10 min",
      "serves 6",
    ]);
  });
  it("drops each missing part", () => {
    expect(metaParts({ prep_minutes: null, cook_minutes: 25, servings: 4 })).toEqual([
      "Cook 25 min",
      "serves 4",
    ]);
    expect(metaParts({ prep_minutes: 5, cook_minutes: null, servings: null })).toEqual([
      "Prep 5 min",
    ]);
  });
  it("is empty with none", () => {
    expect(metaParts({ prep_minutes: null, cook_minutes: null, servings: null })).toEqual([]);
  });
});

describe("planWindow", () => {
  it("runs from this Monday to next Sunday", () => {
    expect(planWindow("2026-12-16")).toEqual({ start: "2026-12-14", end: "2026-12-27" });
    expect(planWindow("2026-12-20")).toEqual({ start: "2026-12-14", end: "2026-12-27" });
  });
});

function planned(date: string, meal: Meal = "dinner", recipeId = 1, entry: number | null = 1) {
  return {
    key: `e${date}${meal}${recipeId}`,
    entry_id: entry,
    plan_date: date,
    meal,
    recipe: { id: recipeId },
  } as unknown as PlannedMeal;
}

describe("planMark", () => {
  const today = "2026-12-16"; // Wed
  it("picks the next date on or after today", () => {
    const meals = [planned("2026-12-15"), planned("2026-12-17")];
    expect(planMark(meals, 1, today, false)).toBe("On the plan · Thu Dec 17");
    expect(planMark(meals, 1, today, true)).toBe("On the plan · Thu");
  });
  it("falls back to the latest before today", () => {
    const meals = [planned("2026-12-14"), planned("2026-12-15")];
    expect(planMark(meals, 1, today, false)).toBe("On the plan · Tue Dec 15");
    expect(planMark([planned("2026-12-14")], 1, today, false)).toBe("On the plan · Mon Dec 14");
  });
  it("counts a repeat's day", () => {
    expect(planMark([planned("2026-12-17", "dinner", 1, null)], 1, today, true)).toBe(
      "On the plan · Thu",
    );
  });
  it("ignores another recipe's meals", () => {
    expect(planMark([planned("2026-12-17", "dinner", 2)], 1, today, false)).toBeNull();
    expect(planMark([], 1, today, false)).toBeNull();
  });
  it("says tonight for a dinner today", () => {
    expect(planMark([planned("2026-12-16")], 1, today, false)).toBe(
      "On the plan · Wed Dec 16, tonight",
    );
    expect(planMark([planned("2026-12-16")], 1, today, true)).toBe("On the plan · tonight");
  });
  it("says today for another meal today", () => {
    const meals = [planned("2026-12-16", "breakfast")];
    expect(planMark(meals, 1, today, false)).toBe("On the plan · Wed Dec 16, today");
    expect(planMark(meals, 1, today, true)).toBe("On the plan · today");
  });
  it("prefers tonight when today has a breakfast and a dinner", () => {
    const meals = [planned("2026-12-16", "breakfast"), planned("2026-12-16", "dinner")];
    expect(planMark(meals, 1, today, true)).toBe("On the plan · tonight");
  });
  it("names next Tuesday with its date", () => {
    expect(planMark([planned("2026-12-22")], 1, today, false)).toBe("On the plan · Tue Dec 22");
  });
  it("names a day alone on a phone only in the six days ahead, where it can mean one day", () => {
    // Next Tuesday, six days on: "Tue" can only be that one.
    expect(planMark([planned("2026-12-22")], 1, today, true)).toBe("On the plan · Tue");
    // A week on, "Wed" would read as today's weekday; Monday gone would read as next Monday.
    expect(planMark([planned("2026-12-23")], 1, today, true)).toBe("On the plan · Wed Dec 23");
    expect(planMark([planned("2026-12-28")], 1, today, true)).toBe("On the plan · Mon Dec 28");
    expect(planMark([planned("2026-12-14")], 1, today, true)).toBe("On the plan · Mon Dec 14");
  });
});

describe("chooserWeeks", () => {
  it("gives two weeks, Monday first, with past days marked", () => {
    const weeks = chooserWeeks("2026-12-16");
    expect(weeks.map((w) => w.label)).toEqual(["This week", "Next week"]);
    expect(weeks.every((w) => w.days.length === 7)).toBe(true);
    expect(weeks[0].days[0]).toEqual({ date: "2026-12-14", past: true });
    expect(weeks[0].days[1]).toEqual({ date: "2026-12-15", past: true });
    expect(weeks[0].days[2]).toEqual({ date: "2026-12-16", past: false });
    expect(weeks[1].days[6]).toEqual({ date: "2026-12-27", past: false });
  });
  it("marks six past days on a Sunday", () => {
    const days = chooserWeeks("2026-12-20")[0].days;
    expect(days.filter((d) => d.past)).toHaveLength(6);
    expect(days[6]).toEqual({ date: "2026-12-20", past: false });
  });
});

describe("dayName", () => {
  it("names a day by its short weekday and date", () => {
    expect(dayName("2026-12-17")).toBe("Thu Dec 17");
  });
});

describe("defaultMeal", () => {
  it("is dinner unless the recipe names meals without it", () => {
    expect(defaultMeal([])).toBe("dinner");
    expect(defaultMeal(["breakfast", "dinner"])).toBe("dinner");
    expect(defaultMeal(["breakfast", "lunch"])).toBe("breakfast");
  });
});

function line(key: string, cost: number | null): CostLine {
  return { key, cost } as CostLine;
}

function costOf(unpriced: string[], total = 8, perServing: number | null = 1.24): RecipeCost {
  const lines = [
    ...Array.from({ length: total - unpriced.length }, (_, i) => line(`p${i}`, 1)),
    ...unpriced.map((k) => line(k, null)),
  ];
  return {
    total: 7.46,
    per_serving: perServing,
    priced: total - unpriced.length,
    total_lines: total,
    lines,
  } as RecipeCost;
}

describe("costLines", () => {
  it("names one unpriced line", () => {
    expect(costLines(costOf(["green-onion"]), 6, 6, false)).toEqual({
      headline: "$1.24 a serving",
      detail: "$7.46 for 6 · 7 of 8 lines priced; green onion is not",
    });
  });
  it("names two, three and more", () => {
    expect(costLines(costOf(["green-onion", "salt"]), 6, 6, false).detail).toBe(
      "$7.46 for 6 · 6 of 8 lines priced; green onion and salt are not",
    );
    expect(costLines(costOf(["green-onion", "salt", "parsley"]), 6, 6, false).detail).toBe(
      "$7.46 for 6 · 5 of 8 lines priced; green onion, salt and parsley are not",
    );
    expect(
      costLines(costOf(["green-onion", "salt", "parsley", "a", "b"]), 6, 6, false).detail,
    ).toBe("$7.46 for 6 · 3 of 8 lines priced; green onion, salt, parsley and 2 more are not");
  });
  it("names a repeated key once", () => {
    expect(costLines(costOf(["salt", "salt"]), 6, 6, false).detail).toBe(
      "$7.46 for 6 · 6 of 8 lines priced; salt is not",
    );
  });
  it("says all priced", () => {
    expect(costLines(costOf([]), 6, 6, false).detail).toBe("$7.46 for 6 · all 8 lines priced");
  });
  it("says the one line of a one-line recipe is priced", () => {
    expect(costLines(costOf([], 1), 6, 6, false).detail).toBe("$7.46 for 6 · its one line priced");
    expect(costLines(costOf([], 1), null, null, false).detail).toBe("its one line priced");
    expect(costLines(costOf([], 1), 6, 6, true).detail).toBe("$7.46 for 6 · all priced");
  });
  it("leaves out the total without servings", () => {
    expect(costLines(costOf([]), null, null, false).detail).toBe("all 8 lines priced");
    expect(costLines(costOf(["salt"]), null, 6, false).detail).toBe(
      "7 of 8 lines priced; salt is not",
    );
  });
  it("is short on a phone", () => {
    expect(costLines(costOf(["salt"]), 6, 6, true).detail).toBe("$7.46 for 6 · 7 of 8 priced");
    expect(costLines(costOf([]), 6, 6, true).detail).toBe("$7.46 for 6 · all priced");
  });
  it("estimates the total when there is no per serving figure", () => {
    expect(costLines(costOf([], 8, null), 6, 6, false).headline).toBe("est. $7.46");
  });
  it("scales the total with the servings but not the per serving figure", () => {
    const out = costLines(costOf([]), 12, 6, false);
    expect(out.headline).toBe("$1.24 a serving");
    expect(out.detail).toBe("$14.92 for 12 · all 8 lines priced");
  });
});

function nline(name: string, over: Partial<NutritionLine> = {}): NutritionLine {
  return {
    key: name,
    ingredient_key: name,
    measured: true,
    skipped: false,
    ...over,
  } as NutritionLine;
}

const FIGURE = { kcal: 172.6, protein_g: 19.2, fat_g: 8.8, carbs_g: 5.4, sodium_mg: 650.3 };

function nutrition(lines: NutritionLine[], over: Partial<RecipeNutrition> = {}): RecipeNutrition {
  const counted = lines.filter((l) => l.measured && !l.skipped).length;
  return {
    servings: 4,
    per_serving: FIGURE,
    counted,
    total_lines: Math.max(lines.length, 1),
    lines,
    ...over,
  } as RecipeNutrition;
}

describe("nutritionLines", () => {
  const full = [nline("chicken"), nline("rice")];
  it("is null with no lines", () => {
    expect(nutritionLines(nutrition([], { total_lines: 0 }), false)).toBeNull();
  });
  it("gives the figure, rounded", () => {
    expect(nutritionLines(nutrition(full), false)).toEqual({
      headline: "173 kcal",
      detail: "19 g protein · 9 g fat · 5 g carbs · 650 mg sodium.",
    });
    expect(nutritionLines(nutrition(full), true)?.detail).toBe("19 g protein");
  });
  it("explains one line with no amount", () => {
    const n = nutrition([...full, nline("green-onion", { measured: false })]);
    expect(nutritionLines(n, false)?.detail).toBe(
      "19 g protein · 9 g fat · 5 g carbs · 650 mg sodium. " +
        "Green onion has no amount, so it is not counted.",
    );
    expect(nutritionLines(n, true)?.detail).toBe("19 g protein · green onion not counted");
  });
  it("explains one line left out", () => {
    const n = nutrition([...full, nline("salt", { skipped: true })]);
    expect(nutritionLines(n, false)?.detail).toContain("Salt is left out, as you chose.");
  });
  it("groups several by reason", () => {
    const n = nutrition([
      ...full,
      nline("green-onion", { measured: false }),
      nline("parsley", { skipped: true }),
      nline("salt", { measured: false }),
    ]);
    expect(nutritionLines(n, false)?.detail).toContain(
      "Not counted: green onion and salt (no amount), parsley (left out).",
    );
    expect(nutritionLines(n, true)?.detail).toBe("19 g protein · 3 not counted");
  });
  it("names a line both unmeasured and skipped once, as left out", () => {
    const n = nutrition([...full, nline("salt", { measured: false, skipped: true })]);
    expect(nutritionLines(n, false)?.detail).toContain("Salt is left out, as you chose.");
    expect(nutritionLines(n, true)?.detail).toBe("19 g protein · salt not counted");
  });
  it("uses the key when the ingredient key is empty", () => {
    const n = nutrition([...full, nline("sea-salt", { ingredient_key: "", skipped: true })]);
    expect(nutritionLines(n, false)?.detail).toContain("Sea salt is left out");
  });
  it("is unavailable without a figure", () => {
    const blocked = nutrition(full, { per_serving: null, counted: 0, total_lines: 8 });
    expect(nutritionLines(blocked, false)).toEqual({
      headline: "Nutrition unavailable",
      detail: "8 of 8 ingredients can't be counted.",
    });
    const some = nutrition(full, { per_serving: null, counted: 6, total_lines: 8 });
    expect(nutritionLines(some, true)?.detail).toBe("2 of 8 ingredients can't be counted.");
    const noServings = nutrition(full, { per_serving: null, counted: 2, total_lines: 2 });
    expect(nutritionLines(noServings, false)?.detail).toBe(
      "The recipe doesn't say how many it serves.",
    );
  });
});
