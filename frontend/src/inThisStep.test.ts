import { describe, expect, it } from "vitest";

import type { Ingredient } from "./api";
import { inThisStep } from "./inThisStep";

const line = (name: string, key: string | null): Ingredient => ({ name, key, quantity: 1, unit: null });

// The board's turkey bowls, with the keys the server gives them.
const TURKEY = line("93% lean ground turkey (a pound to a pound and a half also works)", "93-lean-ground-turkey");
const SOY = line("soy sauce (or Tamari if gluten free)", "soy-sauce");
const SUGAR = line("brown sugar", "brown-sugar");
const GARLIC = line("garlic, finely minced", "garlic");
const OIL = line("coconut oil", "coconut-oil");
const ONIONS = line("green onions, for garnish", "green-onion");
const BOWLS = [TURKEY, SOY, SUGAR, GARLIC, OIL, ONIONS];

const names = (lines: Ingredient[]) => lines.map((l) => l.name);

describe("inThisStep", () => {
  it("finds the lines a step names, in the recipe's order", () => {
    const step =
      "Brown your turkey: In a large skillet over medium high heat, add your coconut oil. When hot, add your turkey.";
    expect(names(inThisStep(step, BOWLS))).toEqual([TURKEY.name, OIL.name]);
  });

  it("finds a line by the last word of its key", () => {
    expect(names(inThisStep("Add your sauce to the turkey and cook until thickened.", BOWLS))).toEqual(
      [TURKEY.name, SOY.name],
    );
  });

  it("finds a whole key written as a plural", () => {
    expect(names(inThisStep("Garnish with the green onions.", BOWLS))).toEqual([ONIONS.name]);
    expect(names(inThisStep("Whisk the eggs.", [line("large eggs", "egg")]))).toEqual(["large eggs"]);
  });

  it("does not find a line by a short last word alone", () => {
    expect(inThisStep("Warm the olive oil.", [OIL])).toEqual([]);
  });

  it("does not find a line inside another word", () => {
    expect(inThisStep("Season with garlicky butter.", [GARLIC])).toEqual([]);
  });

  it("finds nothing in a step that names no ingredient", () => {
    expect(inThisStep("Let it rest for 2 minutes.", BOWLS)).toEqual([]);
  });

  it("uses a line's name when it has no key", () => {
    expect(names(inThisStep("Stir in the brown sugar.", [line("Brown sugar", null)]))).toEqual([
      "Brown sugar",
    ]);
  });
});
