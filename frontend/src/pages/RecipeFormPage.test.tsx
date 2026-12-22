import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, type ReactElement } from "react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import type { RecipeInput, RecipePart } from "../api";
import {
  HttpError,
  mockBackend,
  type MockBackend,
  type MockRequest,
  type Routes,
} from "../test/backend";
import { pastedRecipeDraft, recipe, recipeDraft, tagCount } from "../test/fixtures";
import App from "../App";
import { renderApp, type AppRender } from "../test/render";

/**
 * The backend the form talks to. The form asks for the box's tags to suggest,
 * so every test answers that, with none unless it says otherwise; left out,
 * "GET /api/recipes/:id" would answer it with a recipe.
 */
function formBackend(routes: Routes): MockBackend {
  return mockBackend({ "GET /api/recipes/tags": [], ...routes });
}

/** The recipe body the form posted, as the backend would receive it. */
function savedPayload(backend: MockBackend, pattern: string): RecipeInput {
  const [request] = backend.requestsTo(pattern);
  expect(request, `no request to ${pattern}`).toBeDefined();
  return request.body as RecipeInput;
}

function ingredientRows(): HTMLElement[] {
  return screen.getAllByLabelText("Ingredient name");
}

/** The tags on the form, read off their chips' remove buttons. */
function tagChips(): string[] {
  return within(screen.getByRole("group", { name: "Tags" }))
    .queryAllByRole("button", { name: /^Remove / })
    .map((b) => b.getAttribute("aria-label")!.replace(/^Remove /, ""));
}

/** The photo picker, which has a plain label with nothing to query it by. */
function photoInput(): HTMLInputElement {
  return document.querySelector<HTMLInputElement>('input[type="file"]')!;
}

describe("RecipeFormPage: writing a recipe", () => {
  it("saves what was typed, then opens the saved recipe", async () => {
    const created = recipe({ id: 42, title: "Sheet pan salmon" });
    const backend = formBackend({
      "POST /api/recipes": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Title"), "Sheet pan salmon");
    await user.type(screen.getByLabelText("Description"), "Dinner in one pan.");
    await user.type(screen.getByLabelText("Prep (min)"), "5");
    await user.type(screen.getByLabelText("Cook (min)"), "18");
    await user.type(screen.getByLabelText("Servings"), "2");
    await user.type(screen.getByRole("combobox", { name: "Tags" }), "quick, fish");
    await user.type(screen.getByLabelText("Instructions"), "Heat the oven\nRoast 18 minutes");
    await user.type(screen.getByLabelText("Quantity"), "1 1/2");
    await user.type(screen.getByLabelText("Unit"), "lb");
    await user.type(screen.getByLabelText("Ingredient name"), "salmon fillet");

    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(savedPayload(backend, "POST /api/recipes")).toEqual({
      title: "Sheet pan salmon",
      description: "Dinner in one pan.",
      instructions: "Heat the oven\nRoast 18 minutes",
      prep_minutes: 5,
      cook_minutes: 18,
      servings: 2,
      ingredients: [{ name: "salmon fillet", quantity: 1.5, unit: "lb" }],
      tags: ["quick", "fish"],
      meals: [],
    });
    expect(await screen.findByRole("heading", { name: "Sheet pan salmon" })).toBeVisible();
  });

  it("keeps a description written over several lines as written", async () => {
    const created = recipe({ id: 42, title: "Chili" });
    const backend = formBackend({
      "POST /api/recipes": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Title"), "Chili");
    const description = screen.getByLabelText("Description");
    expect(description.tagName).toBe("TEXTAREA");
    await user.type(description, "Smoky and rich.{Enter}{Enter}Notes: Freezes well.");
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(savedPayload(backend, "POST /api/recipes").description).toBe(
      "Smoky and rich.\n\nNotes: Freezes well.",
    );
  });

  it("leaves blank optional fields null rather than zero", async () => {
    // A recipe with no stated prep time is not a zero-minute recipe.
    const created = recipe({ id: 42, title: "Toast" });
    const backend = formBackend({
      "POST /api/recipes": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Title"), "Toast");
    await user.type(screen.getByLabelText("Ingredient name"), "bread");
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    const payload = savedPayload(backend, "POST /api/recipes");
    expect(payload.prep_minutes).toBeNull();
    expect(payload.cook_minutes).toBeNull();
    expect(payload.servings).toBeNull();
    expect(payload.tags).toEqual([]);
    expect(payload.ingredients).toEqual([{ name: "bread", quantity: null, unit: null }]);
  });

  it("drops ingredient rows left empty", async () => {
    // Rows are added optimistically; unfilled ones are not ingredients.
    const created = recipe({ id: 42 });
    const backend = formBackend({
      "POST /api/recipes": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Title"), "Toast");
    await user.type(screen.getByLabelText("Ingredient name"), "bread");
    await user.click(screen.getByRole("button", { name: "Add ingredient" }));
    await user.click(screen.getByRole("button", { name: "Add ingredient" }));
    await user.type(screen.getAllByLabelText("Quantity")[2], "2");

    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(savedPayload(backend, "POST /api/recipes").ingredients).toEqual([
      { name: "bread", quantity: null, unit: null },
    ]);
  });

  it("refuses to save without a title", async () => {
    const backend = formBackend({ "POST /api/recipes": recipe() });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Ingredient name"), "bread");
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(screen.getByText("Give your recipe a title.")).toBeInTheDocument();
    expect(backend.requestsTo("POST /api/recipes")).toHaveLength(0);
  });

  it("brings the reason into view when it will not save", async () => {
    // The button is at the foot of a long form and the reason at its head, so
    // a refusal nobody scrolls up to read looks like a button that does nothing.
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    formBackend({});
    const { user } = renderApp("/recipes/new");

    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    const reason = screen.getByRole("alert");
    expect(reason).toHaveTextContent("Give your recipe a title.");
    const toReason = () =>
      scrolled.mock.contexts.filter((el) => (el as Element).contains(reason)).length;
    expect(toReason()).toBe(1);

    // Scrolled away and pressed again, the same reason is brought back.
    await user.click(screen.getByRole("button", { name: "Create recipe" }));
    expect(toReason()).toBe(2);
  });

  it("explains an unreadable quantity instead of sending NaN", async () => {
    const backend = formBackend({ "POST /api/recipes": recipe() });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Title"), "Toast");
    await user.type(screen.getByLabelText("Quantity"), "a handful");
    await user.type(screen.getByLabelText("Ingredient name"), "bread");
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(
      screen.getByText("Ingredient quantities must be numbers or fractions like 1 1/2."),
    ).toBeInTheDocument();
    expect(backend.requestsTo("POST /api/recipes")).toHaveLength(0);
  });

  it("saves a link to where the recipe came from", async () => {
    const created = recipe({ id: 42, title: "Toast" });
    const backend = formBackend({
      "POST /api/recipes": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Title"), "Toast");
    await user.type(screen.getByLabelText("Source link"), " https://www.budgetbytes.com/toast/ ");
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(savedPayload(backend, "POST /api/recipes").source_url).toBe(
      "https://www.budgetbytes.com/toast/",
    );
  });

  it("saves no link when the source field is left blank", async () => {
    const created = recipe({ id: 42, title: "Toast" });
    const backend = formBackend({
      "POST /api/recipes": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Title"), "Toast");
    await user.type(screen.getByLabelText("Source link"), "   ");
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(savedPayload(backend, "POST /api/recipes").source_url ?? null).toBeNull();
  });

  it("refuses a source link the recipe page could not open", async () => {
    // The link is rendered on the recipe page; only a web address belongs there.
    const backend = formBackend({ "POST /api/recipes": recipe() });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Title"), "Toast");
    await user.type(screen.getByLabelText("Source link"), "ftp://example.com/toast");
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(
      screen.getByText("Source links must start with http:// or https://."),
    ).toBeInTheDocument();
    expect(backend.requestsTo("POST /api/recipes")).toHaveLength(0);
  });

  it("keeps the form filled in and re-enables saving when the server rejects it", async () => {
    const backend = formBackend({
      "POST /api/recipes": new HttpError(409, "A recipe with that title already exists."),
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Title"), "Toast");
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(
      await screen.findByText("A recipe with that title already exists."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("Toast");
    expect(screen.getByRole("button", { name: "Create recipe" })).toBeEnabled();
    expect(backend.requestsTo("POST /api/recipes")).toHaveLength(1);
  });

  it("adds and removes ingredient rows, keeping one row to type in", async () => {
    formBackend({});
    const { user } = renderApp("/recipes/new");

    expect(ingredientRows()).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Add ingredient" }));
    expect(ingredientRows()).toHaveLength(2);

    await user.click(screen.getAllByRole("button", { name: "Remove ingredient" })[0]);
    expect(ingredientRows()).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Remove ingredient" }));
    expect(ingredientRows()).toHaveLength(1);
  });

  it("offers the tags already in the box as the tags are typed", async () => {
    // Picking "weeknight" from the box beats typing "week night" beside it.
    const backend = formBackend({
      "GET /api/recipes/tags": [tagCount("dinner", 4), tagCount("weeknight", 2)],
      "POST /api/recipes": recipe({ id: 42 }),
      "GET /api/recipes/:id": recipe({ id: 42 }),
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Title"), "Sheet pan salmon");
    await user.type(screen.getByRole("combobox", { name: "Tags" }), "wee");
    await user.click(await screen.findByRole("option", { name: "weeknight" }));
    expect(tagChips()).toEqual(["weeknight"]);

    await user.click(screen.getByRole("button", { name: "Create recipe" }));
    expect(savedPayload(backend, "POST /api/recipes").tags).toEqual(["weeknight"]);
    // Every tag in the box, not the counts within some filter.
    expect(backend.requestsTo("GET /api/recipes/tags")[0].searchParams.toString()).toBe("");
  });

  it("removes the row that was clicked, not the last one", async () => {
    formBackend({});
    const { user } = renderApp("/recipes/new");

    await user.click(screen.getByRole("button", { name: "Add ingredient" }));
    await user.type(ingredientRows()[0], "flour");
    await user.type(ingredientRows()[1], "sugar");

    await user.click(screen.getAllByRole("button", { name: "Remove ingredient" })[0]);

    expect(ingredientRows()[0]).toHaveValue("sugar");
  });
});

describe("RecipeFormPage: editing a recipe", () => {
  const stored = recipe({
    id: 7,
    title: "Weeknight chicken curry",
    description: "Fast and warming.",
    prep_minutes: 10,
    cook_minutes: 20,
    servings: 4,
    tags: ["quick", "dinner"],
    instructions: "Season the chicken",
    ingredients: [
      { id: 1, name: "coconut milk", quantity: 0.75, unit: "cup" },
      { id: 2, name: "curry powder", quantity: 1 / 3, unit: "tbsp" },
      { id: 3, name: "salt", quantity: null, unit: null },
    ],
  });

  it("fills the form from the stored recipe", async () => {
    formBackend({ "GET /api/recipes/:id": stored });
    renderApp("/recipes/7/edit");

    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue(stored.title));
    expect(screen.getByLabelText("Description")).toHaveValue("Fast and warming.");
    expect(screen.getByLabelText("Prep (min)")).toHaveValue(10);
    expect(screen.getByLabelText("Servings")).toHaveValue(4);
    expect(tagChips()).toEqual(["quick", "dinner"]);
    expect(screen.getByLabelText("Instructions")).toHaveValue("Season the chicken");
  });

  it("ticks the meals the recipe is for, and saves them as changed", async () => {
    const withMeals = { ...stored, meals: ["dinner" as const] };
    const backend = formBackend({
      "GET /api/recipes/:id": withMeals,
      "PUT /api/recipes/:id": withMeals,
    });
    const { user } = renderApp("/recipes/7/edit");
    const meals = await screen.findByRole("group", { name: "Meals" });
    await waitFor(() =>
      expect(within(meals).getByRole("checkbox", { name: "Dinner" })).toBeChecked(),
    );
    expect(within(meals).getByRole("checkbox", { name: "Breakfast" })).not.toBeChecked();
    expect(within(meals).getByRole("checkbox", { name: "Lunch" })).not.toBeChecked();
    expect(within(meals).getByRole("checkbox", { name: "Snack" })).not.toBeChecked();

    await user.click(within(meals).getByRole("checkbox", { name: "Lunch" }));
    await user.click(within(meals).getByRole("checkbox", { name: "Dinner" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(savedPayload(backend, "PUT /api/recipes/:id").meals).toEqual(["lunch"]);
  });

  it("saves the tags as edited", async () => {
    const backend = formBackend({
      "GET /api/recipes/:id": stored,
      "PUT /api/recipes/:id": stored,
    });
    const { user } = renderApp("/recipes/7/edit");
    await waitFor(() => expect(tagChips()).toEqual(["quick", "dinner"]));

    await user.click(screen.getByRole("button", { name: "Remove quick" }));
    await user.type(screen.getByRole("combobox", { name: "Tags" }), "Curry{Enter}");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(savedPayload(backend, "PUT /api/recipes/:id").tags).toEqual(["dinner", "curry"]);
  });

  function names(): string[] {
    return ingredientRows().map((row) => (row as HTMLInputElement).value);
  }

  /**
   * Lays the rows out as a browser would, which jsdom does not: each 40px
   * tall with 6px between, the first at the top of the window.
   */
  function layOutRows() {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const index = Array.from(this.parentElement?.children ?? []).indexOf(this);
      const top = index * 46;
      return { top, bottom: top + 40, left: 0, right: 0, width: 0, height: 40 } as DOMRect;
    });
  }

  it("moves an ingredient by dragging its handle, and saves the new order", async () => {
    const backend = formBackend({
      "GET /api/recipes/:id": stored,
      "PUT /api/recipes/:id": stored,
    });
    const { user } = renderApp("/recipes/7/edit");
    await waitFor(() => expect(names()).toEqual(["coconut milk", "curry powder", "salt"]));
    layOutRows();

    // Grabbed in its middle and pulled down past the middles of both rows below.
    const handle = screen.getByRole("button", { name: "Move coconut milk" });
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientY: 20 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 70 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 115 });
    // Nothing moves until it is let go.
    expect(names()).toEqual(["coconut milk", "curry powder", "salt"]);
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 115 });

    expect(names()).toEqual(["curry powder", "salt", "coconut milk"]);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(savedPayload(backend, "PUT /api/recipes/:id").ingredients.map((i) => i.name)).toEqual([
      "curry powder",
      "salt",
      "coconut milk",
    ]);
  });

  it("puts a dragged ingredient back where it was on Escape", async () => {
    formBackend({ "GET /api/recipes/:id": stored });
    renderApp("/recipes/7/edit");
    await waitFor(() => expect(names()).toEqual(["coconut milk", "curry powder", "salt"]));
    layOutRows();

    const handle = screen.getByRole("button", { name: "Move salt" });
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientY: 112 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 10 });
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 10 });

    expect(names()).toEqual(["coconut milk", "curry powder", "salt"]);
  });

  it("moves an ingredient with the arrow keys on its handle", async () => {
    formBackend({ "GET /api/recipes/:id": stored });
    const { user } = renderApp("/recipes/7/edit");
    await waitFor(() => expect(names()).toEqual(["coconut milk", "curry powder", "salt"]));

    const handle = screen.getByRole("button", { name: "Move salt" });
    handle.focus();
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}");

    expect(names()).toEqual(["salt", "coconut milk", "curry powder"]);
    // The handle goes with its row, so the keys can keep moving it.
    expect(handle).toHaveFocus();
    expect(screen.getByText("salt moved to 1 of 3")).toHaveAttribute("role", "status");
  });

  it("keeps what was typed in a row with the row when it moves", async () => {
    formBackend({ "GET /api/recipes/:id": stored });
    const { user } = renderApp("/recipes/7/edit");
    await waitFor(() => expect(names()).toEqual(["coconut milk", "curry powder", "salt"]));

    await user.type(screen.getAllByLabelText("Unit")[2], "pinch");
    screen.getByRole("button", { name: "Move salt" }).focus();
    await user.keyboard("{ArrowUp}");

    expect(names()).toEqual(["coconut milk", "salt", "curry powder"]);
    expect(screen.getAllByLabelText("Unit").map((u) => (u as HTMLInputElement).value)).toEqual([
      "cup",
      "pinch",
      "tbsp",
    ]);
  });

  it("shows stored amounts as the fractions the rest of the app shows", async () => {
    // Editing a recipe should not turn "¾" into "0.75" in front of the cook.
    formBackend({ "GET /api/recipes/:id": stored });
    renderApp("/recipes/7/edit");

    await waitFor(() => expect(screen.getAllByLabelText("Quantity")[0]).toHaveValue("¾"));
    expect(screen.getAllByLabelText("Quantity")[1]).toHaveValue("⅓");
    expect(screen.getAllByLabelText("Quantity")[2]).toHaveValue("");
  });

  it("saves an untouched recipe back unchanged", async () => {
    // The fraction shown must parse back to the number that produced it, or
    // every edit would nudge the amounts.
    const backend = formBackend({
      "GET /api/recipes/:id": stored,
      "PUT /api/recipes/:id": stored,
    });
    const { user } = renderApp("/recipes/7/edit");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue(stored.title));

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    const payload = savedPayload(backend, "PUT /api/recipes/:id");
    expect(payload.ingredients).toEqual([
      { name: "coconut milk", quantity: 0.75, unit: "cup" },
      { name: "curry powder", quantity: 1 / 3, unit: "tbsp" },
      { name: "salt", quantity: null, unit: null },
    ]);
    expect(payload.tags).toEqual(["quick", "dinner"]);
  });

  it("shows a stored description's paragraphs, and saves them back as they were", async () => {
    const written = { ...stored, description: "Fast and warming.\n\nNotes: Freezes for a month." };
    const backend = formBackend({
      "GET /api/recipes/:id": written,
      "PUT /api/recipes/:id": written,
    });
    const { user } = renderApp("/recipes/7/edit");

    await waitFor(() =>
      expect(screen.getByLabelText("Description")).toHaveValue(written.description),
    );
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(savedPayload(backend, "PUT /api/recipes/:id").description).toBe(written.description);
  });

  it("keeps the line a row was imported from, so it can be parsed again later", async () => {
    const backend = formBackend({
      "GET /api/recipes/:id": recipe({
        id: 7,
        ingredients: [
          {
            id: 1,
            name: "diced ripe avocado (optional)",
            quantity: 1,
            unit: null,
            source_line: "Optional: 1 diced ripe avocado",
          },
        ],
      }),
      "PUT /api/recipes/:id": recipe({ id: 7 }),
    });
    const { user } = renderApp("/recipes/7/edit");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Weeknight chicken curry"));

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(savedPayload(backend, "PUT /api/recipes/:id").ingredients).toEqual([
      {
        name: "diced ripe avocado (optional)",
        quantity: 1,
        unit: null,
        source_line: "Optional: 1 diced ripe avocado",
      },
    ]);
  });

  it("updates the recipe named in the URL rather than creating a new one", async () => {
    const backend = formBackend({
      "GET /api/recipes/:id": stored,
      "PUT /api/recipes/:id": stored,
    });
    const { user } = renderApp("/recipes/7/edit");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue(stored.title));

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(backend.requestsTo("PUT /api/recipes/:id")[0].path).toBe("/api/recipes/7");
    expect(backend.requestsTo("POST /api/recipes")).toHaveLength(0);
  });

  it("cancels back to the recipe being edited", async () => {
    formBackend({ "GET /api/recipes/:id": stored });
    renderApp("/recipes/7/edit");

    expect(await screen.findByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      "/recipes/7",
    );
  });

  it("hides the URL importer, which only makes sense for a new recipe", async () => {
    formBackend({ "GET /api/recipes/:id": stored });
    renderApp("/recipes/7/edit");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue(stored.title));

    expect(screen.queryByRole("button", { name: "Import" })).not.toBeInTheDocument();
  });

  it("adds a link to a recipe saved before links were kept", async () => {
    const backend = formBackend({
      "GET /api/recipes/:id": stored,
      "PUT /api/recipes/:id": stored,
    });
    const { user } = renderApp("/recipes/7/edit");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue(stored.title));
    expect(screen.getByLabelText("Source link")).toHaveValue("");

    await user.type(screen.getByLabelText("Source link"), "https://pinchofyum.com/curry");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(savedPayload(backend, "PUT /api/recipes/:id").source_url).toBe(
      "https://pinchofyum.com/curry",
    );
  });

  it("keeps a stored link through an edit that does not touch it", async () => {
    const linked = { ...stored, source_url: "https://pinchofyum.com/curry", source_label: "Pinch of Yum" };
    const backend = formBackend({
      "GET /api/recipes/:id": linked,
      "PUT /api/recipes/:id": linked,
    });
    const { user } = renderApp("/recipes/7/edit");
    await waitFor(() =>
      expect(screen.getByLabelText("Source link")).toHaveValue("https://pinchofyum.com/curry"),
    );

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(savedPayload(backend, "PUT /api/recipes/:id").source_url).toBe(
      "https://pinchofyum.com/curry",
    );
  });

  it("takes a wrong link off when the field is emptied", async () => {
    const linked = { ...stored, source_url: "https://pinchofyum.com/wrong", source_label: "Pinch of Yum" };
    const backend = formBackend({
      "GET /api/recipes/:id": linked,
      "PUT /api/recipes/:id": stored,
    });
    const { user } = renderApp("/recipes/7/edit");
    await waitFor(() =>
      expect(screen.getByLabelText("Source link")).toHaveValue("https://pinchofyum.com/wrong"),
    );

    await user.clear(screen.getByLabelText("Source link"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(savedPayload(backend, "PUT /api/recipes/:id").source_url ?? null).toBeNull();
  });
});

describe("RecipeFormPage: importing from a URL", () => {
  const page = "https://www.budgetbytes.com/banana-bread/";
  const draft = recipeDraft({
    title: "Banana bread",
    prep_minutes: 15,
    cook_minutes: 60,
    servings: 8,
    ingredients: [
      { name: "bananas", quantity: 3, unit: null },
      { name: "flour", quantity: 1.5, unit: "cups" },
    ],
    image_url: "https://example.com/bread.jpg",
    source_url: page,
  });

  it("asks for the link in a design-system text control, the height of Import beside it", async () => {
    formBackend({});
    renderApp("/recipes/new");
    expect(screen.getByPlaceholderText(/paste a recipe url/i)).toHaveClass("text-control");
  });

  it("fills the form from the imported page", async () => {
    const backend = formBackend({ "POST /api/import/recipe": draft });
    const { user } = renderApp("/recipes/new");

    await user.type(
      screen.getByPlaceholderText(/paste a recipe url/i),
      "https://www.budgetbytes.com/banana-bread/",
    );
    await user.click(screen.getByRole("button", { name: "Import" }));

    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Banana bread"));
    expect(screen.getByLabelText("Cook (min)")).toHaveValue(60);
    expect(screen.getAllByLabelText("Ingredient name")[1]).toHaveValue("flour");
    expect(screen.getAllByLabelText("Quantity")[1]).toHaveValue("1½");
    expect(backend.requestsTo("POST /api/import/recipe")[0].body).toEqual({
      url: "https://www.budgetbytes.com/banana-bread/",
    });
  });

  it("puts the page's suggested tags in the form, to keep or drop before saving", async () => {
    const created = recipe({ id: 42, title: "Banana bread" });
    const backend = formBackend({
      "POST /api/import/recipe": { ...draft, image_url: null, tags: ["bread", "american"] },
      "POST /api/recipes": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByPlaceholderText(/paste a recipe url/i), "https://example.com/x");
    await user.click(screen.getByRole("button", { name: "Import" }));

    await waitFor(() => expect(tagChips()).toEqual(["bread", "american"]));
    // Suggested is not saved: nothing has been sent but the import itself.
    expect(backend.requestsTo("POST /api/recipes")).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Remove american" }));
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(savedPayload(backend, "POST /api/recipes").tags).toEqual(["bread"]);
  });

  it("ticks the meals the page suggests, to keep or change before saving", async () => {
    formBackend({ "POST /api/import/recipe": { ...draft, meals: ["breakfast"] } });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByPlaceholderText(/paste a recipe url/i), "https://example.com/x");
    await user.click(screen.getByRole("button", { name: "Import" }));

    const meals = screen.getByRole("group", { name: "Meals" });
    await waitFor(() =>
      expect(within(meals).getByRole("checkbox", { name: "Breakfast" })).toBeChecked(),
    );
    expect(within(meals).getByRole("checkbox", { name: "Dinner" })).not.toBeChecked();
  });

  it("shows why an import failed and leaves the form alone", async () => {
    formBackend({
      "POST /api/import/recipe": new HttpError(422, "No recipe found on that page."),
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByPlaceholderText(/paste a recipe url/i), "https://example.com/x");
    await user.click(screen.getByRole("button", { name: "Import" }));

    expect(await screen.findByText("No recipe found on that page.")).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Import" })).toBeEnabled();
  });

  it("cannot be triggered with an empty URL", async () => {
    formBackend({});
    renderApp("/recipes/new");

    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
  });

  it("fetches the imported photo server-side after saving", async () => {
    // The photo lives on the source site; the backend downloads it once the
    // recipe exists and has an id to attach it to.
    const created = recipe({ id: 42, title: "Banana bread" });
    const backend = formBackend({
      "POST /api/import/recipe": draft,
      "POST /api/recipes": created,
      "POST /api/recipes/:id/image-from-url": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByPlaceholderText(/paste a recipe url/i), "https://example.com/x");
    await user.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Banana bread"));
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    await waitFor(() =>
      expect(backend.requestsTo("POST /api/recipes/:id/image-from-url")).toHaveLength(1),
    );
    const [request] = backend.requestsTo("POST /api/recipes/:id/image-from-url");
    expect(request.path).toBe("/api/recipes/42/image-from-url");
    expect(request.body).toEqual({ url: "https://example.com/bread.jpg" });
  });

  it("still saves the recipe when its photo cannot be fetched", async () => {
    // A recipe without its photo is worth having; the save must not fail.
    const created = recipe({ id: 42, title: "Banana bread" });
    formBackend({
      "POST /api/import/recipe": draft,
      "POST /api/recipes": created,
      "POST /api/recipes/:id/image-from-url": new HttpError(502, "Image host unreachable."),
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByPlaceholderText(/paste a recipe url/i), "https://example.com/x");
    await user.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Banana bread"));
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(await screen.findByRole("heading", { name: "Banana bread" })).toBeVisible();
  });

  it("saves the imported page as the recipe's source link", async () => {
    const created = recipe({ id: 42, title: "Banana bread" });
    const backend = formBackend({
      "POST /api/import/recipe": draft,
      "POST /api/recipes": created,
      "POST /api/recipes/:id/image-from-url": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByPlaceholderText(/paste a recipe url/i), page);
    await user.click(screen.getByRole("button", { name: "Import" }));
    // Shown in the form, so what will be saved can be seen and changed.
    await waitFor(() => expect(screen.getByLabelText("Source link")).toHaveValue(page));
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(savedPayload(backend, "POST /api/recipes").source_url).toBe(page);
  });

  it("says when the imported recipe is already in the box, and still lets it be saved", async () => {
    const created = recipe({ id: 42, title: "Banana bread" });
    const backend = formBackend({
      "POST /api/import/recipe": { ...draft, saved_recipe_id: 12 },
      "POST /api/recipes": created,
      "POST /api/recipes/:id/image-from-url": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByPlaceholderText(/paste a recipe url/i), page);
    await user.click(screen.getByRole("button", { name: "Import" }));

    const notice = await screen.findByText(/Already in your box/);
    expect(within(notice).getByRole("link", { name: "Open the saved recipe" })).toHaveAttribute(
      "href",
      "/recipes/12",
    );
    // A second copy is a choice, not a mistake: the form is filled in as usual.
    expect(screen.getByLabelText("Title")).toHaveValue("Banana bread");
    await user.click(screen.getByRole("button", { name: "Create recipe" }));
    expect(backend.requestsTo("POST /api/recipes")).toHaveLength(1);
  });

  it("says nothing about the box for a recipe not saved before", async () => {
    formBackend({ "POST /api/import/recipe": draft });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByPlaceholderText(/paste a recipe url/i), page);
    await user.click(screen.getByRole("button", { name: "Import" }));

    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Banana bread"));
    expect(screen.queryByText(/Already in your box/)).not.toBeInTheDocument();
  });

  it("does not fetch the photo that was removed before saving", async () => {
    const created = recipe({ id: 42, title: "Banana bread" });
    const backend = formBackend({
      "POST /api/import/recipe": draft,
      "POST /api/recipes": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByPlaceholderText(/paste a recipe url/i), "https://example.com/x");
    await user.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Banana bread"));
    await user.click(screen.getByRole("button", { name: "Remove photo" }));
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(await screen.findByRole("heading", { name: "Banana bread" })).toBeVisible();
    expect(backend.requestsTo("POST /api/recipes/:id/image-from-url")).toHaveLength(0);
  });
});

describe("RecipeFormPage: reading a pasted recipe", () => {
  const draft = pastedRecipeDraft({
    title: "Black bean soup",
    servings: 6,
    ingredients: [
      { name: "olive oil", quantity: 2, unit: "tbsp", source_line: "2 tbsp olive oil" },
      { name: "smoked paprika", quantity: 0.5, unit: "tsp", source_line: "½ tsp smoked paprika" },
    ],
    instructions: "Soften the onion\nSimmer 20 minutes",
  });
  const pasted = "Black bean soup\nServes 6\n\nIngredients:\n2 tbsp olive oil";

  /** Switch the import box to text and paste `text` into it. */
  async function pasteText(user: AppRender["user"], text: string) {
    await user.click(screen.getByRole("button", { name: "From text" }));
    await user.click(screen.getByLabelText("Recipe text"));
    await user.paste(text);
  }

  it("opens on the text import, ready to paste, when the Add recipe menu chose it", async () => {
    formBackend({});
    renderApp("/recipes/new?import=text");

    expect(screen.getByRole("button", { name: "From text" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByLabelText("Recipe text")).toHaveFocus();
  });

  it("opens on the link import, ready to paste, when the Add recipe menu chose it", async () => {
    formBackend({});
    renderApp("/recipes/new?import=link");

    expect(screen.getByRole("button", { name: "From a link" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByLabelText("Recipe link")).toHaveFocus();
  });

  it("opens at the title with no import chosen", async () => {
    formBackend({});
    renderApp("/recipes/new");

    expect(screen.getByLabelText("Title")).toHaveFocus();
  });

  it("reads the import it opens on only once", async () => {
    // Switching away is the cook's choice; the URL that opened the page does
    // not take it back.
    formBackend({});
    const { user } = renderApp("/recipes/new?import=text");

    await user.click(screen.getByRole("button", { name: "From a link" }));

    expect(screen.queryByLabelText("Recipe text")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Recipe link")).toBeInTheDocument();
  });

  it("imports from a link until text is asked for", async () => {
    formBackend({});
    const { user } = renderApp("/recipes/new");

    expect(screen.getByRole("button", { name: "From a link" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByLabelText("Recipe text")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "From text" }));

    expect(screen.getByRole("button", { name: "From text" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByLabelText("Recipe text")).toHaveAttribute(
      "placeholder",
      "Paste a recipe: a note, a text file, an AI chat",
    );
    expect(screen.queryByPlaceholderText(/paste a recipe url/i)).not.toBeInTheDocument();
  });

  it("fills the form from the pasted text", async () => {
    const backend = formBackend({ "POST /api/import/text": draft });
    const { user } = renderApp("/recipes/new");

    await pasteText(user, pasted);
    await user.click(screen.getByRole("button", { name: "Read recipe" }));

    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Black bean soup"));
    expect(screen.getByLabelText("Servings")).toHaveValue(6);
    expect(screen.getAllByLabelText("Quantity")[1]).toHaveValue("½");
    expect(screen.getAllByLabelText("Ingredient name")[1]).toHaveValue("smoked paprika");
    expect(screen.getByLabelText("Instructions")).toHaveValue(
      "Soften the onion\nSimmer 20 minutes",
    );
    expect(backend.requestsTo("POST /api/import/text")[0].body).toEqual({ text: pasted });
  });

  it("keeps the pasted text, to change and read again", async () => {
    const backend = formBackend({ "POST /api/import/text": draft });
    const { user } = renderApp("/recipes/new");

    await pasteText(user, pasted);
    await user.click(screen.getByRole("button", { name: "Read recipe" }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Black bean soup"));

    expect(screen.getByLabelText("Recipe text")).toHaveValue(pasted);
    await user.type(screen.getByLabelText("Recipe text"), "\n1 can beans");
    await user.click(screen.getByRole("button", { name: "Read recipe" }));

    await waitFor(() => expect(backend.requestsTo("POST /api/import/text")).toHaveLength(2));
    expect(backend.requestsTo("POST /api/import/text")[1].body).toEqual({
      text: `${pasted}\n1 can beans`,
    });
  });

  it("brings the form it filled into view, as little as it takes", async () => {
    // On a phone a pasted recipe fills the screen, and the form it was read
    // into is below it: without this, reading looks like it did nothing.
    // "nearest" leaves a form already on screen where it is.
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    formBackend({ "POST /api/import/text": draft });
    const { user } = renderApp("/recipes/new");

    await pasteText(user, pasted);
    await user.click(screen.getByRole("button", { name: "Read recipe" }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Black bean soup"));

    const title = screen.getByLabelText("Title");
    const call = scrolled.mock.calls.findIndex((_, i) =>
      (scrolled.mock.contexts[i] as Element).contains(title),
    );
    expect(call).toBeGreaterThan(-1);
    expect(scrolled.mock.calls[call][0]).toMatchObject({ block: "nearest" });
  });

  it("cannot be read with nothing pasted", async () => {
    formBackend({});
    const { user } = renderApp("/recipes/new");

    await pasteText(user, "  \n ");

    expect(screen.getByRole("button", { name: "Read recipe" })).toBeDisabled();
  });

  it.each<[RecipePart[], string]>([
    [["ingredients"], "Couldn't find an ingredients list - add them below."],
    [["title"], "Couldn't find a title - add one below."],
    [["instructions"], "Couldn't find any steps - add them below."],
    [["title", "ingredients"], "Couldn't find a title or an ingredients list - add them below."],
    [
      ["title", "ingredients", "instructions"],
      "Couldn't find a title, an ingredients list or any steps - add them below.",
    ],
  ])("says what the text did not seem to have: %j", async (missing, notice) => {
    formBackend({
      "POST /api/import/text": pastedRecipeDraft({
        ...(missing.includes("title") ? { title: "" } : {}),
        ...(missing.includes("ingredients") ? { ingredients: [] } : {}),
        ...(missing.includes("instructions") ? { instructions: "" } : {}),
        missing,
      }),
    });
    const { user } = renderApp("/recipes/new");

    await pasteText(user, "Mix and bake.");
    await user.click(screen.getByRole("button", { name: "Read recipe" }));

    // Announced, since it arrives after the button was pressed.
    expect((await screen.findByText(notice)).closest('[role="status"]')).not.toBeNull();
  });

  it("stops pointing at what was missing once it is filled in", async () => {
    formBackend({
      "POST /api/import/text": pastedRecipeDraft({ title: "", missing: ["title"] }),
    });
    const { user } = renderApp("/recipes/new");
    await pasteText(user, "1 egg\nFry it.");
    await user.click(screen.getByRole("button", { name: "Read recipe" }));
    expect(await screen.findByText(/Couldn't find a title/)).toBeInTheDocument();

    await user.type(screen.getByLabelText("Title"), "Fried egg");

    expect(screen.queryByText(/Couldn't find/)).not.toBeInTheDocument();
  });

  it("says nothing is missing when everything was found", async () => {
    formBackend({ "POST /api/import/text": draft });
    const { user } = renderApp("/recipes/new");

    await pasteText(user, pasted);
    await user.click(screen.getByRole("button", { name: "Read recipe" }));

    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Black bean soup"));
    expect(screen.queryByText(/Couldn't find/)).not.toBeInTheDocument();
  });

  it("shows why the text could not be read and leaves the form alone", async () => {
    formBackend({
      "POST /api/import/text": new HttpError(422, "That text is too long to be one recipe."),
    });
    const { user } = renderApp("/recipes/new");

    await pasteText(user, pasted);
    await user.click(screen.getByRole("button", { name: "Read recipe" }));

    expect(await screen.findByText("That text is too long to be one recipe.")).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Read recipe" })).toBeEnabled();
  });

  it("does not carry a link import's error over to the text", async () => {
    formBackend({ "POST /api/import/recipe": new HttpError(422, "No recipe found on that page.") });
    const { user } = renderApp("/recipes/new");
    await user.type(screen.getByPlaceholderText(/paste a recipe url/i), "https://example.com/x");
    await user.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByText("No recipe found on that page.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "From text" }));

    expect(screen.queryByText("No recipe found on that page.")).not.toBeInTheDocument();
  });

  it("saves the link the text named as the recipe's source", async () => {
    const created = recipe({ id: 42, title: "Black bean soup" });
    const backend = formBackend({
      "POST /api/import/text": {
        ...draft,
        source_url: "https://www.budgetbytes.com/black-bean-soup/",
        source_label: "Budget Bytes",
      },
      "POST /api/recipes": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await pasteText(user, pasted);
    await user.click(screen.getByRole("button", { name: "Read recipe" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Source link")).toHaveValue(
        "https://www.budgetbytes.com/black-bean-soup/",
      ),
    );
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(savedPayload(backend, "POST /api/recipes").source_url).toBe(
      "https://www.budgetbytes.com/black-bean-soup/",
    );
  });

  it("saves no link for text that named none", async () => {
    const created = recipe({ id: 42, title: "Black bean soup" });
    const backend = formBackend({
      "POST /api/import/text": draft,
      "POST /api/recipes": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await pasteText(user, pasted);
    await user.click(screen.getByRole("button", { name: "Read recipe" }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Black bean soup"));
    expect(screen.getByLabelText("Source link")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(savedPayload(backend, "POST /api/recipes")).not.toHaveProperty("source_url");
    // The lines the rows were read from are kept, as for a link import.
    expect(savedPayload(backend, "POST /api/recipes").ingredients[0]).toEqual({
      name: "olive oil",
      quantity: 2,
      unit: "tbsp",
      source_line: "2 tbsp olive oil",
    });
  });

  it("says when the recipe the text came from is already in the box", async () => {
    formBackend({
      "POST /api/import/text": {
        ...draft,
        source_url: "https://www.budgetbytes.com/black-bean-soup/",
        saved_recipe_id: 12,
      },
    });
    const { user } = renderApp("/recipes/new");

    await pasteText(user, pasted);
    await user.click(screen.getByRole("button", { name: "Read recipe" }));

    const notice = await screen.findByText(/Already in your box/);
    expect(within(notice).getByRole("link", { name: "Open the saved recipe" })).toHaveAttribute(
      "href",
      "/recipes/12",
    );
  });

  it("keeps a photo chosen by hand when the text is read again", async () => {
    // Text carries no photo, so reading it again after choosing one must not
    // take the person's own choice away.
    const created = recipe({ id: 42, title: "Black bean soup" });
    const backend = formBackend({
      "POST /api/import/text": draft,
      "POST /api/recipes": created,
      "POST /api/recipes/:id/image": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await pasteText(user, pasted);
    await user.click(screen.getByRole("button", { name: "Read recipe" }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Black bean soup"));
    await user.upload(photoInput(), new File(["x"], "soup.jpg", { type: "image/jpeg" }));
    await user.click(screen.getByRole("button", { name: "Read recipe" }));
    await waitFor(() => expect(backend.requestsTo("POST /api/import/text")).toHaveLength(2));

    expect(screen.getByAltText("Recipe preview")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create recipe" }));
    await waitFor(() => expect(backend.requestsTo("POST /api/recipes/:id/image")).toHaveLength(1));
  });

  it("finishes the same recipe when its photo failed, rather than making a second", async () => {
    const created = recipe({ id: 42, title: "Soup" });
    let fails = true;
    const backend = formBackend({
      "POST /api/recipes": created,
      "PUT /api/recipes/:id": created,
      "POST /api/recipes/:id/image": () =>
        fails ? new HttpError(415, "Image must be JPEG, PNG, or WebP") : created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");
    await user.type(screen.getByLabelText("Title"), "Soup");
    await user.upload(photoInput(), new File(["x"], "soup.jpg", { type: "image/jpeg" }));
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The recipe is saved, but its photo is not: Image must be JPEG, PNG, or WebP",
    );
    // Another recipe read in now would be saved over this one.
    expect(screen.queryByPlaceholderText(/paste a recipe url/i)).toBeNull();
    expect(screen.getByRole("link", { name: "Go to recipe" })).toHaveAttribute("href", "/recipes/42");

    fails = false;
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByRole("heading", { name: "Soup" });
    expect(backend.requestsTo("POST /api/recipes")).toHaveLength(1);
    expect(backend.requestsTo("PUT /api/recipes/:id")).toHaveLength(1);
    expect(backend.requestsTo("POST /api/recipes/:id/image")).toHaveLength(2);
  });

  it("takes off a photo that landed though its reply was lost", async () => {
    const created = recipe({ id: 42, title: "Soup" });
    const backend = formBackend({
      "POST /api/recipes": created,
      "PUT /api/recipes/:id": { ...created, image_filename: "landed.jpg" },
      "POST /api/recipes/:id/image": new HttpError(502, "Bad gateway."),
      "DELETE /api/recipes/:id/image": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");
    await user.type(screen.getByLabelText("Title"), "Soup");
    await user.upload(photoInput(), new File(["x"], "soup.jpg", { type: "image/jpeg" }));
    await user.click(screen.getByRole("button", { name: "Create recipe" }));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Remove photo" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByRole("heading", { name: "Soup" });
    expect(backend.requestsTo("DELETE /api/recipes/:id/image")).toHaveLength(1);
  });

  it("drops a linked page's photo when text is read in its place", async () => {
    const created = recipe({ id: 42, title: "Black bean soup" });
    const backend = formBackend({
      "POST /api/import/recipe": recipeDraft({ image_url: "https://example.com/bread.jpg" }),
      "POST /api/import/text": draft,
      "POST /api/recipes": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");
    await user.type(screen.getByPlaceholderText(/paste a recipe url/i), "https://example.com/x");
    await user.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(screen.getByAltText("Recipe preview")).toBeInTheDocument());

    await pasteText(user, pasted);
    await user.click(screen.getByRole("button", { name: "Read recipe" }));
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Black bean soup"));

    expect(screen.queryByAltText("Recipe preview")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create recipe" }));
    await screen.findByRole("heading", { name: "Black bean soup" });
    expect(backend.requestsTo("POST /api/recipes/:id/image-from-url")).toHaveLength(0);
  });

  it("is not offered while editing", async () => {
    const stored = recipe({ id: 7, title: "Toast" });
    formBackend({ "GET /api/recipes/:id": stored });
    renderApp("/recipes/7/edit");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Toast"));

    expect(screen.queryByRole("button", { name: "From text" })).not.toBeInTheDocument();
  });
});

describe("RecipeFormPage: a draft picked out of search", () => {
  const draft = recipeDraft({
    title: "Banana bread",
    source_url: "https://www.budgetbytes.com/banana-bread/",
  });

  it("prefills the form and credits the source", async () => {
    formBackend({});
    renderApp({ pathname: "/recipes/new", state: { draft } });

    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Banana bread"));
    expect(screen.getByRole("link", { name: "Budget Bytes" })).toHaveAttribute(
      "href",
      draft.source_url,
    );
  });

  it("puts the draft's suggested tags in the form", async () => {
    formBackend({});
    renderApp({ pathname: "/recipes/new", state: { draft: { ...draft, tags: ["breakfast"] } } });

    await waitFor(() => expect(tagChips()).toEqual(["breakfast"]));
  });

  it("hides the URL importer, since the form is already filled", async () => {
    formBackend({});
    renderApp({ pathname: "/recipes/new", state: { draft } });

    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Banana bread"));
    expect(screen.queryByRole("button", { name: "Import" })).not.toBeInTheDocument();
  });

  it("saves the page it was picked from as its source link", async () => {
    const created = recipe({ id: 42, title: "Banana bread" });
    const backend = formBackend({
      "POST /api/recipes": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp({ pathname: "/recipes/new", state: { draft } });
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Banana bread"));

    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(savedPayload(backend, "POST /api/recipes").source_url).toBe(draft.source_url);
  });

  it("says when the picked recipe is already in the box", async () => {
    formBackend({});
    renderApp({ pathname: "/recipes/new", state: { draft: { ...draft, saved_recipe_id: 12 } } });

    const notice = await screen.findByText(/Already in your box/);
    expect(within(notice).getByRole("link", { name: "Open the saved recipe" })).toHaveAttribute(
      "href",
      "/recipes/12",
    );
  });
});

describe("RecipeFormPage: photos", () => {
  it("offers a photo to choose, then one to replace once there is one", async () => {
    // The platform's own file control drew a grey "Choose File" box and "No
    // file chosen" in the middle of the form; the picker is reached through a
    // button like the rest of the app's, named for what it does.
    formBackend({});
    const { user } = renderApp("/recipes/new");

    const choose = screen.getByLabelText("Choose photo");
    expect(choose).toBe(photoInput());

    await user.upload(choose, new File(["x"], "curry.jpg", { type: "image/jpeg" }));

    expect(screen.getByLabelText("Replace photo")).toBe(photoInput());
    expect(screen.queryByText(/no file chosen/i)).not.toBeInTheDocument();
  });

  it("rings the photo button when the keyboard reaches its file input", async () => {
    // The clipped input takes the focus, so the ring is drawn on the label
    // around it, as the design system's Button draws its own.
    formBackend({});
    renderApp("/recipes/new");

    expect(photoInput().closest("label")).toHaveClass(
      "has-[input:focus-visible]:outline-2",
      "has-[input:focus-visible]:outline-offset-2",
      "has-[input:focus-visible]:outline-ring",
    );
  });

  it("previews a chosen file and offers to remove it", async () => {
    formBackend({});
    const { user } = renderApp("/recipes/new");
    const file = new File(["x"], "curry.jpg", { type: "image/jpeg" });

    await user.upload(photoInput(), file);

    expect(screen.getByAltText("Recipe preview")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove photo" })).toBeInTheDocument();
  });

  it("does not submit the recipe form", async () => {
    // A button inside a form submits it unless it says otherwise; removing a
    // photo or a row is not saving the recipe.
    const backend = formBackend({ "POST /api/recipes": recipe({ id: 42 }) });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Title"), "Toast");
    await user.upload(photoInput(), new File(["x"], "toast.jpg", { type: "image/jpeg" }));
    await user.click(screen.getByRole("button", { name: "Remove photo" }));
    await user.click(screen.getByRole("button", { name: "Remove ingredient" }));

    expect(backend.requestsTo("POST /api/recipes")).toHaveLength(0);
    expect(screen.getByRole("heading", { name: "New recipe" })).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("Toast");
  });

  it("uploads the chosen file after the recipe is created", async () => {
    const created = recipe({ id: 42, title: "Toast" });
    const backend = formBackend({
      "POST /api/recipes": created,
      "POST /api/recipes/:id/image": created,
      "GET /api/recipes/:id": created,
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Title"), "Toast");
    await user.upload(photoInput(), new File(["x"], "toast.jpg", { type: "image/jpeg" }));
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    await waitFor(() => expect(backend.requestsTo("POST /api/recipes/:id/image")).toHaveLength(1));
    const [upload] = backend.requestsTo("POST /api/recipes/:id/image");
    expect(upload.path).toBe("/api/recipes/42/image");
    expect((upload.body as FormData).get("file")).toBeInstanceOf(File);
  });

  it("deletes the existing photo when it is removed while editing", async () => {
    const stored = recipe({ id: 7, title: "Toast", image_filename: "abc.jpg" });
    const backend = formBackend({
      "GET /api/recipes/:id": stored,
      "PUT /api/recipes/:id": stored,
      "DELETE /api/recipes/:id/image": stored,
    });
    const { user } = renderApp("/recipes/7/edit");
    await waitFor(() => expect(screen.getByAltText("Recipe preview")).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(screen.queryByAltText("Recipe preview")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(backend.requestsTo("DELETE /api/recipes/:id/image")).toHaveLength(1),
    );
  });
});

describe("RecipeFormPage: tags still being typed", () => {
  it("saves a tag still being typed when Save is pressed", async () => {
    const backend = formBackend({
      "POST /api/recipes": recipe({ id: 42 }),
      "GET /api/recipes/:id": recipe({ id: 42 }),
    });
    const { user } = renderApp("/recipes/new");

    await user.type(screen.getByLabelText("Title"), "Toast");
    await user.type(screen.getByRole("combobox", { name: "Tags" }), "quick");
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    expect(savedPayload(backend, "POST /api/recipes").tags).toEqual(["quick"]);
  });
});

describe("RecipeFormPage: loading the recipe to edit", () => {
  /** The requests for one stored recipe; the tags' own path would match a ":id" pattern. */
  function storedRecipeRequests(backend: MockBackend) {
    return backend.requests.filter((r) => /^\/api\/recipes\/\d+$/.test(r.path));
  }

  it("offers to try again when the recipe cannot be loaded", async () => {
    // A form shown empty would be saved over the recipe it failed to load.
    let attempt = 0;
    const stored = recipe({ id: 7, title: "Weeknight chicken curry" });
    const backend = formBackend({
      "GET /api/recipes/:id": () =>
        ++attempt === 1 ? new HttpError(503, "Server is restarting") : stored,
    });
    const { user } = renderApp("/recipes/7/edit");

    expect(await screen.findByRole("heading", { name: "Couldn't load this recipe" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue(stored.title));
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
    expect(storedRecipeRequests(backend)).toHaveLength(2);
  });

  it("does not ask for a recipe when writing a new one", async () => {
    const backend = formBackend({});
    renderApp("/recipes/new");

    await screen.findByLabelText("Title");
    expect(storedRecipeRequests(backend)).toHaveLength(0);
  });
});

describe("RecipeFormPage: choosing a photo again", () => {
  it("brings the preview back when the photo removed is chosen again", async () => {
    formBackend({});
    const { user } = renderApp("/recipes/new");
    const file = new File(["x"], "curry.jpg", { type: "image/jpeg" });

    await user.upload(photoInput(), file);
    await user.click(screen.getByRole("button", { name: "Remove photo" }));
    // A file input that keeps its value does not report the same file chosen a second time.
    expect(photoInput().value).toBe("");
    await user.upload(photoInput(), file);

    expect(screen.getByAltText("Recipe preview")).toBeInTheDocument();
  });
});

describe("RecipeFormPage: the photo's preview", () => {
  it("makes one preview for a chosen photo and lets it go", async () => {
    const make = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:one");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    formBackend({});
    const { user } = renderApp("/recipes/new");

    await user.upload(photoInput(), new File(["x"], "curry.jpg", { type: "image/jpeg" }));
    await user.type(screen.getByLabelText("Title"), "Curry");

    expect(make).toHaveBeenCalledTimes(1);
    expect(screen.getByAltText("Recipe preview")).toHaveAttribute("src", "blob:one");
    expect(revoke).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Remove photo" }));

    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:one");
    expect(screen.queryByAltText("Recipe preview")).not.toBeInTheDocument();
  });

  it("lets the preview go when the form closes", async () => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:one");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    formBackend({});
    const { user, unmount } = renderApp("/recipes/new");
    await user.upload(photoInput(), new File(["x"], "curry.jpg", { type: "image/jpeg" }));

    unmount();

    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:one");
  });

  it("makes a new preview for a replacement and lets the old one go", async () => {
    const make = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValueOnce("blob:one")
      .mockReturnValue("blob:two");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    formBackend({});
    const { user } = renderApp("/recipes/new");

    await user.upload(photoInput(), new File(["x"], "a.jpg", { type: "image/jpeg" }));
    await user.upload(photoInput(), new File(["y"], "b.jpg", { type: "image/jpeg" }));

    expect(make).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:one");
    expect(screen.getByAltText("Recipe preview")).toHaveAttribute("src", "blob:two");
  });

  it("stays right when effects run twice, as under StrictMode", async () => {
    // Each preview made is a preview let go, bar the one on show.
    let made = 0;
    const live = new Set<string>();
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
      const url = `blob:${++made}`;
      live.add(url);
      return url;
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => void live.delete(url));
    formBackend({});
    const user = userEvent.setup({ delay: null });
    render(
      <StrictMode>
        <MemoryRouter initialEntries={["/recipes/new"]}>
          <App />
        </MemoryRouter>
      </StrictMode>,
    );

    await user.upload(photoInput(), new File(["x"], "curry.jpg", { type: "image/jpeg" }));

    expect([...live]).toEqual([screen.getByAltText("Recipe preview").getAttribute("src")]);
  });
});

describe("RecipeFormPage: going from one recipe to another", () => {
  const seven = recipe({ id: 7, title: "Recipe seven", image_filename: "seven.jpg" });
  const eight = recipe({ id: 8, title: "Recipe eight", image_filename: "eight.jpg" });

  /** The app at `path`, with a way to go to another path the way a link would. */
  function renderWithGoTo(path: string) {
    let goTo!: (to: string) => void;
    function Capture(): ReactElement | null {
      const navigate = useNavigate();
      goTo = (to) => act(() => navigate(to));
      return null;
    }
    const user = userEvent.setup({ delay: null });
    render(
      <MemoryRouter initialEntries={[path]}>
        <App />
        <Capture />
      </MemoryRouter>,
    );
    return { user, goTo: (to: string) => goTo(to) };
  }

  function routes() {
    return formBackend({
      "GET /api/recipes/:id": (req: MockRequest) => (req.params.id === "7" ? seven : eight),
      "PUT /api/recipes/:id": (req: MockRequest) => (req.params.id === "7" ? seven : eight),
      "DELETE /api/recipes/:id/image": undefined,
      "POST /api/recipes/:id/image": eight,
    });
  }

  it("starts a new recipe empty after editing one", async () => {
    routes();
    const { goTo } = renderWithGoTo("/recipes/7/edit");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Recipe seven"));

    goTo("/recipes/new");

    expect(await screen.findByRole("heading", { name: "New recipe" })).toBeVisible();
    expect(screen.getByLabelText("Title")).toHaveValue("");
    expect(screen.queryByAltText("Recipe preview")).not.toBeInTheDocument();
  });

  it("does not delete the next recipe's photo because the last one's was removed", async () => {
    const backend = routes();
    const { user, goTo } = renderWithGoTo("/recipes/7/edit");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Recipe seven"));
    await user.click(screen.getByRole("button", { name: "Remove photo" }));

    goTo("/recipes/8/edit");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Recipe eight"));
    expect(screen.getByAltText("Recipe preview")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await screen.findByRole("heading", { name: "Recipe eight" });
    expect(backend.requestsTo("PUT /api/recipes/:id")).toHaveLength(1);
    expect(backend.requests.filter((r) => r.method === "DELETE")).toEqual([]);
  });

  it("does not upload a photo chosen for one recipe to the next", async () => {
    const backend = routes();
    const { user, goTo } = renderWithGoTo("/recipes/7/edit");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Recipe seven"));
    await user.upload(photoInput(), new File(["x"], "a.jpg", { type: "image/jpeg" }));

    goTo("/recipes/8/edit");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Recipe eight"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await screen.findByRole("heading", { name: "Recipe eight" });
    expect(backend.requests.filter((r) => r.method === "POST")).toEqual([]);
  });

  it("offers to try again when going back to a recipe whose reload fails", async () => {
    // Recipe seven's earlier copy is still held, and must not stand in for the reload.
    let sevens = 0;
    formBackend({
      "GET /api/recipes/:id": (req: MockRequest) =>
        req.params.id === "7" && ++sevens === 1
          ? seven
          : new HttpError(503, "Server is restarting"),
    });
    const { goTo } = renderWithGoTo("/recipes/7/edit");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Recipe seven"));
    goTo("/recipes/8/edit");
    await screen.findByRole("heading", { name: "Couldn't load this recipe" });

    goTo("/recipes/7/edit");

    expect(await screen.findByRole("heading", { name: "Couldn't load this recipe" })).toBeVisible();
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
  });

  it("shows nothing of the last recipe while the next loads", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    formBackend({
      "GET /api/recipes/:id": async (req: MockRequest) => {
        if (req.params.id === "8") await held;
        return req.params.id === "7" ? seven : eight;
      },
    });
    const { goTo } = renderWithGoTo("/recipes/7/edit");
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Recipe seven"));

    goTo("/recipes/8/edit");

    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    release();
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("Recipe eight"));
  });
});
