import { describe, expect, it } from "vitest";

import type { PlannedMeal, PlanPick, RecipeSummary } from "./api";
import { costLine, resultCount, timeLine, weekMarks } from "./recipeCards";

const times = (prep: number | null, cook: number | null, servings: number | null) => ({
  prep_minutes: prep,
  cook_minutes: cook,
  servings,
});

describe("timeLine", () => {
  it("joins the minutes and the servings", () => {
    expect(timeLine(times(5, 15, 6))).toBe("20 min · serves 6");
  });

  it("gives the minutes alone", () => {
    expect(timeLine(times(20, null, null))).toBe("20 min");
  });

  it("gives the servings alone", () => {
    expect(timeLine(times(null, null, 4))).toBe("serves 4");
  });

  it("is null with neither", () => {
    expect(timeLine(times(null, null, null))).toBeNull();
    expect(timeLine(times(0, 0, null))).toBeNull();
  });
});

describe("costLine", () => {
  it("says how many lines are priced when some are not", () => {
    expect(costLine({ per_serving: 1.24, priced: 7, total_lines: 8 })?.replace(/\u00a0/g, " ")).toBe(
      "$1.24 a serving, 7 of 8 priced",
    );
  });

  it("keeps the count in one piece, so a narrow card breaks the line after the comma", () => {
    expect(costLine({ per_serving: 1.24, priced: 7, total_lines: 8 })).toBe(
      "$1.24\u00a0a\u00a0serving, 7\u00a0of\u00a08\u00a0priced",
    );
  });

  it("drops the count when every line is priced", () => {
    expect(costLine({ per_serving: 3.92, priced: 5, total_lines: 5 })).toBe("$3.92\u00a0a\u00a0serving");
  });

  it("is null without a cost", () => {
    expect(costLine(null)).toBeNull();
  });
});

describe("resultCount", () => {
  it("names the meal, plural", () => {
    expect(resultCount(40, "dinner")).toBe("40 dinners");
    expect(resultCount(12, "breakfast")).toBe("12 breakfasts");
    expect(resultCount(3, "lunch")).toBe("3 lunches");
    expect(resultCount(5, "snack")).toBe("5 snacks");
  });

  it("is singular for one", () => {
    expect(resultCount(1, "dinner")).toBe("1 dinner");
    expect(resultCount(1, null)).toBe("1 recipe");
  });

  it("says recipes with no meal", () => {
    expect(resultCount(60, null)).toBe("60 recipes");
  });
});

const recipe = (id: number) => ({ id }) as RecipeSummary;
const planned = (id: number, plan_date: string) => ({ plan_date, recipe: recipe(id) }) as PlannedMeal;
const pick = (id: number, suggested: boolean) =>
  ({ id: id * 10, suggested, recipe: recipe(id) }) as PlanPick;

// 2026-12-16 is a Wednesday.
const WED = "2026-12-16";

describe("weekMarks", () => {
  it("marks the next planned day on or after today", () => {
    const marks = weekMarks([planned(1, "2026-12-15"), planned(1, "2026-12-17")], [], WED);
    expect(marks.get(1)).toEqual({ kind: "planned", day: "Thu" });
  });

  it("says today for a meal planned today", () => {
    const marks = weekMarks([planned(1, WED), planned(1, "2026-12-18")], [], WED);
    expect(marks.get(1)).toEqual({ kind: "planned", day: "today" });
  });

  it("falls back to the latest earlier day", () => {
    const marks = weekMarks([planned(1, "2026-12-14"), planned(1, "2026-12-15")], [], WED);
    expect(marks.get(1)).toEqual({ kind: "planned", day: "Tue" });
    expect(weekMarks([planned(2, "2026-12-14")], [], WED).get(2)).toEqual({
      kind: "planned",
      day: "Mon",
    });
  });

  it("lets planned win over a pick", () => {
    const marks = weekMarks([planned(1, "2026-12-17")], [pick(1, false)], WED);
    expect(marks.get(1)).toEqual({ kind: "planned", day: "Thu" });
  });

  it("marks a suggested pick as suggested and an owner pick as picked", () => {
    const marks = weekMarks([], [pick(1, true), pick(2, false)], WED);
    expect(marks.get(1)).toEqual({ kind: "suggested" });
    expect(marks.get(2)).toEqual({ kind: "picked" });
  });

  it("leaves other recipes out", () => {
    expect(weekMarks([], [], WED).size).toBe(0);
  });
});
