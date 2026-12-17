import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HttpError, mockBackend, type MockRequest } from "../test/backend";
import { ingredientDetail, ingredientLine, itemPrice, mergeSuggestion, riverside } from "../test/fixtures";
import { renderApp } from "../test/render";

const cumin = ingredientDetail({
  key: "cumin",
  name: "cumin",
  also_called: ["ground cumin"],
  merged: [{ key: "ground-cumin", name: "ground cumin" }],
  recipe_count: 2,
  lines: [
    ingredientLine({ ingredient_id: 11, recipe_id: 4, recipe_title: "Chili", name: "ground cumin", quantity: 2, unit: "tsp" }),
    ingredientLine({ ingredient_id: 12, recipe_id: 5, recipe_title: "Salsa", name: "cumin", quantity: 0.75, unit: "tsp" }),
  ],
  product: { status: "picked", product: itemPrice({ product_id: "111", description: "McCormick Ground Cumin", regular: 3.49 }) },
  food: { status: "default", food: { fdc_id: 170923, description: "Spices, cumin seed", category: "Spices", per_100g: { kcal: 375, protein_g: 18, fat_g: 22, carbs_g: 44, sodium_mg: 168 } } },
});

describe("IngredientPage", () => {
  it("saves the ingredient's note, and only once it has changed", async () => {
    let note = "Toast it first.";
    const backend = mockBackend({
      "GET /api/ingredients/:key": () => ({ ...cumin, note }),
      "PUT /api/ingredients/:key/note": ({ body }: MockRequest) => {
        note = (body as { text: string }).text;
      },
    });
    const { user } = renderApp("/ingredients/cumin");

    const box = await screen.findByRole("textbox", { name: "Note" });
    expect(box).toHaveValue("Toast it first.");
    const save = screen.getByRole("button", { name: "Save note" });
    expect(save).toHaveAttribute("aria-disabled", "true");
    await user.click(save);
    expect(backend.requestsTo("PUT /api/ingredients/:key/note")).toHaveLength(0);

    await user.clear(box);
    await user.type(box, "Whole seeds keep longer.");
    await user.click(save);

    await waitFor(() => expect(backend.requestsTo("PUT /api/ingredients/:key/note")).toHaveLength(1));
    const sent = backend.requestsTo("PUT /api/ingredients/:key/note")[0];
    expect(sent.path).toBe("/api/ingredients/cumin/note");
    expect(sent.body).toEqual({ text: "Whole seeds keep longer." });
    await waitFor(() => expect(backend.requestsTo("GET /api/ingredients/:key")).toHaveLength(2));
    // The box starts again from the saved note, and Save note, the same
    // button, keeps focus throughout.
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Note" })).toHaveValue("Whole seeds keep longer."));
    expect(screen.getByRole("textbox", { name: "Note" })).toBe(box);
    expect(screen.getByRole("button", { name: "Save note" })).toBe(save);
    expect(save).toHaveFocus();
    expect(save).toHaveAttribute("aria-disabled", "true");
  });

  it("does not send the note again while the page reloads after a save", async () => {
    let note = "";
    let answer: (() => void) | null = null;
    const backend = mockBackend({
      "GET /api/ingredients/:key": () =>
        backend.requestsTo("PUT /api/ingredients/:key/note").length === 0
          ? { ...cumin, note }
          : new Promise((resolve) => {
              answer = () => resolve({ ...cumin, note });
            }),
      "PUT /api/ingredients/:key/note": ({ body }: MockRequest) => {
        note = (body as { text: string }).text;
      },
    });
    const { user } = renderApp("/ingredients/cumin");
    await user.click(await screen.findByRole("button", { name: "Add a note" }));
    const box = screen.getByRole("textbox", { name: "Note" });
    await user.type(box, "Whole.");
    const save = screen.getByRole("button", { name: "Save note" });

    await user.click(save);
    await waitFor(() => expect(answer).not.toBeNull());
    expect(save).toHaveAttribute("aria-disabled", "true");
    await user.click(save);
    expect(backend.requestsTo("PUT /api/ingredients/:key/note")).toHaveLength(1);

    answer!();
    await waitFor(() => expect(box).toHaveValue("Whole."));
    expect(save).toHaveAttribute("aria-disabled", "true");
  });

  it("says where the note is shown", async () => {
    mockBackend({ "GET /api/ingredients/:key": { ...cumin, note: "Toast it first." } });
    renderApp("/ingredients/cumin");

    expect(await screen.findByRole("textbox", { name: "Note" })).toHaveAccessibleDescription(
      "Only you see it, on this ingredient's lines in recipes, cook mode and the grocery list.",
    );
  });

  it("puts keyboard focus on Add a note when a note is cleared and saved", async () => {
    let note = "Toast it first.";
    mockBackend({
      "GET /api/ingredients/:key": () => ({ ...cumin, note }),
      "PUT /api/ingredients/:key/note": ({ body }: MockRequest) => {
        note = (body as { text: string }).text;
      },
    });
    const { user } = renderApp("/ingredients/cumin");
    await user.clear(await screen.findByRole("textbox", { name: "Note" }));
    await user.click(screen.getByRole("button", { name: "Save note" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Add a note" })).toHaveFocus());
    expect(screen.queryByRole("textbox", { name: "Note" })).not.toBeInTheDocument();
  });

  it("offers Add a note when there is none, and opens the box with focus in it", async () => {
    mockBackend({ "GET /api/ingredients/:key": cumin });
    const { user } = renderApp("/ingredients/cumin");
    const card = await screen.findByRole("region", { name: "Note" });
    expect(within(card).queryByRole("textbox")).not.toBeInTheDocument();

    await user.click(within(card).getByRole("button", { name: "Add a note" }));

    expect(within(card).getByRole("textbox", { name: "Note" })).toHaveFocus();
    expect(within(card).queryByRole("button", { name: "Add a note" })).not.toBeInTheDocument();
  });

  const stocked = { ...cumin, staple: { id: 7, name: "cumin", in_stock: true } };
  const notPriced = { ...cumin, product: { status: "not_priced" as const, product: null } };
  const automatic = { ...cumin, product: { ...cumin.product!, status: "auto" as const } };

  it.each([
    ["Keep it as a staple", "button", "Out of stock", cumin, stocked, "POST /api/pantry", { id: 7, name: "cumin", in_stock: true }],
    ["Stop keeping it as a staple", "button", "Keep it as a staple", stocked, cumin, "DELETE /api/pantry/:id", undefined],
    ["Don’t price this", "button", "Back to automatic", cumin, notPriced, "PUT /api/pricing/match", undefined],
    ["Back to automatic", "button", "Change product", cumin, automatic, "DELETE /api/pricing/match", undefined],
  ])("keeps keyboard focus in its card after %s", async (pressed, role, name, before, after, route, answer) => {
    let written = false;
    mockBackend({
      // The backend answers the write, and the reload returns the state after it.
      "GET /api/ingredients/:key": () => (written ? after : before),
      [route]: () => {
        written = true;
        return answer;
      },
    });
    const { user } = renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    await user.click(screen.getByRole("button", { name: pressed }));

    await waitFor(() => expect(screen.getByRole(role, { name })).toHaveFocus());
  });

  it("keeps keyboard focus on the staple's stock button as it flips", async () => {
    let inStock = true;
    mockBackend({
      "GET /api/ingredients/:key": () => ({ ...stocked, staple: { ...stocked.staple, in_stock: inStock } }),
      "PUT /api/pantry/:id": ({ body }: MockRequest) => {
        inStock = (body as { in_stock: boolean }).in_stock;
        return { ...stocked.staple, in_stock: inStock };
      },
    });
    const { user } = renderApp("/ingredients/cumin");
    const toggle = await screen.findByRole("button", { name: "Out of stock" });

    await user.click(toggle);

    await waitFor(() => expect(screen.getByRole("button", { name: "In stock" })).toBe(toggle));
    expect(toggle).toHaveFocus();
  });

  it("out of stock staple offers In stock in the header", async () => {
    let inStock = false;
    const backend = mockBackend({
      "GET /api/ingredients/:key": () => ({ ...stocked, staple: { ...stocked.staple, in_stock: inStock } }),
      "PUT /api/pantry/:id": ({ body }: MockRequest) => {
        inStock = (body as { in_stock: boolean }).in_stock;
        return { ...stocked.staple, in_stock: inStock };
      },
    });
    const { user } = renderApp("/ingredients/cumin");
    const header = (await screen.findByRole("heading", { level: 1, name: "cumin" })).closest("header")!;
    expect(within(header).getByText("Staple, out of stock · on the grocery list")).toBeInTheDocument();
    // The button says what it changes; the panel's words say what it is now.
    expect(within(header).getByRole("button", { name: "In stock" })).toHaveAccessibleDescription(
      "Staple, out of stock · on the grocery list",
    );

    await user.click(within(header).getByRole("button", { name: "In stock" }));

    await waitFor(() => expect(within(header).getByText("Staple, in stock")).toBeInTheDocument());
    expect(backend.requestsTo("PUT /api/pantry/:id")[0].body).toEqual({ in_stock: true });
    expect(within(header).getByRole("button", { name: "Out of stock" })).toHaveAccessibleDescription("Staple, in stock");
  });

  it("reports each card's failure in that card, and clears it when another action starts", async () => {
    mockBackend({
      "GET /api/ingredients/:key": cumin,
      "POST /api/pantry": new HttpError(502, "The server is having a moment."),
      "PUT /api/pricing/match": undefined,
    });
    const { user } = renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    await user.click(screen.getByRole("button", { name: "Keep it as a staple" }));

    // The staple's state heads the page, so its failure is with the page's banners, above the name.
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The server is having a moment.");
    expect(alert.closest("section")).toBeNull();
    const heading = screen.getByRole("heading", { level: 1, name: "cumin" });
    expect(alert.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole("alert")).toEqual([alert]);

    await user.click(screen.getByRole("button", { name: "Don’t price this" }));

    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it.each([
    ["the note", "Note", "PUT /api/ingredients/:key/note", async (user: ReturnType<typeof renderApp>["user"]) => {
      await user.type(screen.getByRole("textbox", { name: "Note" }), " Whole.");
      await user.click(screen.getByRole("button", { name: "Save note" }));
    }],
    ["the store", "Priced as", "DELETE /api/pricing/match", async (user: ReturnType<typeof renderApp>["user"]) => {
      await user.click(screen.getByRole("button", { name: "Back to automatic" }));
    }],
    ["the food", "Counted as", "PUT /api/nutrition/match", async (user: ReturnType<typeof renderApp>["user"]) => {
      await user.click(screen.getByRole("button", { name: "It doesn’t count" }));
    }],
    ["reading the lines again", "Used in", "POST /api/recipe-ingredients/reread", async (user: ReturnType<typeof renderApp>["user"]) => {
      await user.click(screen.getByRole("button", { name: "Re-read all 2 lines" }));
    }],
    ["turning a suggestion down", "Might be the same as", "POST /api/ingredients/suggestions/dismiss", async (user: ReturnType<typeof renderApp>["user"]) => {
      await user.click(screen.getByRole("button", { name: "Not the same" }));
    }],
  ])("reports a failure of %s first in its card", async (_, card, route, act) => {
    mockBackend({
      "GET /api/ingredients/:key": {
        ...cumin,
        note: "Toast it first.",
        suggestions: [mergeSuggestion({ from_key: "cumin-seed", from_name: "cumin seed" })],
      },
      [route]: new HttpError(502, "The server is having a moment."),
    });
    const { user } = renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    await act(user);

    const region = screen.getByRole("region", { name: card });
    const alert = await within(region).findByRole("alert");
    expect(alert).toHaveTextContent("The server is having a moment.");
    expect(alert.parentElement!.firstElementChild).toBe(alert);
    expect(screen.getAllByRole("alert")).toEqual([alert]);
  });

  it("reports a failed unmerge above the page's header", async () => {
    mockBackend({
      "GET /api/ingredients/:key": cumin,
      "DELETE /api/ingredients/merges/:key": new HttpError(502, "The server is having a moment."),
    });
    const { user } = renderApp({
      pathname: "/ingredients/cumin",
      state: { merged: { fromKey: "ground-cumin", fromName: "ground cumin", toKey: "cumin", toName: "cumin" } },
    });
    await screen.findByRole("heading", { name: "cumin" });

    await user.click(screen.getByRole("button", { name: "Unmerge ground cumin" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Unmerge" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The server is having a moment.");
    expect(alert.closest("section")).toBeNull();
    // With the page's banners, after the merged banner and before the header.
    const column = [...alert.parentElement!.children];
    const banner = screen.getByText(/Merged ground cumin into cumin/).closest('[role="status"]')!;
    expect(column.indexOf(banner)).toBe(column.indexOf(alert) - 1);
    expect(column[column.length - 1]).toBe(alert);
    expect(alert.parentElement!.nextElementSibling).toBe(screen.getByRole("heading", { level: 1 }).closest("header"));
  });

  it("clears the cards' failures when a merge into this ingredient is done", async () => {
    mockBackend({
      "GET /api/ingredients/:key": { ...cumin, suggestions: [mergeSuggestion({ from_key: "cumin-seed", from_name: "cumin seed" })] },
      "POST /api/pantry": new HttpError(502, "The server is having a moment."),
      "GET /api/ingredients": { ingredients: [], suggestions: [] },
      "POST /api/ingredients/merges/preview": {
        from_key: "cumin-seed", from_name: "cumin seed", to_key: "cumin", to_name: "cumin",
        recipes: [], product: null, food: null, staple: null, needs: [],
      },
      "POST /api/ingredients/merges": undefined,
    });
    const { user } = renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });
    await user.click(screen.getByRole("button", { name: "Keep it as a staple" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "Merge" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByRole("button", { name: "Merge" }));

    expect(await screen.findByText(/Merged cumin seed into cumin/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the ingredient on screen when a refresh fails", async () => {
    let written = false;
    mockBackend({
      "GET /api/ingredients/:key": () => (written ? new HttpError(503, "The server is restarting.") : cumin),
      "POST /api/pantry": () => {
        written = true;
        return { id: 7, name: "cumin", in_stock: true };
      },
    });
    const { user } = renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    await user.click(screen.getByRole("button", { name: "Keep it as a staple" }));

    expect(await screen.findByText(/Showing the last version that loaded/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Used in" })).toBeInTheDocument();
  });

  it("lets a long product description and a long ingredient name wrap inside their card", async () => {
    const long = "Supercalifragilisticexpialidociousflour";
    mockBackend({
      "GET /api/ingredients/:key": {
        ...cumin,
        merged: [{ key: "long", name: long }, { key: "ground-cumin", name: "ground cumin" }],
        product: {
          status: "picked",
          product: itemPrice({ description: "Simple Truth Organic® Cage Free Large Brown Eggs Grade A 12 ct" }),
        },
      },
    });
    renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    const name = screen.getByText(long);
    expect(name).toHaveClass("wrap-anywhere");
    // Its Unmerge drops under a name too long to share a line with it.
    expect(name).toHaveClass("flex-wrap");
    const description = within(screen.getByRole("region", { name: "Priced as" })).getByText(/Simple Truth/);
    expect(description).toHaveClass("font-medium", "wrap-anywhere");
    expect(description.parentElement).toHaveClass("min-w-0");
  });

  it("shows the ingredient whole: names, staple, product, food and lines", async () => {
    mockBackend({ "GET /api/ingredients/:key": cumin });
    renderApp("/ingredients/cumin");

    expect(await screen.findByRole("heading", { name: "cumin" })).toBeInTheDocument();
    expect(screen.getByText(/Also called/)).toHaveTextContent("ground cumin");
    expect(screen.getByText(/Also called/)).toHaveTextContent("Also called ground cumin (merged in) · Unmerge");
    // Drawn as a link, but a button named for the name it unmerges.
    expect(within(screen.getByText(/Also called/)).getByRole("button")).toHaveAccessibleName("Unmerge ground cumin");
    expect(screen.getByText("McCormick Ground Cumin")).toBeInTheDocument();
    expect(screen.getByText(/picked by you/)).toBeInTheDocument();
    expect(screen.getByText("Spices, cumin seed")).toBeInTheDocument();
    expect(screen.getByText("USDA · 375 kcal per 100 g · the default food")).toBeInTheDocument();
    const used = screen.getByRole("region", { name: "Used in" });
    expect(within(used).getByRole("heading", { level: 2, name: "Used in 2 recipes" })).toBeInTheDocument();
    // The aside's fact cards are the page's sections as much as Used in is,
    // so a screen reader does not file Priced as under the recipes.
    for (const name of ["Priced as", "Counted as", "Note"]) {
      expect(within(screen.getByRole("region", { name })).getByRole("heading", { level: 2, name })).toBeInTheDocument();
    }
    expect(within(used).getByRole("link", { name: "Chili" })).toHaveAttribute("href", "/recipes/4?ingredient=11");
    expect(within(used).getByText("2 tsp ground cumin")).toBeInTheDocument();
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Ingredients" })).toHaveAttribute("href", "/ingredients");
  });

  it("says when the product was matched automatically rather than picked", async () => {
    mockBackend({
      "GET /api/ingredients/:key": { ...cumin, product: { ...cumin.product!, status: "auto" } },
    });
    renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    const store = screen.getByRole("region", { name: "Priced as" });
    expect(within(store).getByText(/picked automatically/)).toBeInTheDocument();
    expect(within(store).queryByText(/picked by you/)).not.toBeInTheDocument();
  });

  it("says a product was matched automatically even when its price could not be fetched", async () => {
    mockBackend({
      "GET /api/ingredients/:key": { ...cumin, product: { status: "auto", product: null } },
    });
    renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    expect(
      screen.getByText("Picked automatically; its price could not be fetched."),
    ).toBeInTheDocument();
  });

  it("keeps an ingredient stocked, and stops", async () => {
    const backend = mockBackend({
      "GET /api/ingredients/:key": () => cumin,
      "POST /api/pantry": { id: 7, name: "cumin", in_stock: true },
    });
    const { user } = renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    await user.click(screen.getByRole("button", { name: "Keep it as a staple" }));

    await waitFor(() => expect(backend.requestsTo("POST /api/pantry")).toHaveLength(1));
    expect(backend.requestsTo("POST /api/pantry")[0].body).toEqual({ name: "cumin", in_stock: true });
  });

  it("marks a staple out of stock", async () => {
    const stocked = { ...cumin, staple: { id: 7, name: "Cumin", in_stock: true } };
    const backend = mockBackend({
      "GET /api/ingredients/:key": stocked,
      "PUT /api/pantry/:id": { ...stocked.staple, in_stock: false },
    });
    const { user } = renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });
    expect(screen.getByText("Staple, in stock")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Out of stock" }));

    await waitFor(() => expect(backend.requestsTo("PUT /api/pantry/:id")).toHaveLength(1));
    expect(backend.requestsTo("PUT /api/pantry/:id")[0].body).toEqual({ in_stock: false });
  });

  it("stops keeping a staple stocked", async () => {
    const stocked = { ...cumin, staple: { id: 7, name: "Cumin", in_stock: true } };
    const backend = mockBackend({
      "GET /api/ingredients/:key": stocked,
      "DELETE /api/pantry/:id": undefined,
    });
    const { user } = renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    await user.click(screen.getByRole("button", { name: "Stop keeping it as a staple" }));

    await waitFor(() => expect(backend.requestsTo("DELETE /api/pantry/:id")[0].path).toBe("/api/pantry/7"));
  });

  it("says a staple no recipe uses has no recipes, as its row on the list does", async () => {
    mockBackend({
      "GET /api/ingredients/:key": ingredientDetail({ key: "saffron", name: "Saffron", recipe_count: 0, lines: [] }),
    });
    renderApp("/ingredients/saffron");

    expect(await screen.findByRole("heading", { name: "Used in no recipes" })).toBeInTheDocument();
  });

  it("says when a product is matched, as a sentence", async () => {
    mockBackend({
      "GET /api/ingredients/:key": { ...cumin, product: { status: "unseen", product: null } },
    });
    renderApp("/ingredients/cumin");

    expect(
      await screen.findByText("Not looked up yet: it is matched the first time a list needs it."),
    ).toBeInTheDocument();
  });

  it("goes back to the staples when the staple was all there was of it", async () => {
    // No recipe uses it, so once it is not a staple there is no page for it.
    const saffron = ingredientDetail({
      key: "saffron",
      name: "Saffron",
      recipe_count: 0,
      lines: [],
      staple: { id: 9, name: "Saffron", in_stock: true },
    });
    let deleted = false;
    const backend = mockBackend({
      "GET /api/ingredients/:key": () =>
        deleted ? new HttpError(404, "No ingredient called that.") : saffron,
      "DELETE /api/pantry/:id": () => {
        deleted = true;
      },
      "GET /api/ingredients": { ingredients: [], suggestions: [] },
    });
    const { user } = renderApp("/ingredients/saffron");
    await screen.findByRole("heading", { name: "Saffron" });

    await user.click(screen.getByRole("button", { name: "Stop keeping it as a staple" }));

    expect(await screen.findByRole("heading", { name: "Ingredients" })).toBeInTheDocument();
    // Focus lands on the staples it went back to, not the page.
    await waitFor(() => expect(screen.getByRole("heading", { name: "Staples" })).toHaveFocus());
    expect(screen.queryByText("No ingredient called that")).not.toBeInTheDocument();
    expect(backend.requestsTo("DELETE /api/pantry/:id")[0].path).toBe("/api/pantry/9");
  });

  it("goes back to the automatic product", async () => {
    const backend = mockBackend({
      "GET /api/ingredients/:key": cumin,
      "DELETE /api/pricing/match": undefined,
    });
    const { user } = renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    await user.click(screen.getByRole("button", { name: "Back to automatic" }));

    await waitFor(() => expect(backend.requestsTo("DELETE /api/pricing/match")).toHaveLength(1));
    expect(backend.requestsTo("DELETE /api/pricing/match")[0].searchParams.get("key")).toBe("cumin");
  });

  it("says it does not count, for every recipe", async () => {
    const backend = mockBackend({
      "GET /api/ingredients/:key": cumin,
      "PUT /api/nutrition/match": undefined,
    });
    const { user } = renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    await user.click(screen.getByRole("button", { name: "It doesn’t count" }));

    await waitFor(() =>
      expect(backend.requestsTo("PUT /api/nutrition/match")[0].body).toEqual({ key: "cumin", fdc_id: null }),
    );
  });

  it("gives each food its lines are counted as a row of its own", async () => {
    const rawRice = { fdc_id: 168877, description: "Rice, white, long-grain, raw", category: "Grains", per_100g: { kcal: 365, protein_g: 7, fat_g: 1, carbs_g: 80, sodium_mg: 5 } };
    const cookedRice = { fdc_id: 168878, description: "Rice, white, long-grain, cooked", category: "Grains", per_100g: { kcal: 130, protein_g: 3, fat_g: 0, carbs_g: 28, sodium_mg: 1 } };
    const rice = ingredientDetail({
      key: "rice",
      name: "Rice",
      food: { status: "default", food: rawRice },
      foods: [
        { key: "rice", state: null, line_count: 1, status: "default", food: rawRice },
        { key: "cooked-rice", state: "cooked", line_count: 1, status: "none", food: null },
      ],
      problems: ["no_food"],
    });
    const backend = mockBackend({
      "GET /api/ingredients/:key": rice,
      "GET /api/nutrition/foods": [cookedRice],
      "GET /api/nutrition/uses": [],
      "PUT /api/nutrition/match": undefined,
    });
    const { user } = renderApp("/ingredients/rice");
    await screen.findByRole("heading", { name: "Rice" });

    // The cooked food, with none chosen, is the one to fix; Counted as keeps the raw one.
    const own = within(screen.getByRole("region", { name: "Counted as" })).getByRole("group", { name: "Rice" });
    expect(within(own).getByText("Rice, white, long-grain, raw")).toBeInTheDocument();
    const fix = screen.getByRole("region", { name: "Pick a food" });
    expect(within(fix).getByText(/No USDA food is chosen for cooked rice,/)).toBeInTheDocument();

    await user.click(await within(fix).findByRole("button", { name: "Use Rice, white, long-grain, cooked" }));

    await waitFor(() =>
      expect(backend.requestsTo("PUT /api/nutrition/match")[0].body).toEqual({ key: "cooked-rice", fdc_id: 168878 }),
    );
    expect(backend.requestsTo("GET /api/nutrition/foods")[0].searchParams.get("q")).toBe("cooked rice");
  });

  it("names the cooked food when every line is cooked, and chooses it there", async () => {
    // "1 lb ground pork sausage (cooked, crumbled, and drained)": the line is
    // counted as cooked ground pork sausage, so that is the only food offered,
    // and it says it is the cooked one.
    const sausage = ingredientDetail({
      key: "ground-pork-sausage",
      name: "ground pork sausage",
      food: { status: "none", food: null },
      foods: [{ key: "cooked-ground-pork-sausage", state: "cooked", line_count: 1, status: "none", food: null }],
      problems: ["no_food"],
    });
    const backend = mockBackend({
      "GET /api/ingredients/:key": sausage,
      "GET /api/nutrition/foods": [],
      "GET /api/nutrition/uses": [],
      "PUT /api/nutrition/match": undefined,
    });
    const { user } = renderApp("/ingredients/ground-pork-sausage");
    await screen.findByRole("heading", { name: "ground pork sausage" });

    const cooked = screen.getByRole("region", { name: "Pick a food" });
    expect(within(cooked).getByText(/No USDA food is chosen for cooked ground pork sausage,/)).toBeInTheDocument();
    // Its only food is the one to fix, so there is nothing else to count it as.
    expect(screen.queryByRole("region", { name: "Counted as" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Choose food" })).not.toBeInTheDocument();

    await user.click(within(cooked).getByRole("button", { name: "It doesn’t count" }));
    await waitFor(() =>
      expect(backend.requestsTo("PUT /api/nutrition/match")[0].body).toEqual({
        key: "cooked-ground-pork-sausage",
        fdc_id: null,
      }),
    );
  });

  it("says when a choice reaches none of the lines", async () => {
    const pork = { fdc_id: 174578, description: "Pork sausage, link/patty, cooked, pan-fried", category: "Sausages", per_100g: { kcal: 325, protein_g: 19, fat_g: 27, carbs_g: 1, sodium_mg: 800 } };
    const sausage = ingredientDetail({
      key: "ground-pork-sausage",
      name: "ground pork sausage",
      food: { status: "none", food: null },
      foods: [
        { key: "cooked-ground-pork-sausage", state: "cooked", line_count: 1, status: "none", food: null },
        { key: "ground-pork-sausage", state: null, line_count: 0, status: "picked", food: pork },
      ],
      problems: ["no_food"],
    });
    mockBackend({ "GET /api/ingredients/:key": sausage, "GET /api/nutrition/foods": [] });
    renderApp("/ingredients/ground-pork-sausage");
    await screen.findByRole("heading", { name: "ground pork sausage" });

    const own = screen.getByRole("group", { name: "ground pork sausage" });
    expect(within(own).getByText(/no recipe line is counted as this/i)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Pick a food" })).queryByText(/no recipe line/i)).not.toBeInTheDocument();
  });

  it("says it does not count, and goes back to the default, for the row it is pressed on", async () => {
    const rice = ingredientDetail({
      key: "rice",
      name: "rice",
      foods: [
        { key: "rice", state: null, line_count: 1, status: "default", food: null },
        { key: "cooked-rice", state: "cooked", line_count: 1, status: "skipped", food: null },
      ],
    });
    const backend = mockBackend({
      "GET /api/ingredients/:key": rice,
      "PUT /api/nutrition/match": undefined,
      "DELETE /api/nutrition/match": undefined,
    });
    const { user } = renderApp("/ingredients/rice");
    await screen.findByRole("heading", { name: "rice" });

    // Each food is a list item holding its named group, with the buttons' apostrophe.
    const nutrition = screen.getByRole("region", { name: "Counted as" });
    const items = within(nutrition).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items.map((item) => within(item).getByRole("group").getAttribute("aria-label"))).toEqual(["rice", "cooked rice"]);
    expect(within(screen.getByRole("group", { name: "cooked rice" })).getByText("Doesn’t count")).toBeInTheDocument();

    await user.click(within(screen.getByRole("group", { name: "cooked rice" })).getByRole("button", { name: "Back to default" }));
    await user.click(within(screen.getByRole("group", { name: "rice" })).getByRole("button", { name: "It doesn’t count" }));

    await waitFor(() => expect(backend.requestsTo("PUT /api/nutrition/match")).toHaveLength(1));
    expect(backend.requestsTo("DELETE /api/nutrition/match")[0].searchParams.get("key")).toBe("cooked-rice");
    expect(backend.requestsTo("PUT /api/nutrition/match")[0].body).toEqual({ key: "rice", fdc_id: null });
  });

  it("no Priced as when pricing is off", async () => {
    mockBackend({ "GET /api/ingredients/:key": { ...cumin, product: null } });
    renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    expect(screen.queryByRole("region", { name: "Priced as" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Counted as" })).toBeInTheDocument();
  });

  it("Priced as shows the offer", async () => {
    mockBackend({
      "GET /api/ingredients/:key": {
        ...cumin,
        product: { status: "picked", product: itemPrice({ description: "Kroger 2% Milk", size: "1 gal", regular: 3.09, promo: 1.49 }) },
      },
    });
    renderApp("/ingredients/cumin");
    const priced = await screen.findByRole("region", { name: "Priced as" });

    expect(within(priced).getByText("$1.49 with offer")).toBeInTheDocument();
    expect(within(priced).getByText(/picked by you/)).toBeInTheDocument();
    // The shelf price is struck through, and said to have been the price.
    expect(within(priced).getByText("$3.09").closest("s")).not.toBeNull();
  });

  it("Priced as reads a promo of nothing as no offer", async () => {
    mockBackend({
      "GET /api/ingredients/:key": {
        ...cumin,
        product: { status: "picked", product: itemPrice({ size: "1 gal", regular: 3.09, promo: 0 }) },
      },
    });
    renderApp("/ingredients/cumin");
    const priced = await screen.findByRole("region", { name: "Priced as" });

    expect(within(priced).getByText(/\$3\.09/).closest("s")).toBeNull();
    expect(within(priced).queryByText(/with offer/)).not.toBeInTheDocument();
  });

  it("names a long ingredient in the page's heading", async () => {
    const name = "extra virgin cold pressed unfiltered organic olive oil blend";
    expect(name).toHaveLength(60);
    mockBackend({ "GET /api/ingredients/:key": { ...cumin, name } });
    renderApp("/ingredients/cumin");

    expect(await screen.findByRole("heading", { level: 1, name })).toBeInTheDocument();
  });

  it("every control is reachable, for an ingredient that is not a staple and has no note", async () => {
    mockBackend({ "GET /api/ingredients/:key": { ...cumin, note: null, staple: null, merged: [], also_called: [] } });
    renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { level: 1, name: "cumin" });

    for (const name of ["Keep it as a staple", "Add a note", "Change product", "Change food", "Same as another ingredient…"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: /Stop keeping/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Note" })).not.toBeInTheDocument();
  });

  it("every control is reachable", async () => {
    mockBackend({
      "GET /api/ingredients/:key": {
        ...cumin,
        note: "Toast it first.",
        staple: { id: 7, name: "cumin", in_stock: false },
        suggestions: [mergeSuggestion({ from_key: "cumin-seed", from_name: "cumin seed" })],
        foods: [{ key: "cumin", state: null, line_count: 2, status: "picked", food: cumin.food.food }],
      },
    });
    renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { level: 1, name: "cumin" });

    for (const name of [
      "Unmerge ground cumin",
      "In stock",
      "Stop keeping it as a staple",
      "Change product",
      "Don’t price this",
      "Back to automatic",
      "Change food",
      "It doesn’t count",
      "Back to default",
      "Re-read all 2 lines",
      "Merge",
      "Not the same",
      "Same as another ingredient…",
      "Save note",
    ]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.getAllByRole("button", { name: "Edit line" })).toHaveLength(2);
    expect(screen.getByRole("textbox", { name: "Note" })).toHaveValue("Toast it first.");
  });

  it("moves to the target's address when opened under a merged name", async () => {
    const backend = mockBackend({
      "GET /api/ingredients/:key": ({ params }: MockRequest) =>
        params.key === "ground-cumin" ? { ...cumin, redirected_from: "ground-cumin" } : cumin,
    });
    renderApp("/ingredients/ground-cumin");

    // Navigating to the target's address loads it under its own key.
    await waitFor(() =>
      expect(backend.requestsTo("GET /api/ingredients/:key").map((r) => r.path)).toContain(
        "/api/ingredients/cumin",
      ),
    );
    expect(await screen.findByRole("heading", { name: "cumin" })).toBeInTheDocument();
  });

  it("says so when there is no such ingredient, with a way back", async () => {
    mockBackend({ "GET /api/ingredients/:key": new HttpError(404, "No ingredient called that.") });
    renderApp("/ingredients/saffron");

    expect(
      await screen.findByRole("heading", { name: "No ingredient called that" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All ingredients" })).toHaveAttribute("href", "/ingredients?view=all");
  });

  it("reports any other failure as a failed load", async () => {
    mockBackend({ "GET /api/ingredients/:key": new HttpError(500, "Database is down") });
    renderApp("/ingredients/cumin");

    expect(
      await screen.findByText(/^Database is down\. Nothing has been lost/),
    ).toBeInTheDocument();
  });
});

describe("IngredientPage: unmerging", () => {
  it("confirms, says what the old name loses, and unmerges", async () => {
    const backend = mockBackend({
      "GET /api/ingredients/:key": cumin,
      "DELETE /api/ingredients/merges/:key": undefined,
    });
    const { user } = renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    await user.click(screen.getByRole("button", { name: "Unmerge ground cumin" }));
    expect(screen.getByText(/starts fresh/)).toBeInTheDocument();
    // In the dialog's padded body, not against its edges.
    expect(screen.getByText(/starts fresh/).closest('[data-slot="dialog-body"]')).not.toBeNull();
    // Set as the merge preview and the lines read again are.
    expect(screen.getByText(/starts fresh/)).toHaveClass("m-0", "text-sm");
    await user.click(screen.getByRole("button", { name: "Unmerge" }));

    await waitFor(() =>
      expect(backend.requestsTo("DELETE /api/ingredients/merges/:key")[0].path).toBe(
        "/api/ingredients/merges/ground-cumin",
      ),
    );
    expect(backend.requestsTo("GET /api/ingredients/:key").length).toBeGreaterThan(1);
  });
  const groundCumin = { key: "ground-cumin", name: "ground cumin" };
  const cuminSeed = { key: "cumin-seed", name: "cumin seed" };

  it.each([
    ["the first of two names", [groundCumin, cuminSeed], "Unmerge ground cumin", "Unmerge cumin seed"],
    ["the last of two names", [groundCumin, cuminSeed], "Unmerge cumin seed", "Unmerge ground cumin"],
    ["the only name", [groundCumin], "Unmerge ground cumin", "Same as another ingredient…"],
  ])("keeps keyboard focus on the page after unmerging %s", async (_, names, pressed, next) => {
    let merged = names;
    mockBackend({
      "GET /api/ingredients/:key": () => ({ ...cumin, merged }),
      "DELETE /api/ingredients/merges/:key": ({ params }: MockRequest) => {
        merged = merged.filter((m) => m.key !== params.key);
      },
    });
    const { user } = renderApp("/ingredients/cumin");
    await screen.findByRole("heading", { name: "cumin" });

    await user.click(screen.getByRole("button", { name: pressed }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Unmerge" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole("button", { name: pressed })).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: next })).toHaveFocus());
  });

  it("moves focus to Same as another ingredient after the banner's Unmerge", async () => {
    let merged = [groundCumin];
    mockBackend({
      "GET /api/ingredients/:key": () => ({ ...cumin, merged }),
      "DELETE /api/ingredients/merges/:key": () => {
        merged = [];
      },
    });
    const { user } = renderApp({
      pathname: "/ingredients/cumin",
      state: { merged: { fromKey: "ground-cumin", fromName: "ground cumin", toKey: "cumin", toName: "cumin" } },
    });
    const banner = (await screen.findByText(/Merged ground cumin into cumin/)).closest('[role="status"]')!;

    await user.click(within(banner as HTMLElement).getByRole("button", { name: "Unmerge" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Unmerge" }));

    await waitFor(() => expect(screen.queryByText(/Merged ground cumin into cumin/)).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Same as another ingredient…" })).toHaveFocus());
  });
});

describe("IngredientPage: suggested merges", () => {
  it.each<[string, number, string[], number | null]>([
    ["the first of two", 0, ["ground-cumin"], 0],
    ["the last of two", 1, ["cumin-seed"], 0],
    ["the only one", 0, [], null],
  ])("keeps keyboard focus in the suggestions card when %s is turned down", async (_, pressed, left, next) => {
    const all = [
      mergeSuggestion({ from_key: "cumin-seed", from_name: "cumin seed" }),
      mergeSuggestion({ from_key: "ground-cumin", from_name: "ground cumin" }),
    ];
    let offered = left.length === 0 ? all.slice(0, 1) : all;
    mockBackend({
      "GET /api/ingredients/:key": () => ({ ...cumin, merged: [], also_called: [], suggestions: offered }),
      "POST /api/ingredients/suggestions/dismiss": () => {
        offered = offered.filter((s) => left.includes(s.from_key));
      },
    });
    const { user } = renderApp("/ingredients/cumin");
    const card = await screen.findByRole("region", { name: "Might be the same as" });
    const count = within(card).getAllByRole("listitem").length;

    await user.click(within(card).getAllByRole("button", { name: "Not the same" })[pressed]);

    await waitFor(() =>
      expect(screen.queryAllByRole("button", { name: "Not the same" })).toHaveLength(count - 1),
    );
    const target =
      next === null
        ? screen.getByRole("button", { name: "Same as another ingredient…" })
        : screen.getAllByRole("button", { name: "Not the same" })[next];
    await waitFor(() => expect(target).toHaveFocus());
  });

  it("lists what it might be the same as, and opens the preview for one", async () => {
    const backend = mockBackend({
      "GET /api/ingredients/:key": {
        ...cumin,
        merged: [],
        also_called: [],
        suggestions: [
          mergeSuggestion({ from_key: "cumin-seed", from_name: "cumin seed" }),
          mergeSuggestion({ from_key: "ground-cumin", from_name: "ground cumin" }),
        ],
      },
      "GET /api/ingredients": { ingredients: [], suggestions: [] },
      "POST /api/ingredients/merges/preview": {
        from_key: "cumin-seed", from_name: "cumin seed", to_key: "cumin", to_name: "cumin",
        recipes: [], product: null, food: null, staple: null, needs: [],
      },
    });
    const { user } = renderApp("/ingredients/cumin");

    const group = await screen.findByRole("region", { name: "Might be the same as" });
    const rows = within(group).getAllByRole("listitem");
    expect(rows.map((row) => within(row).getByText("might be").parentElement!.textContent)).toEqual([
      "cumin seed might be cumin",
      "ground cumin might be cumin",
    ]);
    // No count here: the page knows only its own ingredient's recipes.
    expect(within(group).queryByText(/recipes?$/)).not.toBeInTheDocument();
    await user.click(within(rows[0]).getByRole("button", { name: "Merge" }));

    expect(await screen.findByText("Merge cumin seed into cumin")).toBeInTheDocument();
    expect(backend.requestsTo("POST /api/ingredients/merges/preview")[0].body).toEqual({
      from_key: "cumin-seed",
      to_key: "cumin",
    });
  });

  it("puts keyboard focus on Same as another ingredient after merging a suggestion into this page", async () => {
    let suggestions = [mergeSuggestion({ from_key: "cumin-seed", from_name: "cumin seed" })];
    mockBackend({
      "GET /api/ingredients/:key": () => ({ ...cumin, suggestions }),
      "GET /api/ingredients": { ingredients: [], suggestions: [] },
      "POST /api/ingredients/merges/preview": {
        from_key: "cumin-seed", from_name: "cumin seed", to_key: "cumin", to_name: "cumin",
        recipes: [], product: null, food: null, staple: null, needs: [],
      },
      "POST /api/ingredients/merges": () => {
        suggestions = [];
      },
    });
    const { user } = renderApp("/ingredients/cumin");
    const card = await screen.findByRole("region", { name: "Might be the same as" });

    await user.click(within(card).getByRole("button", { name: "Merge" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByRole("button", { name: "Merge" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole("region", { name: "Might be the same as" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Same as another ingredient…" })).toHaveFocus();
  });

  it("gives focus back to a suggestion's Merge when its preview is cancelled", async () => {
    mockBackend({
      "GET /api/ingredients/:key": { ...cumin, suggestions: [mergeSuggestion({ from_key: "cumin-seed", from_name: "cumin seed" })] },
      "GET /api/ingredients": { ingredients: [], suggestions: [] },
      "POST /api/ingredients/merges/preview": {
        from_key: "cumin-seed", from_name: "cumin seed", to_key: "cumin", to_name: "cumin",
        recipes: [], product: null, food: null, staple: null, needs: [],
      },
    });
    const { user } = renderApp("/ingredients/cumin");
    const card = await screen.findByRole("region", { name: "Might be the same as" });
    const merge = within(card).getByRole("button", { name: "Merge" });

    await user.click(merge);
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(merge).toHaveFocus());
  });

  it("opens the preview straight away when a link asks for a merge", async () => {
    mockBackend({
      "GET /api/ingredients/:key": { ...ingredientDetail({ key: "ground-cumin", name: "ground cumin" }) },
      "GET /api/ingredients": { ingredients: [], suggestions: [] },
      "POST /api/ingredients/merges/preview": {
        from_key: "ground-cumin", from_name: "ground cumin", to_key: "cumin", to_name: "cumin",
        recipes: [], product: null, food: null, staple: null, needs: [],
      },
    });
    const { user } = renderApp("/ingredients/ground-cumin?merge=cumin");

    expect(await screen.findByText("Merge ground cumin into cumin")).toBeInTheDocument();

    // Nothing on the page opened it, so Cancel hands focus to the way to merge by hand.
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Same as another ingredient…" })).toHaveFocus());
  });
});

describe("IngredientPage: fixing lines", () => {
  const beans = ingredientDetail({
    key: "can-black-bean",
    name: "can black beans, drained and rinsed",
    lines: [
      ingredientLine({
        ingredient_id: 31,
        recipe_id: 4,
        recipe_title: "Chili",
        name: "can black beans, drained and rinsed",
        quantity: 15,
        unit: "oz",
        issue: null,
      }),
    ],
  });

  const moved = { id: 31, recipe_id: 4, name: "black beans, drained and rinsed", quantity: 15, unit: "oz", issue: null, key: "black-bean" };
  const tacos = ingredientLine({ ingredient_id: 32, recipe_id: 6, recipe_title: "Tacos", name: "can black beans", quantity: 1, unit: null });

  it("edits a line in place, and says where it moved to", async () => {
    const backend = mockBackend({
      "GET /api/ingredients/:key": { ...beans, lines: [...beans.lines, tacos] },
      "PATCH /api/recipe-ingredients": [
        { id: 31, recipe_id: 4, name: "black beans, drained and rinsed", quantity: 15, unit: "oz", issue: null, key: "black-bean" },
      ],
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getAllByRole("button", { name: "Edit line" })[0]);
    const name = screen.getByLabelText("Name");
    await user.clear(name);
    await user.type(name, "black beans, drained and rinsed");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(backend.requestsTo("PATCH /api/recipe-ingredients")).toHaveLength(1));
    expect(backend.requestsTo("PATCH /api/recipe-ingredients")[0].body).toEqual({
      lines: [{ id: 31, name: "black beans, drained and rinsed", quantity: 15, unit: "oz" }],
    });
    const link = await screen.findByRole("link", { name: "black beans, drained and rinsed" });
    expect(link).toHaveAttribute("href", "/ingredients/black-bean");
    // Said, not just shown: it arrives after Save was pressed.
    expect(
      screen.getAllByRole("status").map((el) => el.textContent),
    ).toContain("Now shops as black beans, drained and rinsed.");
  });

  it("leaves what was happening on one ingredient behind when following a link to another", async () => {
    const blackBeans = ingredientDetail({
      key: "black-bean",
      name: "black beans",
      lines: [ingredientLine({ ingredient_id: 31, recipe_id: 4, recipe_title: "Chili", name: "black beans, drained and rinsed", quantity: 15, unit: "oz" })],
    });
    mockBackend({
      "GET /api/ingredients/:key": ({ params }: MockRequest) =>
        params.key === "black-bean" ? blackBeans : { ...beans, lines: [...beans.lines, tacos] },
      "PATCH /api/recipe-ingredients": [moved],
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });
    await user.click(screen.getAllByRole("button", { name: "Edit line" })[0]);
    await user.click(screen.getByRole("button", { name: "Save" }));

    await user.click(await screen.findByRole("link", { name: "black beans, drained and rinsed" }));

    expect(await screen.findByRole("heading", { name: "black beans" })).toBeInTheDocument();
    expect(screen.queryByText(/Now shops as/)).not.toBeInTheDocument();
  });

  it("goes to the new ingredient when the fixed line was the last one", async () => {
    const backend = mockBackend({
      "GET /api/ingredients/:key": beans,
      "PATCH /api/recipe-ingredients": [moved],
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getByRole("button", { name: "Edit line" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(backend.requestsTo("GET /api/ingredients/:key").some((r) => r.params.key === "black-bean")).toBe(true),
    );
  });

  it("refuses a quantity it cannot read, and sends nothing", async () => {
    const backend = mockBackend({ "GET /api/ingredients/:key": beans });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getByRole("button", { name: "Edit line" }));
    const qty = screen.getByLabelText("Quantity");
    await user.clear(qty);
    await user.type(qty, "abc");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(
      await screen.findByText("Quantities are numbers or fractions like 1 1/2."),
    ).toBeInTheDocument();
    expect(backend.requestsTo("PATCH /api/recipe-ingredients")).toHaveLength(0);
  });

  it("keeps the exact quantity when it was not touched", async () => {
    const third = { ...beans, lines: [{ ...beans.lines[0], quantity: 0.33 }] };
    const backend = mockBackend({
      "GET /api/ingredients/:key": third,
      "PATCH /api/recipe-ingredients": [{ ...moved, key: "can-black-bean", quantity: 0.33 }],
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getByRole("button", { name: "Edit line" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(backend.requestsTo("PATCH /api/recipe-ingredients")[0].body).toMatchObject({ lines: [{ quantity: 0.33 }] }),
    );
  });

  it("reads a line again without saving it", async () => {
    const backend = mockBackend({
      "GET /api/ingredients/:key": beans,
      "POST /api/recipe-ingredients/reread": [
        {
          id: 31,
          before: { id: 31, name: "can black beans, drained and rinsed", quantity: 15, unit: "oz" },
          after: { id: 31, name: "black beans, drained and rinsed", quantity: 15, unit: "oz" },
          from_source: false,
        },
      ],
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getByRole("button", { name: "Edit line" }));
    await user.click(screen.getByRole("button", { name: "Read it again" }));

    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveValue("black beans, drained and rinsed"));
    expect(backend.requestsTo("PATCH /api/recipe-ingredients")).toHaveLength(0);
  });

  it("shows what the website wrote, when it was kept", async () => {
    mockBackend({
      "GET /api/ingredients/:key": {
        ...beans,
        lines: [{ ...beans.lines[0], source_line: "1 (15 oz) can black beans, drained and rinsed" }],
      },
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getByRole("button", { name: "Edit line" }));

    expect(screen.getByText(/The website wrote: 1 \(15 oz\) can black beans/)).toBeInTheDocument();
  });

  it("reads all the lines again, and saves the ones that changed together", async () => {
    const two = {
      ...beans,
      lines: [beans.lines[0], ingredientLine({ ingredient_id: 32, recipe_id: 6, recipe_title: "Tacos", name: "black beans", quantity: 1, unit: "can" })],
    };
    const backend = mockBackend({
      "GET /api/ingredients/:key": two,
      "POST /api/recipe-ingredients/reread": [
        { id: 31, before: { id: 31, name: "can black beans, drained and rinsed", quantity: 15, unit: "oz" }, after: { id: 31, name: "black beans, drained and rinsed", quantity: 15, unit: "oz" }, from_source: false },
        { id: 32, before: { id: 32, name: "black beans", quantity: 1, unit: "can" }, after: { id: 32, name: "black beans", quantity: 1, unit: "can" }, from_source: false },
      ],
      "PATCH /api/recipe-ingredients": [],
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getByRole("button", { name: "Re-read all 2 lines" }));
    expect(await screen.findByText("unchanged")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(backend.requestsTo("PATCH /api/recipe-ingredients")[0].body).toEqual({
        lines: [{ id: 31, name: "black beans, drained and rinsed", quantity: 15, unit: "oz" }],
      }),
    );
  });
  it("puts keyboard focus in the fixer when it opens, and back on Edit line when it closes", async () => {
    mockBackend({ "GET /api/ingredients/:key": beans });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getByRole("button", { name: "Edit line" }));
    expect(screen.getByRole("textbox", { name: "Quantity" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Edit line" })).toHaveFocus();
  });

  it("closes the fixer on Escape, with focus back on that line's Edit line", async () => {
    const backend = mockBackend({ "GET /api/ingredients/:key": { ...beans, lines: [...beans.lines, tacos] } });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getAllByRole("button", { name: "Edit line" })[1]);
    await user.type(screen.getByRole("textbox", { name: "Name" }), " and rinsed");
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("form", { name: "Fix can black beans" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Edit line" })[1]).toHaveFocus();
    expect(backend.requestsTo("PATCH /api/recipe-ingredients")).toHaveLength(0);
  });

  it("keeps keyboard focus on Save while the line saves", async () => {
    let release = () => {};
    const backend = mockBackend({
      "GET /api/ingredients/:key": beans,
      "PATCH /api/recipe-ingredients": () =>
        new Promise((resolve) => {
          release = () => resolve([{ ...moved, key: "can-black-bean" }]);
        }),
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getByRole("button", { name: "Edit line" }));
    const save = screen.getByRole("button", { name: "Save" });
    await user.click(save);

    await waitFor(() => expect(save).toHaveAttribute("aria-disabled", "true"));
    expect(save).not.toBeDisabled();
    expect(save).toHaveFocus();
    await user.click(save);
    expect(backend.requestsTo("PATCH /api/recipe-ingredients")).toHaveLength(1);
    release();
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit line" })).toHaveFocus());
  });

  it("does not read the line again while it saves", async () => {
    let release = () => {};
    const backend = mockBackend({
      "GET /api/ingredients/:key": beans,
      "PATCH /api/recipe-ingredients": () =>
        new Promise((resolve) => {
          release = () => resolve([{ ...moved, key: "can-black-bean" }]);
        }),
      "POST /api/recipe-ingredients/reread": [],
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getByRole("button", { name: "Edit line" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true"));
    await user.click(screen.getByRole("button", { name: "Read it again" }));

    expect(backend.requestsTo("POST /api/recipe-ingredients/reread")).toHaveLength(0);
    release();
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit line" })).toHaveFocus());
  });

  it("keeps keyboard focus on the line's Edit line after a save that leaves it here", async () => {
    mockBackend({
      "GET /api/ingredients/:key": { ...beans, lines: [...beans.lines, tacos] },
      "PATCH /api/recipe-ingredients": [{ ...moved, id: 32, key: "can-black-bean" }],
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getAllByRole("button", { name: "Edit line" })[1]);
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.getAllByRole("button", { name: "Edit line" })[1]).toHaveFocus());
  });

  it("puts keyboard focus on where a moved line went", async () => {
    mockBackend({
      "GET /api/ingredients/:key": { ...beans, lines: [...beans.lines, tacos] },
      "PATCH /api/recipe-ingredients": [moved],
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getAllByRole("button", { name: "Edit line" })[0]);
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(screen.getByRole("link", { name: "black beans, drained and rinsed" })).toHaveFocus(),
    );
  });

  it("reports the fixer's own failure first in the fixer, and clears the cards' stale failures on Save", async () => {
    mockBackend({
      "GET /api/ingredients/:key": { ...beans, lines: [...beans.lines, tacos] },
      "POST /api/recipe-ingredients/reread": new HttpError(502, "The server is having a moment."),
      "PATCH /api/recipe-ingredients": new HttpError(409, "That line was deleted."),
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });
    const usedIn = screen.getByRole("region", { name: "Used in" });

    await user.click(screen.getByRole("button", { name: "Re-read all 2 lines" }));
    expect(await within(usedIn).findByRole("alert")).toHaveTextContent("The server is having a moment.");

    await user.click(screen.getAllByRole("button", { name: "Edit line" })[0]);
    await user.click(screen.getByRole("button", { name: "Save" }));

    const form = screen.getByRole("form", { name: "Fix can black beans, drained and rinsed" });
    const alert = await within(form).findByRole("alert");
    expect(alert).toHaveTextContent("That line was deleted.");
    expect(form.firstElementChild).toBe(alert);
    expect(screen.getAllByRole("alert")).toEqual([alert]);
  });

  it("every line has Edit line", async () => {
    mockBackend({
      "GET /api/ingredients/:key": {
        ...beans,
        lines: [
          { ...beans.lines[0], issue: "amount_in_name" },
          { ...tacos, name: "Supercalifragilisticexpialidociousbeans" },
        ],
      },
    });
    renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    const edits = screen.getAllByRole("button", { name: "Edit line" });
    expect(edits).toHaveLength(2);
    const [flagged, clean] = screen.getAllByRole("listitem");
    // The flagged line shows its issue, and the line and its issue describe its Edit line.
    expect(within(flagged).getByText("amount is in the name")).toBeInTheDocument();
    expect(within(clean).queryByText(/is in the name/)).not.toBeInTheDocument();
    expect(edits[0]).toHaveAccessibleDescription("15 oz can black beans, drained and rinsed amount is in the name");
    expect(edits[1]).toHaveAccessibleDescription("1 Supercalifragilisticexpialidociousbeans");
    // Each recipe is a link, and the line under it as the recipe writes it.
    expect(within(flagged).getByRole("link", { name: "Chili" })).toHaveAttribute("href", "/recipes/4?ingredient=31");
    expect(within(flagged).getByText("15 oz can black beans, drained and rinsed")).toBeInTheDocument();
  });

  it.each([
    ["It doesn’t count", "Back to default", "PUT /api/nutrition/match", "default", "skipped"],
    ["Back to default", "It doesn’t count", "DELETE /api/nutrition/match", "skipped", "default"],
  ] as const)("keeps keyboard focus in the food's row after %s", async (pressed, next, route, before, after) => {
    const rice = (status: "default" | "skipped") =>
      ingredientDetail({
        key: "rice",
        name: "rice",
        foods: [
          { key: "rice", state: null, line_count: 1, status: "default", food: null },
          { key: "cooked-rice", state: "cooked", line_count: 1, status, food: null },
        ],
      });
    let written = false;
    mockBackend({
      "GET /api/ingredients/:key": () => rice(written ? after : before),
      [route]: () => {
        written = true;
        return undefined;
      },
    });
    const { user } = renderApp("/ingredients/rice");
    await screen.findByRole("heading", { name: "rice" });

    const cooked = screen.getByRole("group", { name: "cooked rice" });
    await user.click(within(cooked).getByRole("button", { name: pressed }));

    await waitFor(() =>
      expect(within(screen.getByRole("group", { name: "cooked rice" })).getByRole("button", { name: next })).toHaveFocus(),
    );
  });

  const rereadTwo = {
    ...beans,
    lines: [beans.lines[0], ingredientLine({ ingredient_id: 32, recipe_id: 6, recipe_title: "Tacos", name: "black beans", quantity: 1, unit: "can" })],
  };
  const rereads = [
    { id: 31, before: { id: 31, name: "can black beans, drained and rinsed", quantity: 15, unit: "oz" }, after: { id: 31, name: "black beans, drained and rinsed", quantity: 15, unit: "oz" }, from_source: false },
    { id: 32, before: { id: 32, name: "black beans", quantity: 1, unit: "can" }, after: { id: 32, name: "black beans", quantity: 1, unit: "can" }, from_source: false },
  ];

  it("says a line read again is unchanged, apart from the lines that changed", async () => {
    mockBackend({ "GET /api/ingredients/:key": rereadTwo, "POST /api/recipe-ingredients/reread": rereads });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getByRole("button", { name: "Re-read all 2 lines" }));

    const dialog = await screen.findByRole("dialog", { name: "Read the lines again" });
    const [changed, unchanged] = within(dialog).getAllByRole("listitem");
    // The arrow is hidden, so the new reading says "now" to a screen reader.
    expect(changed).toHaveTextContent(/^15 oz can black beans, drained and rinsednow 15 oz black beans, drained and rinsed$/);
    expect(within(changed).getByText("now")).toHaveClass("sr-only");
    expect(within(changed).queryByText("unchanged")).not.toBeInTheDocument();
    expect(unchanged).toHaveTextContent(/^1 can black beansunchanged$/);
    // Set as a note, smaller than the line it is about.
    expect(within(unchanged).getByText("unchanged")).toHaveClass("text-xs", "text-muted-foreground");
  });

  it("keeps keyboard focus on Re-read all lines after saving what it read", async () => {
    mockBackend({
      "GET /api/ingredients/:key": rereadTwo,
      "POST /api/recipe-ingredients/reread": rereads,
      "PATCH /api/recipe-ingredients": [{ ...moved, key: "can-black-bean" }],
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getByRole("button", { name: "Re-read all 2 lines" }));
    const dialog = await screen.findByRole("dialog", { name: "Read the lines again" });
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Re-read all 2 lines" })).toHaveFocus());
  });

  it("puts keyboard focus on where the lines went when reading them again leaves one here", async () => {
    let saved = false;
    mockBackend({
      "GET /api/ingredients/:key": () => (saved ? { ...rereadTwo, lines: [rereadTwo.lines[1]] } : rereadTwo),
      "POST /api/recipe-ingredients/reread": rereads,
      "PATCH /api/recipe-ingredients": () => {
        saved = true;
        return [moved];
      },
    });
    const { user } = renderApp("/ingredients/can-black-bean");
    await screen.findByRole("heading", { name: /can black beans/ });

    await user.click(screen.getByRole("button", { name: "Re-read all 2 lines" }));
    const dialog = await screen.findByRole("dialog", { name: "Read the lines again" });
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(screen.getByRole("link", { name: "black beans, drained and rinsed" })).toHaveFocus(),
    );
    expect(screen.queryByRole("button", { name: /Re-read all/ })).not.toBeInTheDocument();
  });
});

describe("IngredientPage: an ingredient to fix", () => {
  const soy = ingredientDetail({
    key: "low-sodium-soy-sauce",
    name: "low sodium soy sauce",
    product: { status: "no_match", product: null },
    food: { status: "default", food: null },
    problems: ["no_match"],
  });
  const brewed = itemPrice({ product_id: "222", description: "Kroger Brewed Soy Sauce" });
  const soyFood = {
    fdc_id: 174277,
    description: "Soy sauce made from soy and wheat (shoyu), low sodium",
    category: "Soups, Sauces, and Gravies",
    per_100g: { kcal: 53, protein_g: 8, fat_g: 0, carbs_g: 5, sodium_mg: 3333 },
  };
  const noFood = {
    ...soy,
    product: null,
    problems: ["no_food" as const],
    food: { status: "none" as const, food: null },
    foods: [{ key: soy.key, state: null, line_count: 1, status: "none" as const, food: null }],
  };
  const preview = {
    from_key: "low-sodium-soy-sauce", from_name: "low sodium soy sauce", to_key: "soy-sauce", to_name: "soy sauce",
    recipes: [], product: null, food: null, staple: null, needs: [],
  };

  it("a no-product ingredient opens on the product search, and the fix takes it away", async () => {
    let picked = false;
    const backend = mockBackend({
      "GET /api/ingredients/:key": () =>
        picked ? { ...soy, problems: [], product: { status: "picked", product: brewed } } : soy,
      "GET /api/pricing/status": { enabled: true, store: riverside },
      "GET /api/pricing/alternatives": [brewed],
      "PUT /api/pricing/match": () => {
        picked = true;
      },
    });
    const { user } = renderApp("/ingredients/low-sodium-soy-sauce");

    const card = await screen.findByRole("region", { name: "Find a product" });
    expect(screen.getAllByRole("region")[0]).toBe(card);
    expect(within(card).getByRole("heading", { level: 2, name: "Find a product" })).toBeInTheDocument();
    expect(
      await within(card).findByText(
        "Kroger - Kroger Riverside has nothing called low sodium soy sauce. Search in your own words:",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("No Kroger product")).toBeInTheDocument();
    // The fix card stands in for Priced as while it shows.
    expect(screen.queryByRole("region", { name: "Priced as" })).not.toBeInTheDocument();

    await user.click(await within(card).findByRole("button", { name: "Use Kroger Brewed Soy Sauce" }));

    await waitFor(() => expect(backend.requestsTo("PUT /api/pricing/match")).toHaveLength(1));
    expect(backend.requestsTo("PUT /api/pricing/match")[0].body).toEqual({
      canonical_key: "low-sodium-soy-sauce",
      product_id: "222",
    });
    await waitFor(() => expect(screen.queryByRole("region", { name: "Find a product" })).not.toBeInTheDocument());
    expect(screen.getByRole("region", { name: "Priced as" })).toBeInTheDocument();
    expect(screen.queryByText("No Kroger product")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "low sodium soy sauce" })).toHaveFocus());
  });

  it("names the store from the start, never Your store first", async () => {
    mockBackend({
      "GET /api/ingredients/:key": soy,
      "GET /api/pricing/status": { enabled: true, store: riverside },
      "GET /api/pricing/alternatives": [],
    });
    // Every render the sentence is drawn in, caught as it is committed.
    const said: string[] = [];
    const observer = new MutationObserver(() => {
      const text = document.body.textContent ?? "";
      if (text.includes("has nothing called")) said.push(text);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    renderApp("/ingredients/low-sodium-soy-sauce");

    const card = await screen.findByRole("region", { name: "Find a product" });
    await within(card).findByText(/^Kroger - Kroger Riverside has nothing called/);
    observer.disconnect();
    expect(said.length).toBeGreaterThan(0);
    expect(said.some((text) => text.includes("Your store"))).toBe(false);
  });

  it("says Your store when the store cannot be had, without a failure", async () => {
    mockBackend({
      "GET /api/ingredients/:key": soy,
      "GET /api/pricing/status": new HttpError(500, "Kroger is down"),
      "GET /api/pricing/alternatives": [],
    });
    renderApp("/ingredients/low-sodium-soy-sauce");

    const card = await screen.findByRole("region", { name: "Find a product" });
    expect(
      await within(card).findByText("Your store has nothing called low sodium soy sauce. Search in your own words:"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Kroger is down")).not.toBeInTheDocument();
  });

  it("offers the suggested twin, or any other ingredient, and not pricing it", async () => {
    let unpriced = false;
    const backend = mockBackend({
      "GET /api/ingredients/:key": () =>
        unpriced
          ? { ...soy, problems: [], product: { status: "not_priced", product: null } }
          : {
              ...soy,
              suggestions: [
                mergeSuggestion({
                  from_key: "low-sodium-soy-sauce",
                  from_name: "low sodium soy sauce",
                  to_key: "soy-sauce",
                  to_name: "soy sauce",
                }),
              ],
            },
      "GET /api/pricing/status": { enabled: true, store: riverside },
      "GET /api/pricing/alternatives": [],
      "GET /api/ingredients": { ingredients: [], suggestions: [] },
      "POST /api/ingredients/merges/preview": preview,
      "PUT /api/pricing/match": () => {
        unpriced = true;
      },
    });
    const { user } = renderApp("/ingredients/low-sodium-soy-sauce");
    const card = await screen.findByRole("region", { name: "Find a product" });

    await user.click(within(card).getByRole("button", { name: "Same as soy sauce" }));
    expect(await screen.findByText("Merge low sodium soy sauce into soy sauce")).toBeInTheDocument();
    expect(backend.requestsTo("POST /api/ingredients/merges/preview")[0].body).toEqual({
      from_key: "low-sodium-soy-sauce",
      to_key: "soy-sauce",
    });
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(within(card).getByRole("button", { name: "Don’t price this" }));
    await waitFor(() =>
      expect(backend.requestsTo("PUT /api/pricing/match")[0].body).toEqual({
        canonical_key: "low-sodium-soy-sauce",
        product_id: null,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("region", { name: "Find a product" })).not.toBeInTheDocument());
  });

  it("offers the twin when this ingredient is the one a suggestion merges into", async () => {
    mockBackend({
      "GET /api/ingredients/:key": {
        ...soy,
        suggestions: [
          mergeSuggestion({
            from_key: "lite-soy-sauce",
            from_name: "lite soy sauce",
            to_key: "low-sodium-soy-sauce",
            to_name: "low sodium soy sauce",
          }),
        ],
      },
      "GET /api/pricing/status": { enabled: true, store: riverside },
      "GET /api/pricing/alternatives": [],
    });
    renderApp("/ingredients/low-sodium-soy-sauce");
    const card = await screen.findByRole("region", { name: "Find a product" });

    expect(within(card).getByRole("button", { name: "Same as lite soy sauce" })).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: /low sodium soy sauce/ })).not.toBeInTheDocument();
  });

  it.each([
    ["Find a product", "Don’t price this", "PUT /api/pricing/match"],
    ["Pick a food", "It doesn’t count", "PUT /api/nutrition/match"],
  ])("puts keyboard focus on the heading after %s's %s", async (region, pressed, route) => {
    let fixed = false;
    mockBackend({
      "GET /api/ingredients/:key": () =>
        fixed
          ? { ...noFood, problems: [], product: null, foods: [{ ...noFood.foods[0], status: "skipped" }] }
          : region === "Find a product"
            ? soy
            : noFood,
      "GET /api/pricing/status": { enabled: true, store: riverside },
      "GET /api/pricing/alternatives": [],
      "GET /api/nutrition/foods": [],
      [route]: () => {
        fixed = true;
      },
    });
    const { user } = renderApp("/ingredients/low-sodium-soy-sauce");
    const card = await screen.findByRole("region", { name: region });

    await user.click(within(card).getByRole("button", { name: pressed }));

    await waitFor(() => expect(screen.queryByRole("region", { name: region })).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "low sodium soy sauce" })).toHaveFocus());
  });

  it("moves focus to the product search once the food is fixed", async () => {
    let skipped = false;
    mockBackend({
      "GET /api/ingredients/:key": () => ({
        ...noFood,
        product: { status: "no_match", product: null },
        problems: skipped ? ["no_match"] : ["no_match", "no_food"],
        foods: [{ ...noFood.foods[0], status: skipped ? "skipped" : "none" }],
      }),
      "GET /api/pricing/status": { enabled: true, store: riverside },
      "GET /api/pricing/alternatives": [],
      "GET /api/nutrition/foods": [],
      "PUT /api/nutrition/match": () => {
        skipped = true;
      },
    });
    const { user } = renderApp("/ingredients/low-sodium-soy-sauce");
    const food = await screen.findByRole("region", { name: "Pick a food" });

    await user.click(within(food).getByRole("button", { name: "It doesn’t count" }));

    await waitFor(() => expect(screen.queryByRole("region", { name: "Pick a food" })).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Search products" })).toHaveFocus());
  });

  it("offers any other ingredient when none is suggested", async () => {
    mockBackend({
      "GET /api/ingredients/:key": soy,
      "GET /api/pricing/status": { enabled: true, store: riverside },
      "GET /api/pricing/alternatives": [],
      "GET /api/ingredients": { ingredients: [], suggestions: [] },
    });
    const { user } = renderApp("/ingredients/low-sodium-soy-sauce");
    const card = await screen.findByRole("region", { name: "Find a product" });

    // Once on the page: the card's, not the foot's as well.
    expect(screen.getAllByRole("button", { name: "Same as another ingredient…" })).toHaveLength(1);
    await user.click(within(card).getByRole("button", { name: "Same as another ingredient…" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("offers the twin on Pick a food too, beside It doesn't count", async () => {
    const backend = mockBackend({
      "GET /api/ingredients/:key": {
        ...noFood,
        suggestions: [
          mergeSuggestion({
            from_key: "low-sodium-soy-sauce",
            from_name: "low sodium soy sauce",
            to_key: "soy-sauce",
            to_name: "soy sauce",
          }),
        ],
      },
      "GET /api/nutrition/foods": [],
      "GET /api/ingredients": { ingredients: [], suggestions: [] },
      "POST /api/ingredients/merges/preview": preview,
    });
    const { user } = renderApp("/ingredients/low-sodium-soy-sauce");
    const card = await screen.findByRole("region", { name: "Pick a food" });

    // The twin is a merge of its own, so the foot keeps the way to any other.
    expect(screen.getAllByRole("button", { name: "Same as another ingredient…" })).toHaveLength(1);
    expect(within(card).queryByRole("button", { name: "Same as another ingredient…" })).not.toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Same as soy sauce" }));
    expect(await screen.findByText("Merge low sodium soy sauce into soy sauce")).toBeInTheDocument();
    expect(backend.requestsTo("POST /api/ingredients/merges/preview")[0].body).toEqual({
      from_key: "low-sodium-soy-sauce",
      to_key: "soy-sauce",
    });
  });

  it("offers any other ingredient on Pick a food, once on the page, when none is suggested", async () => {
    mockBackend({
      "GET /api/ingredients/:key": noFood,
      "GET /api/nutrition/foods": [],
      "GET /api/ingredients": { ingredients: [], suggestions: [] },
    });
    const { user } = renderApp("/ingredients/low-sodium-soy-sauce");
    const card = await screen.findByRole("region", { name: "Pick a food" });

    expect(screen.getAllByRole("button", { name: "Same as another ingredient…" })).toHaveLength(1);
    await user.click(within(card).getByRole("button", { name: "Same as another ingredient…" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it.each([
    ["no twin", [], "Same as another ingredient…"],
    [
      "a twin",
      [mergeSuggestion({ from_key: "low-sodium-soy-sauce", from_name: "low sodium soy sauce", to_key: "soy-sauce", to_name: "soy sauce" })],
      "Same as soy sauce",
    ],
  ])("offers the merge only in Find a product's Or: row when both fix cards show, with %s", async (_, suggestions, merge) => {
    mockBackend({
      "GET /api/ingredients/:key": {
        ...noFood,
        suggestions,
        product: { status: "no_match", product: null },
        problems: ["no_match", "no_food"],
      },
      "GET /api/pricing/status": { enabled: true, store: riverside },
      "GET /api/pricing/alternatives": [],
      "GET /api/nutrition/foods": [],
    });
    renderApp("/ingredients/low-sodium-soy-sauce");
    const product = await screen.findByRole("region", { name: "Find a product" });
    const food = screen.getByRole("region", { name: "Pick a food" });

    expect(within(product).getByRole("button", { name: merge })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: merge })).toHaveLength(1);
    expect(within(food).queryByRole("button", { name: /^Same as/ })).not.toBeInTheDocument();
    expect(within(food).getByRole("button", { name: "It doesn’t count" })).toBeInTheDocument();
  });

  it("moves focus to the fix card's Same as another ingredient once the last name is unmerged", async () => {
    let merged = [{ key: "lite-soy-sauce", name: "lite soy sauce" }];
    mockBackend({
      "GET /api/ingredients/:key": () => ({ ...soy, merged }),
      "GET /api/pricing/status": { enabled: true, store: riverside },
      "GET /api/pricing/alternatives": [],
      "DELETE /api/ingredients/merges/:key": () => {
        merged = [];
      },
    });
    const { user } = renderApp("/ingredients/low-sodium-soy-sauce");
    const card = await screen.findByRole("region", { name: "Find a product" });

    await user.click(screen.getByRole("button", { name: "Unmerge lite soy sauce" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Unmerge" }));

    await waitFor(() =>
      expect(within(card).getByRole("button", { name: "Same as another ingredient…" })).toHaveFocus(),
    );
  });

  it("a no-food ingredient opens on the food search", async () => {
    let chosen = false;
    const backend = mockBackend({
      "GET /api/ingredients/:key": () =>
        chosen
          ? { ...noFood, problems: [], foods: [{ ...noFood.foods[0], status: "picked", food: soyFood }] }
          : noFood,
      "GET /api/nutrition/foods": [soyFood],
      "PUT /api/nutrition/match": () => {
        chosen = true;
      },
    });
    const { user } = renderApp("/ingredients/low-sodium-soy-sauce");

    const card = await screen.findByRole("region", { name: "Pick a food" });
    expect(screen.getAllByRole("region")[0]).toBe(card);
    expect(
      within(card).getByText(
        "No USDA food is chosen for low sodium soy sauce, so its recipes have no calories. Search in your own words:",
      ),
    ).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "It doesn’t count" })).toBeInTheDocument();
    expect(screen.getByText("No nutrition food")).toBeInTheDocument();
    // Its only food is the one to fix, so Counted as has nothing else to show.
    expect(screen.queryByRole("region", { name: "Counted as" })).not.toBeInTheDocument();

    await user.click(await within(card).findByRole("button", { name: `Use ${soyFood.description}` }));

    await waitFor(() =>
      expect(backend.requestsTo("PUT /api/nutrition/match")[0]?.body).toEqual({
        key: "low-sodium-soy-sauce",
        fdc_id: 174277,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("region", { name: "Pick a food" })).not.toBeInTheDocument());
    expect(screen.getByRole("region", { name: "Counted as" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "low sodium soy sauce" })).toHaveFocus());
  });

  it("keeps the other foods in Counted as while one is to fix", async () => {
    mockBackend({
      "GET /api/ingredients/:key": {
        ...noFood,
        key: "rice",
        name: "rice",
        foods: [
          { key: "rice", state: null, line_count: 1, status: "default", food: soyFood },
          { key: "cooked-rice", state: "cooked", line_count: 1, status: "none", food: null },
        ],
      },
      "GET /api/nutrition/foods": [],
    });
    renderApp("/ingredients/rice");

    const card = await screen.findByRole("region", { name: "Pick a food" });
    expect(within(card).getByText(/No USDA food is chosen for cooked rice,/)).toBeInTheDocument();
    const counted = screen.getByRole("region", { name: "Counted as" });
    expect(within(counted).getByRole("group", { name: "rice" })).toBeInTheDocument();
    expect(within(counted).queryByRole("group", { name: "cooked rice" })).not.toBeInTheDocument();
  });

  it("moves focus to the next fix's search once one fix lands", async () => {
    let picked = false;
    mockBackend({
      "GET /api/ingredients/:key": () => ({
        ...noFood,
        product: picked ? { status: "picked", product: brewed } : { status: "no_match", product: null },
        problems: picked ? ["no_food"] : ["no_match", "no_food"],
      }),
      "GET /api/pricing/status": { enabled: true, store: riverside },
      "GET /api/pricing/alternatives": [brewed],
      "GET /api/nutrition/foods": [],
      "PUT /api/pricing/match": () => {
        picked = true;
      },
    });
    const { user } = renderApp("/ingredients/low-sodium-soy-sauce");

    const regions = await screen.findAllByRole("region");
    expect(regions.slice(0, 2).map((r) => r.getAttribute("aria-label"))).toEqual(["Find a product", "Pick a food"]);
    const product = screen.getByRole("region", { name: "Find a product" });
    await user.click(await within(product).findByRole("button", { name: "Use Kroger Brewed Soy Sauce" }));

    await waitFor(() => expect(screen.queryByRole("region", { name: "Find a product" })).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Search foods" })).toHaveFocus());
  });

  it("puts a line to fix first in Used in, with no card of its own", async () => {
    mockBackend({
      "GET /api/ingredients/:key": {
        ...soy,
        product: null,
        problems: ["fix_line"],
        lines: [
          ingredientLine({ ingredient_id: 1, recipe_id: 4, recipe_title: "Stir fry", issue: null }),
          ingredientLine({ ingredient_id: 2, recipe_id: 5, recipe_title: "Fried rice", issue: "no_amount" }),
        ],
      },
    });
    renderApp("/ingredients/low-sodium-soy-sauce");

    const used = await screen.findByRole("region", { name: "Used in" });
    expect(screen.getAllByRole("region")[0]).toBe(used);
    expect(screen.getByText("Line to fix")).toBeInTheDocument();
    expect(within(used).getAllByRole("link").map((l) => l.textContent)).toEqual(["Fried rice", "Stir fry"]);
  });

  it("keeps Edit line and Re-read all in the compact Used in beside a fix card", async () => {
    mockBackend({
      "GET /api/ingredients/:key": {
        ...soy,
        lines: [
          ingredientLine({ ingredient_id: 1, recipe_id: 4, recipe_title: "Stir fry", name: "low sodium soy sauce" }),
          ingredientLine({ ingredient_id: 2, recipe_id: 5, recipe_title: "Fried rice", name: "low sodium soy sauce" }),
        ],
      },
      "GET /api/pricing/status": { enabled: true, store: riverside },
      "GET /api/pricing/alternatives": [],
      "POST /api/recipe-ingredients/reread": [],
    });
    const { user } = renderApp("/ingredients/low-sodium-soy-sauce");
    await screen.findByRole("region", { name: "Find a product" });
    const used = screen.getByRole("region", { name: "Used in" });

    await user.click(within(used).getAllByRole("button", { name: "Edit line" })[1]);
    expect(within(used).getByRole("textbox", { name: "Quantity" })).toHaveFocus();
    await user.click(within(used).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(within(used).getAllByRole("button", { name: "Edit line" })[1]).toHaveFocus());

    await user.click(within(used).getByRole("button", { name: "Re-read all 2 lines" }));
    expect(await screen.findByRole("dialog", { name: "Read the lines again" })).toBeInTheDocument();
  });

  it("the back link says where you came from", async () => {
    let skipped = false;
    mockBackend({
      "GET /api/ingredients/:key": () =>
        skipped ? { ...noFood, problems: [], foods: [{ ...noFood.foods[0], status: "skipped" }] } : noFood,
      "GET /api/nutrition/foods": [],
      "PUT /api/nutrition/match": () => {
        skipped = true;
      },
    });
    const { user, unmount } = renderApp({ pathname: "/ingredients/low-sodium-soy-sauce", state: { from: "look" } });

    const card = await screen.findByRole("region", { name: "Pick a food" });
    const back = within(screen.getByRole("main")).getByRole("link", { name: "Needs a look" });
    expect(back).toHaveAttribute("href", "/ingredients?view=look");
    // Still the way back once the last fix lands: it is the list they came from.
    await user.click(within(card).getByRole("button", { name: "It doesn’t count" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Pick a food" })).not.toBeInTheDocument());
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Needs a look" })).toHaveAttribute(
      "href",
      "/ingredients?view=look",
    );
    unmount();

    renderApp("/ingredients/low-sodium-soy-sauce");
    await screen.findByRole("heading", { level: 1, name: "low sodium soy sauce" });
    const main = screen.getByRole("main");
    expect(within(main).getByRole("link", { name: "Ingredients" })).toHaveAttribute("href", "/ingredients");
    expect(within(main).queryByRole("link", { name: "Needs a look" })).not.toBeInTheDocument();
  });

  it("keeps the way back to Needs a look through a merge and an unmerge", async () => {
    let suggestions = [mergeSuggestion({ from_key: "cumin-seed", from_name: "cumin seed" })];
    mockBackend({
      "GET /api/ingredients/:key": () => ({ ...cumin, suggestions }),
      "GET /api/ingredients": { ingredients: [], suggestions: [] },
      "POST /api/ingredients/merges/preview": {
        from_key: "cumin-seed", from_name: "cumin seed", to_key: "cumin", to_name: "cumin",
        recipes: [], product: null, food: null, staple: null, needs: [],
      },
      "POST /api/ingredients/merges": () => {
        suggestions = [];
      },
      "DELETE /api/ingredients/merges/:key": undefined,
    });
    const { user } = renderApp({ pathname: "/ingredients/cumin", state: { from: "look" } });
    const backLink = () => within(screen.getByRole("main")).queryByRole("link", { name: "Needs a look" });
    const card = await screen.findByRole("region", { name: "Might be the same as" });
    expect(backLink()).toBeInTheDocument();

    await user.click(within(card).getByRole("button", { name: "Merge" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByRole("button", { name: "Merge" }));
    await screen.findByText(/Merged cumin seed into cumin/);
    expect(backLink()).toHaveAttribute("href", "/ingredients?view=look");

    await user.click(screen.getByRole("button", { name: "Unmerge ground cumin" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Unmerge" }));
    await waitFor(() => expect(screen.queryByText(/Merged cumin seed into cumin/)).not.toBeInTheDocument());
    expect(backLink()).toHaveAttribute("href", "/ingredients?view=look");
  });

  it("offers no product search when pricing is off", async () => {
    const backend = mockBackend({ "GET /api/ingredients/:key": noFood, "GET /api/nutrition/foods": [] });
    renderApp("/ingredients/low-sodium-soy-sauce");

    await screen.findByRole("region", { name: "Pick a food" });
    expect(screen.queryByRole("region", { name: "Find a product" })).not.toBeInTheDocument();
    expect(screen.queryByText(/has nothing called/)).not.toBeInTheDocument();
    expect(backend.requestsTo("GET /api/pricing/status")).toHaveLength(0);
  });
});
