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

  it("gives a word to the line that names it whole, not to lines sharing a word", () => {
    const lemon = line("lemon juice", "lemon-juice");
    const lime = line("lime juice", "lime-juice");
    expect(names(inThisStep("Squeeze in the lemon juice.", [lime, lemon]))).toEqual(["lemon juice"]);

    const powder = line("garlic powder", "garlic-powder");
    const chili = line("chili powder", "chili-powder");
    expect(names(inThisStep("Add the garlic powder.", [GARLIC, powder, chili]))).toEqual([
      "garlic powder",
    ]);

    const white = line("granulated sugar", "granulated-sugar");
    expect(names(inThisStep("Stir in the brown sugar.", [white, SUGAR]))).toEqual([SUGAR.name]);

    const salt = line("salt", "salt");
    const black = line("black pepper", "black-pepper");
    const bell = line("red bell pepper, diced", "red-bell-pepper");
    expect(names(inThisStep("Season with salt and black pepper.", [salt, black, bell]))).toEqual([
      "salt",
      "black pepper",
    ]);
  });

  it("lets a leftover last word stand for every line that ends in it", () => {
    const fish = line("fish sauce", "fish-sauce");
    expect(names(inThisStep("Pour in the sauce.", [SOY, fish]))).toEqual([SOY.name, "fish sauce"]);
  });

  it("finds a whole key written as an irregular plural", () => {
    const sage = line("fresh sage leaves", "fresh-sage-leaf");
    expect(names(inThisStep("Fry the sage leaves until crisp.", [sage]))).toEqual([sage.name]);
    const berries = line("blueberries", "blueberry");
    expect(names(inThisStep("Fold in the blueberries.", [berries]))).toEqual(["blueberries"]);
  });
});
