import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IngredientSummary } from "../api";
import { summaryLine } from "../ingredients";
import { HttpError, mockBackend } from "../test/backend";
import {
  ingredientDetail,
  ingredientList,
  ingredientSummary,
  itemPrice,
  mergeSuggestion,
  recipe,
  recipeSummary,
  staple,
} from "../test/fixtures";
import { useLocation } from "react-router-dom";

import App from "../App";
import { renderApp, renderInRouter } from "../test/render";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("IngredientsPage: staples", () => {
  const card = () => screen.getByRole("region", { name: "Staples" });
  const pills = () =>
    within(card())
      .queryAllByRole("button", { name: /: mark out of stock$/ })
      .map((b) => b.textContent);
  /** A backend that keeps what it is told, so the reload after a save agrees. */
  function stocking(...staples: IngredientSummary[]) {
    const inStock = new Map(staples.map((s) => [s.staple!.id, s.staple!.in_stock]));
    return mockBackend({
      "GET /api/ingredients": () =>
        ingredientList(...staples.map((s) => ({ ...s, staple: { ...s.staple!, in_stock: inStock.get(s.staple!.id)! } }))),
      "PUT /api/pantry/:id": (req: { path: string; body: unknown }) => {
        const id = Number(req.path.split("/").at(-1));
        const { in_stock } = req.body as { in_stock: boolean };
        inStock.set(id, in_stock);
        return { id, name: staples.find((s) => s.staple!.id === id)!.name, in_stock };
      },
    });
  }

  it("puts focus on the search box when sent here, once, then forgets the request", async () => {
    // What an ingredient's page sends when its last reason to exist goes.
    function StateProbe() {
      return <output data-testid="state">{JSON.stringify(useLocation().state)}</output>;
    }
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
    renderInRouter(
      <>
        <App />
        <StateProbe />
      </>,
      { pathname: "/ingredients", state: { focus: "view" } },
    );

    await waitFor(() => expect(screen.getByRole("searchbox", { name: "Search ingredients" })).toHaveFocus());
    // Cleared, so going back to this entry, or a reload, does not take focus again.
    expect(screen.getByTestId("state")).toHaveTextContent("null");
  });

  it("explains what a staple is under the card's heading", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
    renderApp("/ingredients");

    await screen.findByRole("region", { name: "Staples" });
    expect(within(card()).getByRole("heading", { name: "Staples" })).toBeInTheDocument();
    expect(
      within(card()).getByText("Things you keep at home. When one runs out it goes on the grocery list."),
    ).toBeInTheDocument();
  });

  it("stands the staples in the page's aside, beside what needs a look", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
    renderApp("/ingredients");

    const aside = await screen.findByRole("complementary");
    expect(within(aside).getByRole("region", { name: "Staples" })).toBeInTheDocument();
    expect(within(aside).queryByRole("region", { name: "Needs a look" })).not.toBeInTheDocument();
  });

  it("lists out of stock first, with In stock on each", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("rice", false), staple("olive oil"), staple("coffee", false)),
    });
    renderApp("/ingredients");

    await screen.findByRole("region", { name: "Staples" });
    const out = within(card()).getByRole("list", { name: "Out of stock, on the list 2" });
    expect(within(out).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "rice: in stock",
      "coffee: in stock",
    ]);
    expect(within(out).getAllByRole("button").map((b) => b.textContent)).toEqual(["In stock", "In stock"]);
    expect(within(card()).getByRole("heading", { name: "In stock 1" })).toBeInTheDocument();
    expect(within(card()).getByText("Choose one when it runs out. You can undo.")).toBeInTheDocument();
    expect(pills()).toEqual(["olive oil"]);
    // Out of stock comes first: it is what to do something about.
    const inStock = within(card()).getByRole("heading", { name: "In stock 1" });
    expect(out.compareDocumentPosition(inStock)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("leaves out the out of stock list when everything is stocked", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
    renderApp("/ingredients");

    await screen.findByRole("region", { name: "Staples" });
    expect(within(card()).queryByRole("heading", { name: /Out of stock/ })).not.toBeInTheDocument();
    expect(pills()).toEqual(["rice"]);
  });

  it("suggests what to add when there are no staples", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList() });
    renderApp("/ingredients");

    const empty = await screen.findByRole("heading", { name: "No staples yet" });
    expect(card()).toContainElement(empty);
    expect(within(card()).queryByRole("heading", { name: /In stock/ })).not.toBeInTheDocument();
  });

  it("still suggests what to add when a search of only spaces is typed with no staples", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList() });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("heading", { name: "No staples yet" });

    await user.type(screen.getByRole("searchbox", { name: "Search ingredients" }), "   ");

    expect(screen.getByRole("heading", { name: "No staples yet" })).toBeInTheDocument();
  });

  it("links each out of stock staple to its ingredient's page", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice", false)) });
    renderApp("/ingredients");

    expect(await screen.findByRole("link", { name: "rice" })).toHaveAttribute("href", "/ingredients/rice");
  });

  it("adds a staple in stock, then clears the box for the next one", async () => {
    const backend = mockBackend({
      "GET /api/ingredients": ingredientList(),
      "POST /api/pantry": { id: 9, name: "olive oil", in_stock: true },
    });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("heading", { name: "No staples yet" });

    expect(within(card()).getByRole("heading", { name: "New staple" })).toBeInTheDocument();
    const box = screen.getByRole("textbox", { name: "Add a staple" });
    expect(box).toHaveAttribute("placeholder", "Add a staple");
    await user.type(box, "  olive oil  ");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(backend.requestsTo("POST /api/pantry")).toHaveLength(1));
    expect(backend.requestsTo("POST /api/pantry")[0].body).toEqual({ name: "olive oil", in_stock: true });
    expect(box).toHaveValue("");
    expect(backend.requestsTo("GET /api/ingredients")).toHaveLength(2);
  });

  it("names a new staple in a design-system text control, the height of Add beside it", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList() });
    renderApp("/ingredients");
    await screen.findByRole("heading", { name: "No staples yet" });
    expect(screen.getByRole("textbox", { name: "Add a staple" })).toHaveClass("text-control");
  });

  it("searches in a design-system text control", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList() });
    renderApp("/ingredients");
    await screen.findByRole("heading", { name: "No staples yet" });
    expect(screen.getByRole("searchbox", { name: "Search ingredients" })).toHaveClass("text-control");
  });

  it("does nothing when the name is blank", async () => {
    const backend = mockBackend({ "GET /api/ingredients": ingredientList() });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("heading", { name: "No staples yet" });

    await user.type(screen.getByLabelText("Add a staple"), "   ");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(backend.requestsTo("POST /api/pantry")).toHaveLength(0);
  });

  it("marks one out of stock with undo", async () => {
    const salt = staple("salt");
    const backend = stocking(staple("rice"), salt);
    const { user } = renderApp("/ingredients");

    await user.click(await screen.findByRole("button", { name: "salt: mark out of stock" }));

    const [put] = backend.requestsTo("PUT /api/pantry/:id");
    expect(put.path).toBe(`/api/pantry/${salt.staple!.id}`);
    expect(put.body).toEqual({ in_stock: false });
    // Moved at once, not after the save.
    expect(pills()).toEqual(["rice"]);
    expect(within(card()).getByRole("button", { name: "salt: in stock" })).toBeInTheDocument();
    expect(within(card()).getByRole("status")).toHaveTextContent("Marked salt out of stock.");
    // Undo says what it undoes, for focus lands on it.
    expect(within(card()).getByRole("button", { name: "Undo" })).toHaveAccessibleDescription(
      "Marked salt out of stock.",
    );

    await user.click(within(card()).getByRole("button", { name: "Undo" }));

    expect(backend.requestsTo("PUT /api/pantry/:id")[1].body).toEqual({ in_stock: true });
    expect(pills()).toEqual(["rice", "salt"]);
    expect(within(card()).getByRole("status")).toBeEmptyDOMElement();
    expect(within(card()).queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    await waitFor(() => expect(backend.requestsTo("GET /api/ingredients")).toHaveLength(3));
  });

  it("puts a staple back in stock", async () => {
    const backend = stocking(staple("rice", false));
    const { user } = renderApp("/ingredients");

    await user.click(await screen.findByRole("button", { name: "rice: in stock" }));

    expect(backend.requestsTo("PUT /api/pantry/:id")[0].body).toEqual({ in_stock: true });
    expect(pills()).toEqual(["rice"]);
    expect(within(card()).queryByRole("heading", { name: /Out of stock/ })).not.toBeInTheDocument();
    await waitFor(() => expect(backend.requestsTo("GET /api/ingredients")).toHaveLength(2));
  });

  it("replaces the Undo line with the next stock action", async () => {
    stocking(staple("rice", false), staple("pepper"), staple("salt"));
    const { user } = renderApp("/ingredients");

    await user.click(await screen.findByRole("button", { name: "salt: mark out of stock" }));
    await user.click(screen.getByRole("button", { name: "pepper: mark out of stock" }));
    expect(within(card()).getAllByRole("status")).toHaveLength(1);
    expect(within(card()).getByRole("status")).toHaveTextContent("Marked pepper out of stock.");

    await user.click(screen.getByRole("button", { name: "rice: in stock" }));
    expect(within(card()).getByRole("status")).toBeEmptyDOMElement();
  });

  it("keeps the live line in the card before there is anything to say, so the first one is announced", async () => {
    stocking(staple("salt"));
    const { user } = renderApp("/ingredients");
    await screen.findByRole("region", { name: "Staples" });
    const status = within(card()).getByRole("status");
    expect(status).toBeEmptyDOMElement();

    await user.click(screen.getByRole("button", { name: "salt: mark out of stock" }));

    // The same element, its text changed.
    expect(within(card()).getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("Marked salt out of stock.");
  });

  it("keeps the newer Undo line when an earlier change is refused later", async () => {
    const salt = staple("salt");
    const pepper = staple("pepper");
    let refuseSalt: () => void = () => {};
    mockBackend({
      "GET /api/ingredients": ingredientList(pepper, salt),
      "PUT /api/pantry/:id": (req: { path: string }) =>
        req.path.endsWith(`/${salt.staple!.id}`)
          ? new Promise((resolve) => {
              refuseSalt = () => resolve(new HttpError(502, "The server is having a moment."));
            })
          : new Promise(() => {}),
    });
    const { user } = renderApp("/ingredients");

    await user.click(await screen.findByRole("button", { name: "salt: mark out of stock" }));
    await user.click(screen.getByRole("button", { name: "pepper: mark out of stock" }));
    refuseSalt();
    await within(card()).findByRole("alert");

    expect(within(card()).getByRole("status")).toHaveTextContent("Marked pepper out of stock.");
    expect(within(card()).getByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(pills()).toEqual(["salt"]);
  });

  it("shows ten then the rest", async () => {
    const twelve = Array.from({ length: 12 }, (_, n) => staple(`spice ${String(n + 1).padStart(2, "0")}`));
    mockBackend({ "GET /api/ingredients": ingredientList(...twelve) });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("region", { name: "Staples" });

    expect(pills()).toHaveLength(10);
    await user.click(within(card()).getByRole("button", { name: "Show all 12" }));

    expect(pills()).toHaveLength(12);
    expect(within(card()).queryByRole("button", { name: /Show all/ })).not.toBeInTheDocument();
    // The button is gone, so focus goes on to the first pill it brought in.
    expect(screen.getByRole("button", { name: "spice 11: mark out of stock" })).toHaveFocus();
  });

  it("puts a pill back when the server refuses, says why in the card, and keeps focus on it", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("rice"), staple("salt")),
      "PUT /api/pantry/:id": new HttpError(500, "Database is down"),
    });
    const { user } = renderApp("/ingredients");

    (await screen.findByRole("button", { name: "salt: mark out of stock" })).focus();
    await user.keyboard("{Enter}");

    const alert = await within(card()).findByRole("alert");
    expect(alert).toHaveTextContent("Database is down");
    expect(pills()).toEqual(["rice", "salt"]);
    expect(within(card()).getByRole("status")).toBeEmptyDOMElement();
    expect(screen.getByRole("button", { name: "salt: mark out of stock" })).toHaveFocus();
  });

  it("puts an out of stock row back when the server refuses, and keeps focus on its In stock", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("rice", false), staple("salt", false)),
      "PUT /api/pantry/:id": new HttpError(502, "The server is having a moment."),
    });
    const { user } = renderApp("/ingredients");

    (await screen.findByRole("button", { name: "rice: in stock" })).focus();
    await user.keyboard("{Enter}");
    await within(card()).findByRole("alert");

    expect(within(card()).getByRole("list", { name: "Out of stock, on the list 2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "rice: in stock" })).toHaveFocus();
  });

  it("reports a failed load instead of claiming there are no staples", async () => {
    mockBackend({ "GET /api/ingredients": new HttpError(500, "Database is down") });
    renderApp("/ingredients");

    expect(
      await screen.findByRole("heading", { name: /Couldn't load your ingredients/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText("No staples yet")).not.toBeInTheDocument();
  });

  it("explains why a staple could not be added, keeping what was typed", async () => {
    // "Eggs" is the ingredient the "Egg" staple already is, so the server
    // refuses it by name rather than adding a row the list would hide.
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("Egg")),
      "POST /api/pantry": new HttpError(409, "Egg is already a staple."),
    });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("button", { name: "Egg: mark out of stock" });

    await user.type(screen.getByLabelText("Add a staple"), "Eggs");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await within(card()).findByText("Egg is already a staple.")).toBeInTheDocument();
    expect(screen.getByLabelText("Add a staple")).toHaveValue("Eggs");
  });

  it("retries a failed load", async () => {
    let attempt = 0;
    const backend = mockBackend({
      "GET /api/ingredients": () =>
        ++attempt === 1 ? new HttpError(503, "Server is restarting") : ingredientList(staple("rice")),
    });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("heading", { name: /Couldn't load your ingredients/ });

    await user.click(screen.getByRole("button", { name: /try again/i }));

    expect(await screen.findByRole("button", { name: "rice: mark out of stock" })).toBeInTheDocument();
    expect(backend.requestsTo("GET /api/ingredients")).toHaveLength(2);
  });

  it("keeps the staples on screen when a refresh fails", async () => {
    let attempt = 0;
    mockBackend({
      "GET /api/ingredients": () =>
        ++attempt === 1 ? ingredientList(staple("rice")) : new HttpError(503, "Server is restarting"),
      "PUT /api/pantry/:id": undefined,
    });
    const { user } = renderApp("/ingredients");

    await user.click(await screen.findByRole("button", { name: "rice: mark out of stock" }));

    expect(await screen.findByText(/Showing the last version that loaded/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "rice" })).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't load your ingredients/)).not.toBeInTheDocument();
  });

  it("moves focus to the next row's In stock, then to the In stock heading when none is left", async () => {
    stocking(staple("rice", false), staple("salt", false));
    const { user } = renderApp("/ingredients");

    (await screen.findByRole("button", { name: "rice: in stock" })).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "salt: in stock" })).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(within(card()).getByRole("heading", { name: "In stock 2" })).toHaveFocus();
  });

  it("moves focus to Undo after a pill, and back to the pill after Undo", async () => {
    stocking(staple("rice"), staple("salt"));
    const { user } = renderApp("/ingredients");

    (await screen.findByRole("button", { name: "salt: mark out of stock" })).focus();
    await user.keyboard("{Enter}");
    expect(within(card()).getByRole("button", { name: "Undo" })).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "salt: mark out of stock" })).toHaveFocus();
  });

  it("moves focus to Undo after a clicked pill without scrolling the page", async () => {
    stocking(staple("rice"), staple("salt"));
    const { user } = renderApp("/ingredients");
    const tapped = await screen.findByRole("button", { name: "salt: mark out of stock" });
    const focus = vi.spyOn(HTMLElement.prototype, "focus");

    await user.click(tapped);

    expect(within(card()).getByRole("button", { name: "Undo" })).toHaveFocus();
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  });

  it("leaves focus where the person put it when the server refuses later", async () => {
    let refuse: () => void = () => {};
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("rice")),
      "PUT /api/pantry/:id": () =>
        new Promise((resolve) => {
          refuse = () => resolve(new HttpError(502, "The server is having a moment."));
        }),
    });
    const { user } = renderApp("/ingredients");
    (await screen.findByRole("button", { name: "rice: mark out of stock" })).focus();
    await user.keyboard("{Enter}");

    // A tap on the page's background, away from Undo, before the server answers.
    act(() => (document.activeElement as HTMLElement).blur());
    refuse();
    await screen.findByRole("alert");

    expect(screen.getByRole("button", { name: "rice: mark out of stock" })).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("reports a failed stock change in the Staples card, and clears it when the next action starts", async () => {
    let added: () => void = () => {};
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("rice")),
      "PUT /api/pantry/:id": new HttpError(502, "The server is having a moment."),
      "POST /api/pantry": () =>
        new Promise((resolve) => {
          added = () => resolve({ id: 9, name: "flour", in_stock: true });
        }),
    });
    const { user } = renderApp("/ingredients");
    await user.click(await screen.findByRole("button", { name: "rice: mark out of stock" }));

    const alert = await within(card()).findByRole("alert");
    expect(alert).toHaveTextContent("The server is having a moment.");
    // Under the card's heading, above what it is about.
    const form = screen.getByRole("textbox", { name: "Add a staple" }).closest("form")!;
    expect(form.compareDocumentPosition(alert)).toBe(Node.DOCUMENT_POSITION_PRECEDING);
    const heading = within(card()).getByRole("heading", { name: "Staples" });
    expect(heading.compareDocumentPosition(alert)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    await user.type(screen.getByRole("textbox", { name: "Add a staple" }), "flour");
    await user.click(screen.getByRole("button", { name: "Add" }));

    // Gone once the add starts, before the server has answered it.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    added();
  });

  it("focuses the Staples heading when a link asks for the staples", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
    renderApp("/ingredients?view=staples");

    await waitFor(() =>
      expect(within(card()).getByRole("heading", { name: "Staples" })).toHaveFocus(),
    );
  });

  it("is where the old pantry address goes", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
    renderApp("/pantry");

    expect(await screen.findByRole("heading", { name: "Ingredients" })).toBeInTheDocument();
  });
});

describe("IngredientsPage: Needs a look", () => {
  const noFood = (name: string, overrides: Partial<IngredientSummary> = {}) =>
    ingredientSummary({
      key: name.replace(/\s+/g, "-"),
      name,
      food: { status: "none", food: null },
      problems: ["no_food"],
      ...overrides,
    });
  const noMatch = (name: string, overrides: Partial<IngredientSummary> = {}) =>
    ingredientSummary({
      key: name.replace(/\s+/g, "-"),
      name,
      product: { status: "no_match", product: null },
      problems: ["no_match"],
      ...overrides,
    });
  const lookRows = () => within(screen.getByRole("region", { name: "Needs a look" })).getAllByRole("listitem");

  it("lists this week's problems first", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(
        noMatch("thai basil", { recipe_count: 4 }),
        noFood("burger seasoning", { recipe_count: 1, planned_recipes: ["Burger Bowls"] }),
      ),
    });
    renderApp("/ingredients");
    await screen.findByRole("link", { name: "burger seasoning" });

    const rows = lookRows();
    expect(within(rows[0]).getByRole("link", { name: "burger seasoning" })).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent("This week");
    expect(rows[0]).toHaveTextContent("No nutrition food, so Burger Bowls has no calories");
    expect(within(rows[1]).getByRole("link", { name: "thai basil" })).toBeInTheDocument();
    expect(rows[1]).not.toHaveTextContent("This week");
  });

  it("shows six then the rest", async () => {
    const eight = Array.from({ length: 8 }, (_, n) => noFood(`food ${n + 1}`));
    mockBackend({ "GET /api/ingredients": ingredientList(...eight) });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("link", { name: "food 1" });
    expect(lookRows()).toHaveLength(6);

    await user.click(screen.getByRole("button", { name: "Show 2 more" }));

    expect(lookRows()).toHaveLength(8);
    expect(screen.queryByRole("button", { name: /more/ })).not.toBeInTheDocument();
    // The button is gone, so focus goes on to the first row it brought in.
    expect(screen.getByRole("link", { name: "food 7" })).toHaveFocus();
  });

  it("filters by problem", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(noMatch("dark soy sauce"), noFood("burger seasoning")),
    });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("link", { name: "burger seasoning" });
    expect(lookRows()).toHaveLength(2);

    const show = screen.getByRole("group", { name: "Show" });
    expect(within(show).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "All 2",
      "No Kroger product 1",
      "No nutrition food 1",
    ]);
    await user.click(within(show).getByRole("button", { name: "No nutrition food 1" }));

    expect(lookRows()).toHaveLength(1);
    expect(screen.getByRole("link", { name: "burger seasoning" })).toBeInTheDocument();
  });

  it("goes back to All for good once a filter's problems are fixed", async () => {
    // Each staple added reloads the list: the first reload has the food
    // picked, the second brings a food problem back.
    let load = 0;
    mockBackend({
      "GET /api/ingredients": () =>
        ++load === 2
          ? ingredientList(noMatch("dark soy sauce"))
          : ingredientList(noMatch("dark soy sauce"), noFood("burger seasoning")),
      "POST /api/pantry": { id: 9, name: "salt", in_stock: true },
    });
    const { user } = renderApp("/ingredients");
    const show = await screen.findByRole("group", { name: "Show" });
    await user.click(within(show).getByRole("button", { name: "No nutrition food 1" }));
    expect(lookRows()).toHaveLength(1);

    const addStaple = async () => {
      await user.type(screen.getByRole("textbox", { name: "Add a staple" }), "salt");
      await user.click(screen.getByRole("button", { name: "Add" }));
    };
    await addStaple();
    await waitFor(() => expect(screen.queryByRole("link", { name: "burger seasoning" })).not.toBeInTheDocument());
    expect(lookRows()).toHaveLength(1);
    await addStaple();

    await screen.findByRole("link", { name: "burger seasoning" });
    expect(lookRows()).toHaveLength(2);
    expect(within(screen.getByRole("group", { name: "Show" })).getByRole("button", { name: "All 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("starts each filter at its first six", async () => {
    const eight = Array.from({ length: 8 }, (_, n) =>
      noFood(`food ${n + 1}`, { problems: ["no_food", "fix_line"] }),
    );
    mockBackend({ "GET /api/ingredients": ingredientList(...eight) });
    const { user } = renderApp("/ingredients");
    await user.click(await screen.findByRole("button", { name: "Show 2 more" }));
    expect(lookRows()).toHaveLength(8);

    await user.click(within(screen.getByRole("group", { name: "Show" })).getByRole("button", { name: "Line to fix 8" }));

    expect(lookRows()).toHaveLength(6);
    expect(screen.getByRole("button", { name: "Show 2 more" })).toBeInTheDocument();
  });

  it("hides a filter with nothing in it", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(noMatch("dark soy sauce"), noFood("burger seasoning")),
    });
    renderApp("/ingredients");
    const show = await screen.findByRole("group", { name: "Show" });

    expect(within(show).queryByRole("button", { name: /Line to fix/ })).not.toBeInTheDocument();
  });

  it("links the fix with where it came from", async () => {
    function StateProbe() {
      return <output data-testid="state">{JSON.stringify(useLocation().state)}</output>;
    }
    mockBackend({
      "GET /api/ingredients": ingredientList(noMatch("dark soy sauce")),
      "GET /api/ingredients/:key": ingredientDetail({ key: "dark-soy-sauce", name: "dark soy sauce" }),
    });
    const { user } = renderInRouter(
      <>
        <App />
        <StateProbe />
      </>,
      "/ingredients",
    );

    const fix = await screen.findByRole("link", { name: "Find a product for dark soy sauce" });
    expect(fix).toHaveAttribute("href", "/ingredients/dark-soy-sauce");
    expect(fix).toHaveTextContent(/^Find a product$/);
    expect(screen.getByRole("link", { name: "dark soy sauce" })).toHaveAttribute(
      "href",
      "/ingredients/dark-soy-sauce",
    );
    await user.click(fix);

    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent('{"from":"look"}'));
  });

  it("sends the name's link with where it came from too", async () => {
    function StateProbe() {
      return <output data-testid="state">{JSON.stringify(useLocation().state)}</output>;
    }
    mockBackend({
      "GET /api/ingredients": ingredientList(noMatch("dark soy sauce")),
      "GET /api/ingredients/:key": ingredientDetail({ key: "dark-soy-sauce", name: "dark soy sauce" }),
    });
    const { user } = renderInRouter(
      <>
        <App />
        <StateProbe />
      </>,
      "/ingredients",
    );

    await user.click(await screen.findByRole("link", { name: "dark soy sauce" }));

    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent('{"from":"look"}'));
  });

  it("Needs a look counts merges apart", async () => {
    const cumin = ingredientSummary({ key: "cumin", name: "cumin", problems: ["merge"] });
    mockBackend({ "GET /api/ingredients": { ingredients: [cumin], suggestions: [mergeSuggestion()] } });
    renderApp("/ingredients");

    expect(await screen.findByRole("heading", { name: "Needs a look 0" })).toBeInTheDocument();
    const look = screen.getByRole("region", { name: "Needs a look" });
    expect(within(look).getByRole("heading", { name: "Nothing needs a look" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Might be the same 1" })).toBeInTheDocument();
  });

  it("says what is wrong with a row whose store has no products at all", async () => {
    // Review Focus 1: no Kroger store set, so no product anywhere; only a food is missing.
    mockBackend({
      "GET /api/ingredients": ingredientList(
        noFood("burger seasoning", { recipe_count: 2 }),
        ingredientSummary({ key: "rice", name: "rice" }),
      ),
    });
    renderApp("/ingredients");
    const show = await screen.findByRole("group", { name: "Show" });

    expect(within(show).queryByRole("button", { name: /No Kroger product/ })).not.toBeInTheDocument();
    expect(lookRows()).toHaveLength(1);
    expect(lookRows()[0]).toHaveTextContent("No nutrition food, so 2 recipes have no calories");
    expect(screen.getByRole("link", { name: "Pick a food for burger seasoning" })).toBeInTheDocument();
  });

  it("keeps a long name's link and its fix in its row", async () => {
    // Review Focus 2: how it lays out is the browser pass's to check.
    const long = "a".repeat(30) + " " + "b".repeat(29);
    mockBackend({ "GET /api/ingredients": ingredientList(noFood(long)) });
    renderApp("/ingredients");
    await screen.findByRole("link", { name: long });

    const [row] = lookRows();
    expect(within(row).getByRole("link", { name: long })).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: `Pick a food for ${long}` })).toBeInTheDocument();
  });

  it("says nothing needs a look, with no suggestions card, when nothing does", async () => {
    // Review Focus 5.
    mockBackend({ "GET /api/ingredients": ingredientList() });
    renderApp("/ingredients");

    const look = await screen.findByRole("region", { name: "Needs a look" });
    expect(within(look).getByRole("heading", { name: "Nothing needs a look" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Might be the same" })).not.toBeInTheDocument();
    expect(within(look).queryByRole("group", { name: "Show" })).not.toBeInTheDocument();
  });

  describe("this week", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 11, 15));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("asks for the ingredients with this week's meals, Monday to Sunday", async () => {
      const backend = mockBackend({ "GET /api/ingredients": ingredientList() });
      renderApp("/ingredients");
      await screen.findByRole("region", { name: "Needs a look" });

      const [request] = backend.requestsTo("GET /api/ingredients");
      expect(Object.fromEntries(request.searchParams)).toEqual({ start: "2026-12-14", end: "2026-12-20" });
    });
  });
});

describe("IngredientsPage: search and every ingredient", () => {
  const cumin = ingredientSummary({
    key: "cumin",
    name: "cumin",
    also_called: ["ground cumin"],
    recipe_count: 2,
    product: { status: "picked", product: itemPrice({ description: "McCormick Ground Cumin", regular: 3.49 }) },
  });
  const fries = ingredientSummary({
    key: "22-ounce-bag-frozen-waffle-fry",
    name: "22-ounce bag frozen waffle fries",
    product: { status: "no_match", product: null },
    food: { status: "none", food: null },
    problems: ["no_match", "no_food", "fix_line"],
  });

  it("counts every ingredient in the search box", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(cumin, fries, staple("rice")) });
    renderApp("/ingredients");

    expect(await screen.findByRole("searchbox", { name: "Search ingredients" })).toHaveAttribute(
      "placeholder",
      "Search all 3 ingredients",
    );
  });

  it("search replaces the sections", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(ingredientSummary(), fries, staple("rice")),
    });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("region", { name: "Needs a look" });

    await user.type(screen.getByRole("searchbox", { name: "Search ingredients" }), "oli");

    const results = screen.getByRole("region", { name: "Results" });
    expect(within(results).getAllByRole("listitem")).toHaveLength(1);
    expect(within(results).getByRole("link", { name: /olive oil/ })).toHaveAttribute(
      "href",
      "/ingredients/olive-oil",
    );
    expect(screen.queryByRole("region", { name: "Needs a look" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Add a staple" })).not.toBeInTheDocument();

    await user.clear(screen.getByRole("searchbox", { name: "Search ingredients" }));
    expect(screen.queryByRole("region", { name: "Results" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Needs a look" })).toBeInTheDocument();
  });

  it("searches by any name merged in, and says when nothing matches", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(cumin, fries) });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("region", { name: "Needs a look" });

    await user.type(screen.getByLabelText("Search ingredients"), "ground");
    const results = screen.getByRole("region", { name: "Results" });
    expect(within(results).getByRole("link", { name: /cumin/ })).toHaveTextContent(
      "2 recipes · McCormick Ground Cumin $3.49 · counted",
    );
    expect(screen.queryByRole("link", { name: /waffle fries/ })).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText("Search ingredients"));
    await user.type(screen.getByLabelText("Search ingredients"), "saffron");
    expect(screen.getByText("No ingredients match “saffron”.")).toBeInTheDocument();
    expect(screen.queryByText("Nothing needs a look")).not.toBeInTheDocument();
  });

  it("Show all lists every ingredient", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(cumin, fries, staple("rice")) });
    const { user } = renderApp("/ingredients");
    const toggle = await screen.findByRole("button", { name: "Show all 3 ingredients" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: "All ingredients" })).not.toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    // It says what a press does now: the list is open.
    expect(toggle).toHaveAccessibleName("Hide all ingredients");
    const card = screen.getByRole("region", { name: "All ingredients" });
    expect(within(card).getAllByRole("listitem")).toHaveLength(3);
    for (const name of ["cumin", "22-ounce bag frozen waffle fries", "rice"]) {
      expect(within(card).getByRole("link", { name: new RegExp(name) })).toBeInTheDocument();
    }

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAccessibleName("Show all 3 ingredients");
    expect(screen.queryByRole("region", { name: "All ingredients" })).not.toBeInTheDocument();
  });

  it.each([
    ["look", "Needs a look"],
    ["all", "All ingredients"],
    ["staples", "Staples"],
  ])("a view link focuses its section: ?view=%s", async (view, heading) => {
    mockBackend({ "GET /api/ingredients": ingredientList(cumin, fries, staple("rice")) });
    renderApp(`/ingredients?view=${view}`);

    const named = new RegExp(`^${heading}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: named })).toHaveFocus());
    if (view === "all") expect(screen.getByRole("region", { name: "All ingredients" })).toBeInTheDocument();
  });

  it("no longer remembers a view on this device", async () => {
    localStorage.setItem("ingredients-view", "all");
    mockBackend({ "GET /api/ingredients": ingredientList(cumin) });
    renderApp("/ingredients");

    await screen.findByRole("region", { name: "Needs a look" });
    expect(screen.queryByRole("region", { name: "All ingredients" })).not.toBeInTheDocument();
  });

  it("names each problem in its own badge", async () => {
    const dup = ingredientSummary({
      key: "cumin",
      name: "cumin",
      product: { status: "no_match", product: null },
      problems: ["no_match", "merge"],
    });
    mockBackend({ "GET /api/ingredients": ingredientList(dup) });
    renderApp("/ingredients?view=all");

    const card = await screen.findByRole("region", { name: "All ingredients" });
    const row = within(card).getByRole("link", { name: /cumin/ });
    // Each its own element: the old tags ran together as one line of amber text.
    expect(within(row).getByText("no match")).toBeInTheDocument();
    expect(within(row).getByText("might be a duplicate")).toBeInTheDocument();
    expect(within(row).getByText("no match")).not.toBe(within(row).getByText("might be a duplicate"));
  });

  it("names each row by its ingredient, with the rest as its description", async () => {
    const noted = ingredientSummary({
      key: "cumin",
      name: "cumin",
      note: "Toast it first.",
      product: { status: "no_match", product: null },
      problems: ["no_match", "merge"],
    });
    mockBackend({ "GET /api/ingredients": ingredientList(noted) });
    renderApp("/ingredients?view=all");

    const card = await screen.findByRole("region", { name: "All ingredients" });
    const row = within(card).getByRole("link");
    // Spoken once each: the whole row's text as its name read "no match" twice.
    expect(row).toHaveAccessibleName("cumin Has a note");
    expect(row).toHaveAccessibleDescription(`${summaryLine(noted)} no match might be a duplicate`);
  });

});

describe("IngredientsPage: suggested merges", () => {
  const cumin = ingredientSummary({ key: "cumin", name: "cumin", problems: ["merge"], recipe_count: 3 });
  const ground = ingredientSummary({ key: "ground-cumin", name: "ground cumin", problems: ["merge"], recipe_count: 2 });
  const suggestion = mergeSuggestion();

  it("lists them in their own card, counted, with what merging does", async () => {
    mockBackend({ "GET /api/ingredients": { ingredients: [cumin, ground], suggestions: [suggestion] } });
    renderApp("/ingredients");

    const group = await screen.findByRole("region", { name: "Might be the same" });
    expect(within(group).getByRole("heading", { name: "Might be the same 1" })).toBeInTheDocument();
    expect(
      within(group).getByText(
        "Merging makes them one ingredient with one product and one food. You can unmerge from the ingredient page.",
      ),
    ).toBeInTheDocument();
    const [row] = within(group).getAllByRole("listitem");
    // The board's question, with how many recipes the merge would touch.
    expect(within(row).getByText("might be").parentElement).toHaveTextContent(/^ground cumin might be cumin$/);
    expect(within(row).getByText("5 recipes")).toBeInTheDocument();
  });

  it("turns one down, and asks the server never to offer it again", async () => {
    const backend = mockBackend({
      "GET /api/ingredients": { ingredients: [cumin, ground], suggestions: [suggestion] },
      "POST /api/ingredients/suggestions/dismiss": undefined,
    });
    const { user } = renderApp("/ingredients?view=look");
    await screen.findByRole("region", { name: "Might be the same" });

    await user.click(screen.getByRole("button", { name: "Not the same" }));

    await waitFor(() =>
      expect(backend.requestsTo("POST /api/ingredients/suggestions/dismiss")[0].body).toEqual({
        key_a: "ground-cumin",
        key_b: "cumin",
      }),
    );
    expect(backend.requestsTo("GET /api/ingredients")).toHaveLength(2);
  });

  it("clears a refused \"Not the same\" once a staple is marked out of stock", async () => {
    mockBackend({
      "GET /api/ingredients": { ingredients: [cumin, ground, staple("rice")], suggestions: [suggestion] },
      "POST /api/ingredients/suggestions/dismiss": new HttpError(502, "The server is having a moment."),
      "PUT /api/pantry/:id": () => new Promise(() => {}),
    });
    const { user } = renderApp("/ingredients?view=look");
    await screen.findByRole("region", { name: "Might be the same" });
    await user.click(screen.getByRole("button", { name: "Not the same" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "rice: mark out of stock" }));

    expect(screen.getByRole("region", { name: "Might be the same" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps keyboard focus in the suggestions when one is turned down", async () => {
    const seed = mergeSuggestion({ from_key: "cumin-seed", from_name: "cumin seed" });
    let offered = [suggestion, seed];
    mockBackend({
      "GET /api/ingredients": () => ({ ingredients: [cumin, ground], suggestions: offered }),
      "POST /api/ingredients/suggestions/dismiss": () => {
        offered = [seed];
        return undefined;
      },
    });
    const { user } = renderApp("/ingredients?view=look");
    const group = await screen.findByRole("region", { name: "Might be the same" });

    within(group).getAllByRole("button", { name: "Not the same" })[0].focus();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(within(group).getAllByRole("listitem")).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Not the same" })).toHaveFocus();
  });

  it("moves focus to the suggestion before when the last one in the list is turned down", async () => {
    const seed = mergeSuggestion({ from_key: "cumin-seed", from_name: "cumin seed" });
    let offered = [suggestion, seed];
    mockBackend({
      "GET /api/ingredients": () => ({ ingredients: [cumin, ground], suggestions: offered }),
      "POST /api/ingredients/suggestions/dismiss": () => {
        offered = [suggestion];
        return undefined;
      },
    });
    const { user } = renderApp("/ingredients?view=look");
    const group = await screen.findByRole("region", { name: "Might be the same" });

    within(group).getAllByRole("button", { name: "Not the same" })[1].focus();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(within(group).getAllByRole("listitem")).toHaveLength(1));
    expect(within(group).getByRole("listitem")).toHaveTextContent("ground cumin might be cumin");
    expect(screen.getByRole("button", { name: "Not the same" })).toHaveFocus();
  });

  it("moves focus to the Needs a look heading when the last suggestion is turned down", async () => {
    let offered = [suggestion];
    mockBackend({
      "GET /api/ingredients": () => ({ ingredients: [cumin, ground], suggestions: offered }),
      "POST /api/ingredients/suggestions/dismiss": () => {
        offered = [];
        return undefined;
      },
    });
    const { user } = renderApp("/ingredients?view=look");
    await screen.findByRole("region", { name: "Might be the same" });

    screen.getByRole("button", { name: "Not the same" }).focus();
    await user.keyboard("{Enter}");

    await screen.findByRole("heading", { name: "Nothing needs a look" });
    expect(screen.queryByRole("region", { name: "Might be the same" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Needs a look 0" })).toHaveFocus();
  });

  it("reports a merge that could not be turned down in its card", async () => {
    mockBackend({
      "GET /api/ingredients": { ingredients: [cumin, ground], suggestions: [suggestion] },
      "POST /api/ingredients/suggestions/dismiss": new HttpError(502, "The server is having a moment."),
    });
    const { user } = renderApp("/ingredients?view=look");
    const group = await screen.findByRole("region", { name: "Might be the same" });

    await user.click(screen.getByRole("button", { name: "Not the same" }));

    const alert = await within(group).findByRole("alert");
    expect(alert).toHaveTextContent("The server is having a moment.");
    // First in the card's column, before the questions it is about.
    expect(alert.compareDocumentPosition(within(group).getByRole("list"))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("merges one through the ingredient's page", async () => {
    mockBackend({ "GET /api/ingredients": { ingredients: [cumin, ground], suggestions: [suggestion] } });
    renderApp("/ingredients?view=look");
    await screen.findByRole("region", { name: "Might be the same" });

    expect(screen.getByRole("link", { name: "Merge" })).toHaveAttribute(
      "href",
      "/ingredients/ground-cumin?merge=cumin",
    );
  });
});

describe("IngredientsPage: Needs a look, by recipe", () => {
  const fries = ingredientSummary({
    key: "waffle-fries",
    name: "waffle fries",
    product: { status: "no_match", product: null },
    problems: ["no_match"],
  });
  const curry = recipeSummary({ id: 7, title: "Weeknight chicken curry" });
  const bread = recipeSummary({ id: 8, title: "Banana bread" });
  const attention = [
    {
      recipe: curry,
      issues: [
        { ingredient_id: 21, name: "paprica", issue: "no_match", affects: ["price"] },
        { ingredient_id: 22, name: "can black beans", issue: "unweighable", affects: ["nutrition"] },
      ],
      no_servings: false,
    },
    {
      recipe: bread,
      issues: [{ ingredient_id: 31, name: "ripe bananas", issue: "no_food", affects: ["nutrition"] }],
      no_servings: false,
    },
  ];

  function lookBackend(entries: unknown = attention) {
    return mockBackend({
      "GET /api/ingredients": ingredientList(fries),
      "GET /api/recipes/attention": entries,
    });
  }

  it("lists what needs a look by recipe, each line linking to its fix", async () => {
    lookBackend();
    const { user } = renderApp("/ingredients?view=look");
    await screen.findByRole("link", { name: "waffle fries" });

    const groupBy = screen.getByRole("group", { name: "Group by" });
    await user.click(within(groupBy).getByRole("button", { name: "By recipe" }));

    const entry = await screen.findByRole("article", { name: "Weeknight chicken curry" });
    expect(within(entry).getByRole("link", { name: "Weeknight chicken curry" })).toHaveAttribute(
      "href",
      "/recipes/7",
    );
    expect(within(entry).getByText("1 for nutrition · 1 for price")).toBeInTheDocument();
    expect(within(entry).getByRole("link", { name: "paprica" })).toHaveAttribute(
      "href",
      "/recipes/7?ingredient=21",
    );
    expect(within(entry).getByRole("link", { name: "can black beans" })).toHaveAttribute(
      "href",
      "/recipes/7?nutrition=22",
    );
    expect(screen.queryByRole("link", { name: "waffle fries" })).not.toBeInTheDocument();
    // The filter is the ingredient grouping's.
    expect(screen.queryByRole("group", { name: "Show" })).not.toBeInTheDocument();
    const look = screen.getByRole("region", { name: "Needs a look" });
    expect(within(look).getByRole("article", { name: "Banana bread" })).toBeInTheDocument();
  });

  it("remembers By recipe on this device", async () => {
    lookBackend();
    const { user } = renderApp("/ingredients?view=look");
    await screen.findByRole("link", { name: "waffle fries" });
    expect(localStorage.getItem("ingredients-look-by")).toBe("ingredient");

    await user.click(screen.getByRole("button", { name: "By recipe" }));
    expect(localStorage.getItem("ingredients-look-by")).toBe("recipe");
  });

  it("opens on By recipe when this device left it there", async () => {
    localStorage.setItem("ingredients-look-by", "recipe");
    lookBackend();
    renderApp("/ingredients?view=look");

    expect(await screen.findByRole("link", { name: "Banana bread" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "By recipe" })).toHaveAttribute("aria-pressed", "true");
  });

  it("says nothing needs a look when no recipe has a problem", async () => {
    localStorage.setItem("ingredients-look-by", "recipe");
    lookBackend([]);
    renderApp("/ingredients?view=look");

    expect(
      await screen.findByRole("heading", { name: "Nothing needs a look" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Every recipe's lines read right.")).toBeInTheDocument();
  });

  it("searches the recipes by title or a line's name, in place", async () => {
    localStorage.setItem("ingredients-look-by", "recipe");
    lookBackend();
    const { user } = renderApp("/ingredients?view=look");
    await screen.findByRole("article", { name: "Banana bread" });
    // Named for what it searches in this grouping.
    const box = screen.getByRole("searchbox", { name: "Search recipes" });
    expect(box).toHaveAttribute("placeholder", "Search recipes");

    await user.type(box, "curry");
    const look = screen.getByRole("region", { name: "Needs a look" });
    expect(within(look).getByRole("article", { name: "Weeknight chicken curry" })).toBeInTheDocument();
    expect(within(look).queryByRole("article", { name: "Banana bread" })).not.toBeInTheDocument();
    // The recipes are what is searched, so the ingredients' results stay away.
    expect(screen.queryByRole("region", { name: "Results" })).not.toBeInTheDocument();

    await user.clear(box);
    await user.type(box, "bananas");
    expect(within(look).getByRole("article", { name: "Banana bread" })).toBeInTheDocument();
    expect(within(look).queryByRole("article", { name: "Weeknight chicken curry" })).not.toBeInTheDocument();

    await user.clear(box);
    await user.type(box, "saffron");
    expect(within(look).getByText("No recipes match “saffron”.")).toBeInTheDocument();
    expect(within(look).queryByRole("article")).not.toBeInTheDocument();
  });

  /*
   * What each entry says, moved here with the list from the Recipes page's
   * Needs a look fold.
   */
  describe("an entry", () => {
    const AVOCADO = {
      ingredient_id: 9,
      name: "Optional: 1 diced ripe avocado",
      issue: "amount_in_name",
      affects: ["price", "nutrition"],
    };
    const PAPRICA_UNMATCHED = {
      ingredient_id: 10,
      name: "paprica",
      issue: "no_match",
      affects: ["price"],
    };
    const PAPRICA_NO_FOOD = {
      ingredient_id: 10,
      name: "paprica",
      issue: "no_food",
      affects: ["nutrition"],
    };
    const BEANS = {
      ingredient_id: 11,
      name: "can black beans",
      issue: "unweighable",
      affects: ["nutrition"],
    };

    /** The by-recipe list's entry for one recipe. */
    function entryFor(title: string): Promise<HTMLElement> {
      return screen.findByRole("article", { name: title });
    }

    function openOn(entries: unknown, routes: Record<string, unknown> = {}) {
      localStorage.setItem("ingredients-look-by", "recipe");
      mockBackend({
        "GET /api/ingredients": ingredientList(fries),
        "GET /api/recipes/attention": entries,
        ...routes,
      });
      return renderApp("/ingredients?view=look");
    }

    /**
     * An entry as it reads: each list of lines under what they hold up, and
     * each line's row and reason, in order.
     */
    function groups(entry: HTMLElement): [string, string[][]][] {
      return within(entry)
        .getAllByRole("list")
        .map((ul) => [
          // The heading that names the list, for a screen reader as for the eye.
          document.getElementById(ul.getAttribute("aria-labelledby")!)?.textContent ?? "",
          within(ul)
            .getAllByRole("listitem")
            .map((li) => [
              within(li).getByRole("link").textContent ?? "",
              li.lastElementChild?.textContent ?? "",
            ]),
        ]);
    }

    it("says what each row holds up, and sums it up for the recipe", async () => {
      openOn([{ recipe: bread, issues: [AVOCADO, PAPRICA_UNMATCHED, BEANS], no_servings: false }]);

      const entry = await entryFor("Banana bread");

      expect(within(entry).getByRole("link", { name: "Banana bread" })).toHaveAttribute(
        "href",
        "/recipes/8",
      );
      expect(within(entry).getByText("2 for nutrition · 2 for price")).toBeInTheDocument();
      expect(groups(entry)).toEqual([
        ["Price and nutrition", [["Optional: 1 diced ripe avocado", "amount is in the name"]]],
        ["Nutrition", [["can black beans", "can't weigh the amount"]]],
        ["Price", [["paprica", "no match"]]],
      ]);
    });

    it("lists a row under each when price and nutrition are held up for their own reasons", async () => {
      openOn([{ recipe: bread, issues: [PAPRICA_UNMATCHED, PAPRICA_NO_FOOD], no_servings: false }]);

      const entry = await entryFor("Banana bread");

      expect(within(entry).getByText("1 for nutrition · 1 for price")).toBeInTheDocument();
      expect(groups(entry)).toEqual([
        ["Nutrition", [["paprica", "no food chosen"]]],
        ["Price", [["paprica", "no match"]]],
      ]);
    });

    it("links a price line to its row and a nutrition line to its place in the breakdown", async () => {
      openOn([
        { recipe: bread, issues: [AVOCADO, PAPRICA_UNMATCHED, PAPRICA_NO_FOOD], no_servings: false },
      ]);

      const entry = await entryFor("Banana bread");
      const link = (heading: string, name: string) =>
        within(within(entry).getByRole("list", { name: heading })).getByRole("link", { name });

      // A reason the recipe line has wrong is fixed on the line, whatever it
      // also holds up.
      expect(link("Price and nutrition", "Optional: 1 diced ripe avocado")).toHaveAttribute(
        "href",
        "/recipes/8?ingredient=9",
      );
      expect(link("Price", "paprica")).toHaveAttribute("href", "/recipes/8?ingredient=10");
      expect(link("Nutrition", "paprica")).toHaveAttribute("href", "/recipes/8?nutrition=10");
    });

    it("sends a recipe with no serving count to its edit form", async () => {
      openOn([{ recipe: bread, issues: [BEANS], no_servings: true }]);

      const entry = await entryFor("Banana bread");

      expect(within(entry).getByText("2 for nutrition")).toBeInTheDocument();
      expect(groups(entry)).toEqual([
        [
          "Nutrition",
          [
            ["Whole recipe", "no serving count"],
            ["can black beans", "can't weigh the amount"],
          ],
        ],
      ]);
      expect(within(entry).getByRole("link", { name: "Whole recipe" })).toHaveAttribute(
        "href",
        "/recipes/8/edit",
      );
    });

    it("says why each line is there, and what the recipe has held up, beside each link", async () => {
      openOn([{ recipe: bread, issues: [PAPRICA_UNMATCHED, PAPRICA_NO_FOOD], no_servings: false }]);

      const entry = await entryFor("Banana bread");
      const link = (heading: string, name: string) =>
        within(within(entry).getByRole("list", { name: heading })).getByRole("link", { name });

      expect(within(entry).getByRole("link", { name: "Banana bread" })).toHaveAccessibleDescription(
        "1 for nutrition\u00a0· 1 for price",
      );
      expect(link("Nutrition", "paprica")).toHaveAccessibleDescription("no food chosen");
      expect(link("Price", "paprica")).toHaveAccessibleDescription("no match");
    });

    it("sets the cards in a column of the Needs a look card", async () => {
      openOn([
        { recipe: bread, issues: [BEANS], no_servings: false },
        { recipe: recipeSummary({ id: 9, title: "Sheet-pan gnocchi" }), issues: [BEANS], no_servings: false },
      ]);

      const entry = await entryFor("Banana bread");
      const column = entry.parentElement!;
      expect(column).toHaveClass("flex", "flex-col", "gap-4");
      expect(screen.getByRole("region", { name: "Needs a look" })).toContainElement(column);
      expect(screen.getByRole("article", { name: "Sheet-pan gnocchi" }).parentElement).toBe(column);
    });

    it("sets the recipe's title apart from its lines as a quiet link", async () => {
      openOn([{ recipe: bread, issues: [BEANS], no_servings: false }]);

      const entry = await entryFor("Banana bread");
      expect(within(entry).getByRole("link", { name: "Banana bread" })).toHaveClass(
        "font-medium",
        "text-foreground",
        "no-underline",
        "hover:underline",
      );
    });

    it("splits every recipe's card at the same place, and stacks it on a phone", async () => {
      openOn([{ recipe: bread, issues: [BEANS], no_servings: false }]);

      const entry = await entryFor("Banana bread");
      expect(entry).toHaveClass("grid", "grid-cols-5", "phone:grid-cols-1");
      const title = within(entry).getByRole("link", { name: "Banana bread" }).parentElement!;
      expect(title).toHaveClass("col-span-2", "min-w-0", "phone:col-span-1");
      expect(title.nextElementSibling).toHaveClass("col-span-3", "min-w-0", "phone:col-span-1");
    });

    it("lets a long recipe title wrap inside its card", async () => {
      const longest = "The " + "Longest".repeat(6) + " Weeknight Chicken Curry";
      openOn([{ recipe: recipeSummary({ id: 9, title: longest }), issues: [BEANS], no_servings: false }]);

      const entry = await entryFor(longest);
      const title = within(entry).getByRole("link", { name: longest });
      expect(title).toHaveClass("wrap-anywhere");
      expect(title.parentElement).toHaveClass("min-w-0");
    });

    it("keeps each line's reason on one line, beside the line's name", async () => {
      openOn([{ recipe: bread, issues: [AVOCADO], no_servings: false }]);

      const entry = await entryFor("Banana bread");
      const row = within(within(entry).getByRole("list", { name: "Price and nutrition" })).getByRole("listitem");
      expect(within(row).getByRole("link")).toHaveClass("min-w-0", "wrap-anywhere");
      expect(row.lastElementChild).toHaveClass("shrink-0");
    });

    it("keeps each dot of the summary with the part before it", async () => {
      openOn([{ recipe: bread, issues: [AVOCADO], no_servings: false }]);

      const entry = await entryFor("Banana bread");
      expect(within(entry).getByText(/for nutrition/).textContent).toBe("1 for nutrition\u00a0· 1 for price");
    });

    it("lands a nutrition line on the breakdown, open at that ingredient", async () => {
      const cake = recipe({
        id: 8,
        title: "Banana bread",
        servings: 12,
        ingredients: [{ id: 10, name: "paprica", quantity: 1, unit: "tbsp" }],
      });
      const { user } = openOn([{ recipe: bread, issues: [PAPRICA_NO_FOOD], no_servings: false }], {
        "GET /api/recipes/:id/nutrition": {
          servings: 12,
          per_serving: null,
          counted: 0,
          total_lines: 1,
          lines: [
            {
              ingredient_id: 10,
              name: "paprica",
              key: "paprica",
              measured: true,
              skipped: false,
              food: null,
              hand_picked: false,
              grams: null,
              nutrients: null,
              issue: "no_food",
            },
          ],
        },
        "GET /api/recipes/:id": cake,
      });

      const entry = await entryFor("Banana bread");
      await user.click(within(entry).getByRole("link", { name: "paprica" }));

      const breakdown = await screen.findByRole("list", { name: "Nutrition breakdown" });
      const row = within(breakdown).getByText("paprica").closest("li")!;
      expect(breakdown.closest("details")).toHaveAttribute("open");
      expect(row).toHaveAttribute("aria-current", "true");
    });
  });
});
