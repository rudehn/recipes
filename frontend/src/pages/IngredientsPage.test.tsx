import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { summaryLine } from "../ingredients";
import { HttpError, mockBackend } from "../test/backend";
import {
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
  it("puts focus on the view it was sent to once, then forgets the request", async () => {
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

    await waitFor(() => expect(screen.getByRole("button", { name: /Staples/ })).toHaveFocus());
    // Cleared, so going back to this entry, or a reload, does not take focus again.
    expect(screen.getByTestId("state")).toHaveTextContent("null");
  });

  it("puts staples to restock first, then those in stock", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("coffee", false), staple("olive oil"), staple("rice", false)),
    });
    renderApp("/ingredients");

    expect(await screen.findByText("2 to restock")).toBeInTheDocument();
    const restock = screen.getByRole("region", { name: "To restock" });
    const stocked = screen.getByRole("region", { name: "In stock" });
    expect(within(restock).getAllByRole("link").map((l) => l.textContent)).toEqual(["coffee", "rice"]);
    expect(within(stocked).getAllByRole("link").map((l) => l.textContent)).toEqual(["olive oil"]);
  });

  it("says so when everything is stocked", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
    renderApp("/ingredients");

    expect(await screen.findByText("Fully stocked")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "To restock" })).not.toBeInTheDocument();
  });

  it("suggests what to add when there are no staples", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList() });
    renderApp("/ingredients");

    expect(await screen.findByRole("heading", { name: "No staples yet" })).toBeInTheDocument();
  });

  it("still suggests what to add when a search of only spaces is typed with no staples", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList() });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("heading", { name: "No staples yet" });

    await user.type(screen.getByRole("searchbox", { name: "Search ingredients" }), "   ");

    expect(screen.getByRole("heading", { name: "No staples yet" })).toBeInTheDocument();
  });

  it("links each staple to its ingredient's page", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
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

    const box = screen.getByLabelText("Add a staple");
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

  it("searches in a design-system text control, the height of the view switcher beside it", async () => {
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

  it("flips the stock switch immediately, then saves it", async () => {
    const rice = staple("rice");
    let confirmSave: () => void = () => {};
    const backend = mockBackend({
      "GET /api/ingredients": ingredientList(rice),
      "PUT /api/pantry/:id": () =>
        new Promise((resolve) => {
          confirmSave = () => resolve({ ...rice.staple, in_stock: false });
        }),
    });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("link", { name: "rice" });

    await user.click(screen.getByRole("switch", { name: "rice in stock" }));

    expect(screen.getByRole("switch", { name: "rice in stock" })).not.toBeChecked();
    // The row moves to the staples to restock at once, not after the save.
    expect(
      within(screen.getByRole("region", { name: "To restock" })).getByRole("link", { name: "rice" }),
    ).toBeInTheDocument();
    const [request] = backend.requestsTo("PUT /api/pantry/:id");
    expect(request.path).toBe(`/api/pantry/${rice.staple!.id}`);
    expect(request.body).toEqual({ in_stock: false });
    confirmSave();
    await waitFor(() => expect(backend.requestsTo("GET /api/ingredients")).toHaveLength(2));
  });

  it("puts the switch back when the server refuses", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("rice")),
      "PUT /api/pantry/:id": new HttpError(500, "Database is down"),
    });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("link", { name: "rice" });

    await user.click(screen.getByRole("switch", { name: "rice in stock" }));

    expect(await screen.findByText("Database is down")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "rice in stock" })).toBeChecked();
  });

  it("announces an action that did not go through", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("rice")),
      "PUT /api/pantry/:id": new HttpError(500, "Database is down"),
    });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("link", { name: "rice" });

    await user.click(screen.getByRole("switch", { name: "rice in stock" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Database is down");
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
    await screen.findByRole("link", { name: "Egg" });

    await user.type(screen.getByLabelText("Add a staple"), "Eggs");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("Egg is already a staple.")).toBeInTheDocument();
    expect(screen.getByLabelText("Add a staple")).toHaveValue("Eggs");
  });

  it("puts a staple back in stock", async () => {
    const rice = staple("rice", false);
    const backend = mockBackend({
      "GET /api/ingredients": ingredientList(rice),
      "PUT /api/pantry/:id": { ...rice.staple, in_stock: true },
    });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("link", { name: "rice" });

    expect(screen.getByRole("switch", { name: "rice in stock" })).not.toBeChecked();
    await user.click(screen.getByRole("switch", { name: "rice in stock" }));

    await waitFor(() =>
      expect(backend.requestsTo("PUT /api/pantry/:id")[0].body).toEqual({ in_stock: true }),
    );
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

    expect(await screen.findByRole("link", { name: "rice" })).toBeInTheDocument();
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
    await screen.findByRole("link", { name: "rice" });

    await user.click(screen.getByRole("switch", { name: "rice in stock" }));

    expect(await screen.findByText(/Showing the last version that loaded/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "rice" })).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't load your ingredients/)).not.toBeInTheDocument();
  });

  it("keeps keyboard focus on a staple's switch when it moves to the other group", async () => {
    // The server keeps what it is told, so the reload after the save agrees.
    let inStock = false;
    mockBackend({
      "GET /api/ingredients": () => ingredientList(staple("rice", inStock)),
      "PUT /api/pantry/:id": () => {
        inStock = true;
        return { id: 1, name: "rice", in_stock: true };
      },
    });
    const { user } = renderApp("/ingredients");

    (await screen.findByRole("switch", { name: "rice in stock" })).focus();
    await user.keyboard(" ");

    const moved = within(screen.getByRole("region", { name: "In stock" })).getByRole("switch", {
      name: "rice in stock",
    });
    expect(moved).toHaveFocus();
  });

  it("keeps keyboard focus on the switch when the server puts it back", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("rice", false)),
      "PUT /api/pantry/:id": new HttpError(502, "The server is having a moment."),
    });
    const { user } = renderApp("/ingredients");

    (await screen.findByRole("switch", { name: "rice in stock" })).focus();
    await user.keyboard(" ");
    await screen.findByRole("alert");

    const back = within(screen.getByRole("region", { name: "To restock" })).getByRole("switch", {
      name: "rice in stock",
    });
    expect(back).toHaveFocus();
  });

  it("leaves focus where the person put it when the server puts a switch back later", async () => {
    let refuse: () => void = () => {};
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("rice", false)),
      "PUT /api/pantry/:id": () =>
        new Promise((resolve) => {
          refuse = () => resolve(new HttpError(502, "The server is having a moment."));
        }),
    });
    const { user } = renderApp("/ingredients");
    (await screen.findByRole("switch", { name: "rice in stock" })).focus();
    await user.keyboard(" ");

    // A tap on the page's background, away from the switch, before the server answers.
    act(() => (document.activeElement as HTMLElement).blur());
    refuse();
    await screen.findByRole("alert");

    expect(screen.getByRole("switch", { name: "rice in stock" })).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("follows a clicked switch to the other group without scrolling the page", async () => {
    // Restocking is tapping one staple after another in To restock; the
    // page staying put matters more there than the switch staying in view.
    let inStock = false;
    mockBackend({
      "GET /api/ingredients": () => ingredientList(staple("rice", inStock)),
      "PUT /api/pantry/:id": () => {
        inStock = true;
        return { id: 1, name: "rice", in_stock: true };
      },
    });
    const { user } = renderApp("/ingredients");
    const tapped = await screen.findByRole("switch", { name: "rice in stock" });
    const focus = vi.spyOn(HTMLElement.prototype, "focus");

    await user.click(tapped);

    const moved = within(screen.getByRole("region", { name: "In stock" })).getByRole("switch", {
      name: "rice in stock",
    });
    expect(moved).toHaveFocus();
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  });

  it("keeps focus on a clicked switch the server puts back, without scrolling the page", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("rice", false)),
      "PUT /api/pantry/:id": new HttpError(502, "The server is having a moment."),
    });
    const { user } = renderApp("/ingredients");
    const tapped = await screen.findByRole("switch", { name: "rice in stock" });
    const focus = vi.spyOn(HTMLElement.prototype, "focus");

    await user.click(tapped);
    await screen.findByRole("alert");

    const back = within(screen.getByRole("region", { name: "To restock" })).getByRole("switch", {
      name: "rice in stock",
    });
    expect(back).not.toBeChecked();
    expect(back).toHaveFocus();
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  });

  it("leaves focus where the person clicked when the server puts a clicked switch back later", async () => {
    let refuse: () => void = () => {};
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("rice", false)),
      "PUT /api/pantry/:id": () =>
        new Promise((resolve) => {
          refuse = () => resolve(new HttpError(502, "The server is having a moment."));
        }),
    });
    const { user } = renderApp("/ingredients");
    await user.click(await screen.findByRole("switch", { name: "rice in stock" }));

    // A click on the page's background, away from the switch, before the server answers.
    await user.click(document.body);
    refuse();
    await screen.findByRole("alert");

    expect(screen.getByRole("switch", { name: "rice in stock" })).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("shows a search that finds no staple where the groups would be, under the add form", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("link", { name: "rice" });

    await user.type(screen.getByRole("searchbox", { name: "Search ingredients" }), "zzz");

    const line = screen.getByText("No ingredients match “zzz”.");
    const form = screen.getByRole("textbox", { name: "Add a staple" }).closest("form")!;
    expect(form.compareDocumentPosition(line)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("puts a failed add first in the Staples view while a search finds nothing", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("rice")),
      "POST /api/pantry": new HttpError(409, "rice is already a staple."),
    });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("link", { name: "rice" });
    await user.type(screen.getByRole("searchbox", { name: "Search ingredients" }), "zzz");

    await user.type(screen.getByRole("textbox", { name: "Add a staple" }), "rice");
    await user.click(screen.getByRole("button", { name: "Add" }));

    const alert = await screen.findByRole("alert");
    const intro = screen.getByText(/Staples you always keep on hand/);
    expect(alert.compareDocumentPosition(intro)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(alert.compareDocumentPosition(screen.getByText("No ingredients match “zzz”."))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("reports a failed switch in the Staples column, and clears it when the next action starts", async () => {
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
    await user.click(await screen.findByRole("switch", { name: "rice in stock" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The server is having a moment.");
    // The add form is unnamed (ruling F1): its field already carries the name.
    const form = screen.getByRole("textbox", { name: "Add a staple" }).closest("form")!;
    expect(form.compareDocumentPosition(alert)).toBe(Node.DOCUMENT_POSITION_PRECEDING);
    // In the view's part of the column, under the controls, not at the page's top.
    const search = screen.getByRole("searchbox", { name: "Search ingredients" });
    expect(search.compareDocumentPosition(alert)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    await user.type(screen.getByRole("textbox", { name: "Add a staple" }), "flour");
    await user.click(screen.getByRole("button", { name: "Add" }));

    // Gone once the add starts, before the server has answered it.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    added();
  });

  it("lets a long staple name wrap inside its row", async () => {
    const longName = "Supercalifragilisticexpialidocious" + "flour";
    mockBackend({ "GET /api/ingredients": ingredientList(staple(longName)) });
    renderApp("/ingredients");

    const name = await screen.findByRole("link", { name: longName });
    expect(name).toHaveClass("min-w-0", "wrap-anywhere");
  });

  it("draws an out-of-stock staple's name muted", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice", false), staple("salt")) });
    renderApp("/ingredients");

    const restock = await screen.findByRole("region", { name: "To restock" });
    const inStock = screen.getByRole("region", { name: "In stock" });
    expect(within(restock).getByRole("link", { name: "rice" })).toHaveClass("text-muted-foreground");
    expect(within(inStock).getByRole("link", { name: "salt" })).not.toHaveClass("text-muted-foreground");
  });

  it("lets the search shrink to a row of its own on a phone", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
    renderApp("/ingredients");
    await screen.findByRole("link", { name: "rice" });

    // The switcher's fill is the design system's, measured in the Browser check, not pinned here.
    expect(screen.getByRole("searchbox", { name: "Search ingredients" })).toHaveClass("phone:min-w-0", "flex-1");
  });

  it("is where the old pantry address goes", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
    renderApp("/pantry");

    expect(await screen.findByRole("heading", { name: "Ingredients" })).toBeInTheDocument();
  });
});

describe("IngredientsPage: views", () => {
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

  it("opens on Staples and switches to All, remembering the choice", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(cumin, staple("rice")) });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("link", { name: "rice" });
    expect(screen.getByRole("button", { name: /Staples/ })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: /All/ }));

    expect(screen.getByRole("link", { name: /cumin/ })).toHaveTextContent(
      "2 recipes · McCormick Ground Cumin $3.49 · counted",
    );
    expect(localStorage.getItem("ingredients-view")).toBe("all");
  });

  it("opens on the view remembered on this device", async () => {
    localStorage.setItem("ingredients-view", "all");
    mockBackend({ "GET /api/ingredients": ingredientList(cumin) });
    renderApp("/ingredients");

    expect(await screen.findByRole("button", { name: /All/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("opens on the view a link asks for", async () => {
    localStorage.setItem("ingredients-view", "staples");
    mockBackend({ "GET /api/ingredients": ingredientList(cumin, fries) });
    renderApp("/ingredients?view=look");

    expect(await screen.findByRole("button", { name: /Needs a look/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("counts each view", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(cumin, fries, staple("rice")) });
    renderApp("/ingredients");

    expect(await screen.findByRole("button", { name: "Staples 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "All 3" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Needs a look 1" })).toBeInTheDocument();
  });

  it("groups what needs a look by the job it needs", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(cumin, fries) });
    renderApp("/ingredients?view=look");

    for (const heading of ["No product at your store", "No food for nutrition", "Recipe lines to fix"]) {
      const group = await screen.findByRole("region", { name: heading });
      expect(within(group).getByRole("link", { name: /waffle fries/ })).toBeInTheDocument();
    }
    expect(screen.queryByRole("link", { name: /cumin/ })).not.toBeInTheDocument();
  });

  it("says so when nothing needs a look", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(cumin) });
    renderApp("/ingredients?view=look");

    expect(
      await screen.findByRole("heading", { name: "Nothing needs a look" }),
    ).toBeInTheDocument();
  });

  it("searches the view on screen, by any name merged in", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(cumin, fries) });
    const { user } = renderApp("/ingredients?view=all");
    await screen.findByRole("link", { name: /cumin/ });

    await user.type(screen.getByLabelText("Search ingredients"), "ground");

    expect(screen.getByRole("link", { name: /cumin/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /waffle fries/ })).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText("Search ingredients"));
    await user.type(screen.getByLabelText("Search ingredients"), "saffron");
    expect(screen.getByText("No ingredients match “saffron”.")).toBeInTheDocument();
  });

  it("does not claim nothing needs a look when a search finds nothing", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(cumin, fries) });
    const { user } = renderApp("/ingredients?view=look");
    await screen.findByRole("region", { name: "No product at your store" });

    await user.type(screen.getByLabelText("Search ingredients"), "saffron");

    expect(screen.getByText("No ingredients match “saffron”.")).toBeInTheDocument();
    expect(screen.queryByText("Nothing needs a look")).not.toBeInTheDocument();
  });

  it("does not say there are no staples when a search finds none", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
    const { user } = renderApp("/ingredients");
    await screen.findByRole("link", { name: "rice" });

    await user.type(screen.getByLabelText("Search ingredients"), "saffron");

    expect(screen.getByText("No ingredients match “saffron”.")).toBeInTheDocument();
    expect(screen.queryByText("No staples yet")).not.toBeInTheDocument();
  });

  it("lists every ingredient in one card, each row a link to its page", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(cumin, fries, staple("rice")) });
    renderApp("/ingredients?view=all");

    const card = await screen.findByRole("region", { name: "All ingredients" });
    expect(within(card).getAllByRole("listitem")).toHaveLength(3);
    expect(within(card).getByRole("link", { name: /cumin/ })).toHaveAttribute("href", "/ingredients/cumin");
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

  it("lets a long ingredient name wrap inside its row", async () => {
    const longName = "Supercalifragilisticexpialidocious" + "flour";
    const long = ingredientSummary({ key: "long", name: longName });
    mockBackend({ "GET /api/ingredients": ingredientList(long) });
    renderApp("/ingredients?view=all");

    const row = await screen.findByRole("link", { name: new RegExp(longName) });
    expect(within(row).getByText(longName).parentElement).toHaveClass("min-w-0", "wrap-anywhere");
    expect(within(row).getByText(/^1 recipe/)).toHaveClass("wrap-anywhere");
  });
});

describe("IngredientsPage: suggested merges", () => {
  const cumin = ingredientSummary({ key: "cumin", name: "cumin", problems: ["merge"] });
  const ground = ingredientSummary({ key: "ground-cumin", name: "ground cumin", problems: ["merge"] });
  const suggestion = mergeSuggestion();

  it("lists them first in Needs a look, and counts them", async () => {
    mockBackend({ "GET /api/ingredients": { ingredients: [cumin, ground], suggestions: [suggestion] } });
    renderApp("/ingredients?view=look");

    const group = await screen.findByRole("region", { name: "Might be the same" });
    expect(
      within(group).getByText("Ground cumin and cumin look like the same thing to buy."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Needs a look 1" })).toBeInTheDocument();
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

  it("clears a refused \"Not the same\" once a staple's switch is flipped", async () => {
    mockBackend({
      "GET /api/ingredients": { ingredients: [cumin, ground, staple("rice")], suggestions: [suggestion] },
      "POST /api/ingredients/suggestions/dismiss": new HttpError(502, "The server is having a moment."),
      "PUT /api/pantry/:id": () => new Promise(() => {}),
    });
    const { user } = renderApp("/ingredients?view=look");
    await screen.findByRole("region", { name: "Might be the same" });
    await user.click(screen.getByRole("button", { name: "Not the same" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: /Staples/ }));
    await user.click(screen.getByRole("switch", { name: "rice in stock" }));
    await user.click(screen.getByRole("button", { name: /Needs a look/ }));

    await screen.findByRole("region", { name: "Might be the same" });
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
    expect(within(group).getByRole("listitem")).toHaveTextContent("Ground cumin and cumin");
    expect(screen.getByRole("button", { name: "Not the same" })).toHaveFocus();
  });

  it("moves focus to the Show switcher when the last suggestion is turned down", async () => {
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
    expect(screen.getByRole("button", { name: "Needs a look 0" })).toHaveFocus();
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
    await screen.findByRole("region", { name: "No product at your store" });

    await user.click(within(screen.getByRole("group", { name: "Group" })).getByRole("button", { name: "By recipe" }));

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
    expect(screen.queryByRole("region", { name: "No product at your store" })).not.toBeInTheDocument();
  });

  it("remembers By recipe on this device", async () => {
    lookBackend();
    const { user } = renderApp("/ingredients?view=look");
    await screen.findByRole("region", { name: "No product at your store" });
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

  it("narrows the by-recipe list with the search box", async () => {
    localStorage.setItem("ingredients-look-by", "recipe");
    lookBackend();
    const { user } = renderApp("/ingredients?view=look");
    await screen.findByRole("link", { name: "Banana bread" });

    // By a line's name.
    await user.type(screen.getByLabelText("Search ingredients"), "paprica");
    expect(screen.getByRole("link", { name: "Weeknight chicken curry" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Banana bread" })).not.toBeInTheDocument();

    // By the recipe's title.
    await user.clear(screen.getByLabelText("Search ingredients"));
    await user.type(screen.getByLabelText("Search ingredients"), "banana bread");
    expect(screen.getByRole("link", { name: "Banana bread" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Weeknight chicken curry" })).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText("Search ingredients"));
    await user.type(screen.getByLabelText("Search ingredients"), "saffron");
    expect(screen.getByText("No recipes match “saffron”.")).toBeInTheDocument();
    expect(screen.queryByText("Nothing needs a look")).not.toBeInTheDocument();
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

    it("sets the cards in the page's column, spaced as the other grouping's", async () => {
      openOn([
        { recipe: bread, issues: [BEANS], no_servings: false },
        { recipe: recipeSummary({ id: 9, title: "Sheet-pan gnocchi" }), issues: [BEANS], no_servings: false },
      ]);

      const entry = await entryFor("Banana bread");
      const column = entry.parentElement!;
      expect(column).toHaveClass("flex", "flex-col", "gap-4");
      expect(column).toContainElement(screen.getByRole("group", { name: "Group" }));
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

      const row = await screen.findByText("paprica", { selector: ".nutrition-lines .name" });
      expect(document.querySelector("#nutrition")).toHaveAttribute("open");
      expect(row.closest("li")).toHaveClass("highlighted");
    });
  });
});
