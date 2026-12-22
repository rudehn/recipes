import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { FoodChoice, NutritionLine, RecipeNutrition } from "../api";
import { mockBackend, type Routes } from "../test/backend";
import { recipe } from "../test/fixtures";
import { renderApp } from "../test/render";

const cake = recipe({
  id: 1,
  title: "Almond cake",
  servings: 4,
  ingredients: [
    { id: 10, name: "all-purpose flour", quantity: 1, unit: "cup" },
    { id: 11, name: "almond flour", quantity: 1, unit: "cup" },
    { id: 12, name: "salt, to taste", quantity: null, unit: null },
  ],
});

function line(overrides: Partial<NutritionLine>): NutritionLine {
  return {
    ingredient_id: 0,
    name: "",
    key: "",
    measured: true,
    skipped: false,
    food: null,
    hand_picked: false,
    grams: null,
    nutrients: null,
    issue: null,
    ingredient_key: overrides.key ?? "",
    ...overrides,
  };
}

const FLOUR = line({
  ingredient_id: 10,
  name: "all-purpose flour",
  key: "flour",
  food: {
    fdc_id: 168894,
    description: "Wheat flour, white, all-purpose, enriched, bleached",
    category: "Cereal Grains and Pasta",
    per_100g: { kcal: 364, protein_g: 10.3, fat_g: 1, carbs_g: 76.3, sodium_mg: 2 },
  },
  grams: 125,
  nutrients: { kcal: 455, protein_g: 12.9, fat_g: 1.2, carbs_g: 95.4, sodium_mg: 2.5 },
});

const ALMONDS: FoodChoice = {
  fdc_id: 170567,
  description: "Nuts, almonds",
  category: "Nut and Seed Products",
  per_100g: { kcal: 579, protein_g: 21.2, fat_g: 49.9, carbs_g: 21.6, sodium_mg: 1 },
};

const UNCHOSEN = line({ ingredient_id: 11, name: "almond flour", key: "almond-flour", issue: "no_food" });

const CHOSEN = line({
  ingredient_id: 11,
  name: "almond flour",
  key: "almond-flour",
  food: ALMONDS,
  hand_picked: true,
  grams: 143,
  nutrients: { kcal: 828, protein_g: 30.3, fat_g: 71.4, carbs_g: 30.9, sodium_mg: 1.4 },
});

const TO_TASTE = line({ ingredient_id: 12, name: "salt, to taste", key: "salt", measured: false });

const PER_SERVING = { kcal: 320.8, protein_g: 10.8, fat_g: 18.2, carbs_g: 31.6, sodium_mg: 1 };

function nutrition(overrides: Partial<RecipeNutrition>): RecipeNutrition {
  return {
    servings: 4,
    per_serving: PER_SERVING,
    counted: 2,
    total_lines: 2,
    lines: [FLOUR, CHOSEN, TO_TASTE],
    ...overrides,
  };
}

const INCOMPLETE = nutrition({ per_serving: null, counted: 1, lines: [FLOUR, UNCHOSEN, TO_TASTE] });

function withNutrition(answer: RecipeNutrition | (() => RecipeNutrition), extra: Routes = {}) {
  return mockBackend({
    "GET /api/recipes/:id/nutrition": answer,
    "GET /api/recipes/:id": cake,
    ...extra,
  });
}

/** The nutrition breakdown's fold, found by its summary. */
function breakdown(): HTMLElement | null {
  return screen.queryByText("Nutrition breakdown")?.closest("details") ?? null;
}

/** An ingredient's row in the nutrition breakdown, not the ingredient list. */
function breakdownRow(name: string): HTMLElement {
  const list = screen.getByRole("list", { name: "Nutrition breakdown" });
  return within(list).getByText(name).closest<HTMLElement>("li")!;
}

describe("RecipeDetailPage nutrition", () => {
  it("shows the figure per serving when every ingredient is counted", async () => {
    withNutrition(nutrition({}));
    renderApp("/recipes/1");

    expect(await screen.findByText("Per serving")).toBeInTheDocument();
    expect(screen.getByText("321 kcal")).toBeInTheDocument();
    // Salt to taste is not counted, and the figure says so.
    expect(
      screen.getByText(
        "11 g protein · 18 g fat · 32 g carbs · 1 mg sodium. Salt has no amount, so it is not counted.",
      ),
    ).toBeInTheDocument();
  });

  it("keeps a complete breakdown folded until it is asked for", async () => {
    withNutrition(nutrition({}));
    const { user } = renderApp("/recipes/1");
    await screen.findByText("321 kcal");

    const section = breakdown()!;
    expect(section).not.toHaveAttribute("open");

    await user.click(screen.getByRole("button", { name: "Breakdown" }));

    expect(section).toHaveAttribute("open");
    // A complete figure can still be the wrong food, which only the row shows.
    expect(within(breakdownRow("almond flour")).getByText(/Nuts, almonds/)).toBeInTheDocument();
    expect(within(breakdownRow("almond flour")).getByText(/your choice/)).toBeInTheDocument();
  });

  it("withholds the figure when an ingredient cannot be counted, and says why", async () => {
    withNutrition(INCOMPLETE);
    renderApp("/recipes/1");

    expect(await screen.findByText("Nutrition unavailable")).toBeInTheDocument();
    expect(screen.getByText("1 of 2 ingredients can't be counted.")).toBeInTheDocument();
    expect(screen.queryByText(/^[\d,]+ kcal$/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "See why" })).toBeInTheDocument();

    // Open by itself: the reasons are what the reader needs next.
    expect(breakdown()).toHaveAttribute("open");
    const almond = breakdownRow("almond flour");
    expect(within(almond).getByText("No food chosen")).toBeInTheDocument();
    expect(within(almond).getByText("no food chosen")).toBeInTheDocument();
    expect(within(breakdownRow("all-purpose flour")).getByText("125 g · 455 kcal")).toBeInTheDocument();
    expect(screen.getByText(/leaves them to taste: salt, to taste\./)).toBeInTheDocument();
  });

  it("says when the recipe does not say how many it serves", async () => {
    withNutrition(nutrition({ servings: null, per_serving: null }));
    renderApp("/recipes/1");

    expect(await screen.findByText("The recipe doesn't say how many it serves.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add the servings" })).toHaveAttribute(
      "href",
      "/recipes/1/edit",
    );
  });

  it("counts an ingredient once a food is chosen for it", async () => {
    let chosen = false;
    const backend = withNutrition(() => (chosen ? nutrition({}) : INCOMPLETE), {
      "GET /api/nutrition/foods": [ALMONDS],
      "PUT /api/nutrition/match": () => {
        chosen = true;
      },
    });
    const { user } = renderApp("/recipes/1");
    await screen.findByText("Nutrition unavailable");

    await user.click(within(breakdownRow("almond flour")).getByRole("button", { name: "Choose food" }));

    const dialog = await screen.findByRole("dialog", { name: "Food for “almond flour”" });
    // Searched for the ingredient before a word is typed.
    await user.click(await within(dialog).findByRole("button", { name: /Nuts, almonds/ }));

    expect(backend.requestsTo("GET /api/nutrition/foods")[0].searchParams.get("q")).toBe(
      "almond flour",
    );
    expect(backend.requestsTo("PUT /api/nutrition/match")[0].body).toEqual({
      key: "almond-flour",
      fdc_id: 170567,
    });
    expect(await screen.findByText("321 kcal")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("names the other recipes a food choice will change before it is made", async () => {
    const backend = withNutrition(INCOMPLETE, {
      "GET /api/nutrition/foods": [ALMONDS],
      "GET /api/nutrition/uses": [
        { id: 1, title: "Almond cake" },
        { id: 7, title: "Macarons" },
        { id: 8, title: "Frangipane tart" },
        { id: 9, title: "Almond biscotti" },
        { id: 10, title: "Financiers" },
      ],
    });
    const { user } = renderApp("/recipes/1");
    await screen.findByText("Nutrition unavailable");

    await user.click(within(breakdownRow("almond flour")).getByRole("button", { name: "Choose food" }));
    const dialog = await screen.findByRole("dialog");

    // This recipe is not an "other" one, and a long list is cut short.
    expect(
      await within(dialog).findByText(
        "Also changes 4 other recipes: Macarons, Frangipane tart, Almond biscotti and 1 more.",
      ),
    ).toBeInTheDocument();
    expect(backend.requestsTo("GET /api/nutrition/uses")[0].searchParams.get("key")).toBe(
      "almond-flour",
    );
  });

  it("says when no other recipe uses the ingredient yet", async () => {
    withNutrition(INCOMPLETE, {
      "GET /api/nutrition/foods": [],
      "GET /api/nutrition/uses": [{ id: 1, title: "Almond cake" }],
    });
    const { user } = renderApp("/recipes/1");
    await screen.findByText("Nutrition unavailable");

    await user.click(within(breakdownRow("almond flour")).getByRole("button", { name: "Choose food" }));

    expect(
      await screen.findByText(
        "No other recipe uses “almond flour” yet. A choice here holds for any that do later.",
      ),
    ).toBeInTheDocument();
  });

  it("leaves an ingredient out when a person says it does not count", async () => {
    // A misspelling ("paprica") is in no food list, and a sprinkle of it
    // should not hold up the rest of the recipe.
    let skipped = false;
    const backend = withNutrition(
      () =>
        skipped
          ? nutrition({
              counted: 1,
              total_lines: 1,
              lines: [FLOUR, line({ ...UNCHOSEN, issue: null, skipped: true, hand_picked: true }), TO_TASTE],
            })
          : INCOMPLETE,
      {
        "GET /api/nutrition/foods": [],
        "PUT /api/nutrition/match": () => {
          skipped = true;
        },
        "DELETE /api/nutrition/match": undefined,
      },
    );
    const { user } = renderApp("/recipes/1");
    await screen.findByText("Nutrition unavailable");

    await user.click(within(breakdownRow("almond flour")).getByRole("button", { name: "Choose food" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Don’t count this ingredient" }));

    expect(backend.requestsTo("PUT /api/nutrition/match")[0].body).toEqual({
      key: "almond-flour",
      fdc_id: null,
    });
    expect(await screen.findByText("321 kcal")).toBeInTheDocument();
    // The salt to taste and the one left out.
    expect(
      screen.getByText(
        "11 g protein · 18 g fat · 32 g carbs · 1 mg sodium. " +
          "Not counted: salt (no amount), almond flour (left out).",
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Breakdown" }));
    const row = breakdownRow("almond flour");
    expect(within(row).getByText(/Not counted/)).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: "Count it" }));

    expect(backend.requestsTo("DELETE /api/nutrition/match")[0].searchParams.get("key")).toBe(
      "almond-flour",
    );
  });

  it("lists the food in force first, whatever the search returns", async () => {
    const BLANCHED: FoodChoice = {
      fdc_id: 170568,
      description: "Nuts, almonds, blanched",
      category: "Nut and Seed Products",
      per_100g: { kcal: 590, protein_g: 21.4, fat_g: 52.5, carbs_g: 18.7, sodium_mg: 19 },
    };
    // The chosen food comes back second, and must not be listed twice.
    withNutrition(nutrition({}), { "GET /api/nutrition/foods": [BLANCHED, ALMONDS] });
    const { user } = renderApp("/recipes/1");
    await screen.findByText("321 kcal");
    await user.click(screen.getByRole("button", { name: "Breakdown" }));

    await user.click(within(breakdownRow("almond flour")).getByRole("button", { name: "Change food" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("button", { name: /Nuts, almonds, blanched/ });

    // The foods are the toggles; the ways out (don't count, open the page) are not.
    const listed = within(dialog)
      .getAllByRole("button")
      .filter((button) => button.hasAttribute("aria-pressed"))
      .map((button) => button.firstElementChild!.textContent);
    expect(listed).toEqual(["Nuts, almonds", "Nuts, almonds, blanched"]);
  });

  it("goes back to the default food", async () => {
    const backend = withNutrition(nutrition({}), { "DELETE /api/nutrition/match": undefined });
    const { user } = renderApp("/recipes/1");
    await screen.findByText("321 kcal");
    await user.click(screen.getByRole("button", { name: "Breakdown" }));

    await user.click(within(breakdownRow("almond flour")).getByRole("button", { name: "Use default" }));

    expect(backend.requestsTo("DELETE /api/nutrition/match")[0].searchParams.get("key")).toBe(
      "almond-flour",
    );
  });

  it("sends a problem with the recipe line to the edit page rather than the picker", async () => {
    withNutrition(
      nutrition({
        per_serving: null,
        counted: 1,
        lines: [FLOUR, line({ ...UNCHOSEN, issue: "amount_in_name" }), TO_TASTE],
      }),
    );
    renderApp("/recipes/1");
    await screen.findByText("Nutrition unavailable");

    const row = breakdownRow("almond flour");
    expect(within(row).getByText("amount is in the name")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "Edit line" })).toHaveAttribute(
      "href",
      "/recipes/1/edit",
    );
    expect(within(row).queryByRole("button", { name: "Choose food" })).not.toBeInTheDocument();
  });

  describe("arriving from the recipes page's “Needs a look”", () => {
    /** Put the breakdown's rows `top` pixels down, under an 88px header. */
    function layoutRowsAt(top: number) {
      // Every other property reads as unset, as the role queries ask for some.
      vi.spyOn(window, "getComputedStyle").mockReturnValue({
        scrollMarginTop: "88px",
        getPropertyValue: () => "",
      } as unknown as CSSStyleDeclaration);
      vi.spyOn(HTMLLIElement.prototype, "getBoundingClientRect").mockReturnValue({
        top,
        bottom: top + 40,
      } as DOMRect);
    }

    it("opens the breakdown at the ingredient the link was followed for", async () => {
      // A complete figure keeps the breakdown folded, which would hide the
      // very line the link pointed at.
      layoutRowsAt(2_000);
      const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
      withNutrition(nutrition({}));
      renderApp("/recipes/1?nutrition=11");
      await screen.findByText("321 kcal");

      expect(breakdown()).toHaveAttribute("open");
      const row = breakdownRow("almond flour");
      expect(row).toHaveAttribute("aria-current", "true");
      expect(breakdownRow("all-purpose flour")).not.toHaveAttribute("aria-current");
      expect(scrollIntoView.mock.instances).toEqual([row]);
      expect(row).toHaveFocus();
    });

    it("waits for the plan before it scrolls, since the plan mark sits above", async () => {
      layoutRowsAt(2_000);
      const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
      let answer: (value: unknown) => void = () => {};
      const plan = new Promise((resolve) => (answer = resolve));
      withNutrition(nutrition({}), { "GET /api/meal-plan": () => plan });
      renderApp("/recipes/1?nutrition=11");
      await screen.findByText("321 kcal");

      expect(scrollIntoView).not.toHaveBeenCalled();
      answer([]);

      await waitFor(() =>
        expect(scrollIntoView.mock.instances).toEqual([breakdownRow("almond flour")]),
      );
    });

    it("marks the line in the breakdown, not the ingredient list", async () => {
      withNutrition(INCOMPLETE);
      renderApp("/recipes/1?nutrition=11");
      await screen.findByText("Nutrition unavailable");

      const ingredients = screen.getByRole("list", { name: "Ingredients" });
      const listed = within(ingredients).getByText("almond flour");
      expect(listed.closest("li")).not.toHaveAttribute("aria-current");
      expect(breakdownRow("almond flour")).toHaveAttribute("aria-current", "true");
    });

    it("can still be folded away once it has been read", async () => {
      withNutrition(nutrition({}));
      const { user } = renderApp("/recipes/1?nutrition=11");
      await screen.findByText("321 kcal");

      await user.click(screen.getByText("Nutrition breakdown"));

      expect(breakdown()).not.toHaveAttribute("open");
    });
  });

  it("says nothing about a recipe with nothing measured", async () => {
    withNutrition(nutrition({ per_serving: null, counted: 0, total_lines: 0, lines: [TO_TASTE] }));
    renderApp("/recipes/1");
    await screen.findByRole("heading", { name: "Almond cake" });

    expect(screen.queryByText(/Nutrition|kcal|Per serving/)).not.toBeInTheDocument();
    expect(breakdown()).toBeNull();
  });

  it("links each name in the breakdown to its ingredient's page", async () => {
    withNutrition(INCOMPLETE);
    renderApp("/recipes/1");
    await screen.findByText("Nutrition unavailable");

    const lines = screen.getByRole("list", { name: "Nutrition breakdown" });
    expect(within(lines).getByRole("link", { name: "almond flour" })).toHaveAttribute(
      "href",
      "/ingredients/almond-flour",
    );
  });
});
