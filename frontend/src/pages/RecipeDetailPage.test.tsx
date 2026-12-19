import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { formatDate, formatDay, toISODate } from "../dates";
import { HttpError, mockBackend } from "../test/backend";
import { page, plannedMeal, recipe, recipeSummary } from "../test/fixtures";
import { renderApp } from "../test/render";
import { setViewportWidth } from "../test/viewport";

const curry = recipe({
  id: 1,
  title: "Weeknight chicken curry",
  description: "Fast and warming.",
  servings: 4,
  prep_minutes: 10,
  cook_minutes: 20,
  tags: ["quick", "dinner"],
  instructions: "Season the chicken\n\n  Simmer the sauce  \nServe over rice",
  ingredients: [
    { id: 10, name: "chicken thighs", quantity: 2, unit: "lb" },
    { id: 11, name: "coconut milk", quantity: 0.5, unit: "cup" },
    { id: 12, name: "salt", quantity: null, unit: null },
  ],
});

/** The ingredient list row for an ingredient. */
function rowFor(name: string): HTMLElement {
  return screen.getByText(name).closest<HTMLElement>("li")!;
}

/**
 * Put the ingredient rows `top` pixels down the viewport.
 *
 * jsdom lays nothing out: every element reports a zero-sized box at the origin,
 * and every computed length comes back empty. Whether the page scrolls to a
 * marked ingredient is entirely a question about where that row is and how much
 * of the header covers it, so a test about scrolling has to supply both. The
 * scroll margin matches the stylesheet's, which is what the page reads.
 */
function layoutRowsAt(top: number, { tabBar = 0 }: { tabBar?: number } = {}) {
  const HEADER = 88;
  const ROW_HEIGHT = 40;
  vi.spyOn(window, "getComputedStyle").mockReturnValue({
    scrollMarginTop: `${HEADER}px`,
    // A phone's tab bar over the foot of the screen; none on a wider one.
    scrollMarginBottom: `${tabBar}px`,
  } as CSSStyleDeclaration);
  vi.spyOn(HTMLLIElement.prototype, "getBoundingClientRect").mockReturnValue({
    top,
    bottom: top + ROW_HEIGHT,
  } as DOMRect);
}

/**
 * What a screen reader reads of an element: its text without what is hidden
 * from it, spaces run together as a reader runs them.
 */
function spokenText(el: Element): string {
  let text = "";
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) text += node.textContent;
    else if (node instanceof Element && node.getAttribute("aria-hidden") !== "true") {
      text += spokenText(node);
    }
  }
  return text.replace(/\s+/g, " ");
}

/** The amount shown next to an ingredient, as a cook reads it. */
function expectAmount(name: string, amount: string) {
  expect(within(rowFor(name)).getByText(amount)).toBeInTheDocument();
}

/** What a priced line costs, on the button that opens its product. */
function costFor(name: string): HTMLElement {
  return within(rowFor(name)).getByRole("button", { name: new RegExp(`^${name}: `) });
}

/** The ingredient list, by its name. */
function ingredientList(): HTMLElement {
  return screen.getByRole("list", { name: "Ingredients" });
}

describe("RecipeDetailPage", () => {
  it("marks a line whose ingredient has a note, and shows it on a tap", async () => {
    mockBackend({
      "GET /api/recipes/:id": {
        ...curry,
        ingredients: [
          { ...curry.ingredients[0], key: "chicken-thigh", note: "Breast works too." },
          { ...curry.ingredients[1], key: "coconut-milk", note: null },
        ],
      },
    });
    const { user } = renderApp("/recipes/1");
    await screen.findByRole("heading", { name: "Weeknight chicken curry" });

    expect(screen.getAllByRole("button", { name: /^Note about/ })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Note about chicken thighs" }));

    expect(screen.getByRole("note")).toHaveTextContent("Breast works too.");
    expect(screen.getByRole("link", { name: "Edit note" })).toHaveAttribute(
      "href",
      "/ingredients/chicken-thigh",
    );
  });

  describe("start cooking", () => {
    it("opens cook mode", async () => {
      mockBackend({ "GET /api/recipes/:id": curry });
      const { user } = renderApp("/recipes/1");

      await user.click(await screen.findByRole("link", { name: "Start cooking" }));
      expect(await screen.findByRole("heading", { name: /^Step 1/ })).toHaveTextContent(
        "Step 1 of 3",
      );
    });

    it("carries the servings the stepper is showing", async () => {
      mockBackend({ "GET /api/recipes/:id": curry });
      const { user } = renderApp("/recipes/1");

      await user.click(await screen.findByRole("button", { name: "More servings" }));
      expect(screen.getByRole("link", { name: "Start cooking" })).toHaveAttribute(
        "href",
        "/recipes/1/cook?servings=5",
      );
    });

    it("is not offered for a recipe with no steps", async () => {
      mockBackend({ "GET /api/recipes/:id": { ...curry, instructions: "" } });
      renderApp("/recipes/1");

      await screen.findByRole("heading", { name: "Weeknight chicken curry" });
      expect(screen.queryByRole("link", { name: "Start cooking" })).toBeNull();
    });
  });

  it("shows the recipe with its times, servings, and tags", async () => {
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");

    expect(
      await screen.findByRole("heading", { level: 1, name: "Weeknight chicken curry" }),
    ).toBeVisible();
    // The dots between the parts are for the eye; a screen reader hears a pause.
    expect(spokenText(screen.getByText("Prep 10 min").closest("p")!).trim()).toBe(
      "Prep 10 min, cook 20 min, serves 4",
    );
    expect(screen.getByRole("link", { name: "quick" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "dinner" })).toBeInTheDocument();
  });

  it("links each tag to the recipes with it", async () => {
    mockBackend({ "GET /api/recipes/:id": { ...curry, tags: ["quick", "chicken and poultry"] } });
    renderApp("/recipes/1");

    expect(await screen.findByRole("link", { name: "quick" })).toHaveAttribute(
      "href",
      "/recipes?tag=quick",
    );
    expect(screen.getByRole("link", { name: "chicken and poultry" })).toHaveAttribute(
      "href",
      "/recipes?tag=chicken%20and%20poultry",
    );
  });

  it("shows the meals the recipe is for", async () => {
    mockBackend({ "GET /api/recipes/:id": { ...curry, meals: ["dinner"] } });
    renderApp("/recipes/1");

    expect(await screen.findByText("For dinner")).toBeInTheDocument();
  });

  it("names every meal the recipe is for, in the day's order", async () => {
    mockBackend({ "GET /api/recipes/:id": { ...curry, meals: ["lunch", "breakfast"] } });
    renderApp("/recipes/1");

    expect(await screen.findByText("For breakfast and lunch")).toBeInTheDocument();
  });

  it("shows a description written in paragraphs as paragraphs", async () => {
    mockBackend({
      "GET /api/recipes/:id": {
        ...curry,
        description: "Fast and warming.\n\n\nNotes: Freezes for a month.\nThaw overnight.",
      },
    });
    renderApp("/recipes/1");

    const first = await screen.findByText("Fast and warming.");
    const second = screen.getByText(/^Notes: Freezes for a month\./);
    expect(first.tagName).toBe("P");
    expect(second.tagName).toBe("P");
    expect(first.parentElement).toBe(second.parentElement);
    // A single line break inside a paragraph is kept as written.
    expect(second.textContent).toBe("Notes: Freezes for a month.\nThaw overnight.");
  });

  it("requests the recipe named in the URL", async () => {
    const backend = mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");
    await screen.findByRole("heading", { name: "Weeknight chicken curry" });

    expect(backend.requests.map((r) => r.path)).toEqual(["/api/recipes/1"]);
  });

  it("numbers the steps, dropping blank lines", async () => {
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");
    await screen.findByRole("heading", { name: "Weeknight chicken curry" });

    expect(screen.getByRole("heading", { level: 2, name: "Steps" })).toBeInTheDocument();
    const steps = within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem");
    expect(steps).toHaveLength(3);
    ["Season the chicken", "Simmer the sauce", "Serve over rice"].forEach((step, i) => {
      expect(within(steps[i]).getByText(step)).toBeInTheDocument();
      // The drawn number is decoration: the list's own numbering is what is read.
      expect(within(steps[i]).getByText(String(i + 1))).toHaveAttribute("aria-hidden", "true");
    });
  });

  it("shows amounts as fractions, and a dash for an unquantified ingredient", async () => {
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");
    await screen.findByText("chicken thighs");

    expectAmount("chicken thighs", "2 lb");
    expectAmount("coconut milk", "½ cup");
    // A mark for the eye only: a screen reader reads the name alone.
    expect(within(rowFor("salt")).getByText("-")).toHaveAttribute("aria-hidden", "true");
  });

  it("scales amounts when the cook changes the serving count", async () => {
    mockBackend({ "GET /api/recipes/:id": curry });
    const { user } = renderApp("/recipes/1");
    await screen.findByText("chicken thighs");

    await user.click(screen.getByRole("button", { name: "More servings" }));

    expect(screen.getByRole("textbox", { name: "Serves" })).toHaveValue("5");
    expectAmount("chicken thighs", "2½ lb");
    expectAmount("coconut milk", "⅝ cup");
    expectAmount("salt", "-");
  });

  it("says the servings beside the value on a phone", async () => {
    setViewportWidth(390);
    mockBackend({ "GET /api/recipes/:id": curry });
    const { user } = renderApp("/recipes/1");
    await screen.findByText("chicken thighs");

    expect(screen.getByRole("textbox", { name: "Serves" })).toHaveValue("4");
    expect(screen.getByText("servings")).toBeInTheDocument();
    const fewer = screen.getByRole("button", { name: "Fewer servings" });
    for (let i = 0; i < 3; i++) await user.click(fewer);

    expect(screen.getByText("serving")).toBeInTheDocument();
  });

  it("scales down, and never below one serving", async () => {
    mockBackend({ "GET /api/recipes/:id": curry });
    const { user } = renderApp("/recipes/1");
    await screen.findByText("chicken thighs");

    const fewer = screen.getByRole("button", { name: "Fewer servings" });
    for (let i = 0; i < 5; i++) await user.click(fewer);

    expect(screen.getByRole("textbox", { name: "Serves" })).toHaveValue("1");
    expectAmount("chicken thighs", "½ lb");
    expectAmount("coconut milk", "⅛ cup");
  });

  it("scaling is display-only and never saves", async () => {
    const backend = mockBackend({ "GET /api/recipes/:id": curry });
    const { user } = renderApp("/recipes/1");
    await screen.findByText("chicken thighs");

    await user.click(screen.getByRole("button", { name: "More servings" }));

    expect(backend.requests.every((r) => r.method === "GET")).toBe(true);
  });

  it("hides the stepper for a recipe with no serving count", async () => {
    // Without a base serving count there is nothing to scale from.
    mockBackend({ "GET /api/recipes/:id": recipe({ id: 1, servings: null }) });
    renderApp("/recipes/1");
    await screen.findByText("chicken thighs");

    expect(screen.queryByRole("button", { name: "More servings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Serves" })).not.toBeInTheDocument();
  });

  it("says so when the recipe has no ingredients or steps", async () => {
    mockBackend({
      "GET /api/recipes/:id": recipe({ id: 1, ingredients: [], instructions: "  \n " }),
    });
    renderApp("/recipes/1");

    expect(await screen.findByText("No ingredients listed.")).toBeInTheDocument();
    expect(screen.getByText("No steps yet.")).toBeInTheDocument();
  });

  it("offers a retry when the recipe could not be fetched", async () => {
    let attempt = 0;
    const backend = mockBackend({
      "GET /api/recipes/:id": () =>
        ++attempt === 1 ? new HttpError(503, "Server is restarting") : curry,
    });
    const { user } = renderApp("/recipes/1");
    await screen.findByText("Server is restarting");

    await user.click(screen.getByRole("button", { name: /try again/i }));

    expect(
      await screen.findByRole("heading", { name: "Weeknight chicken curry" }),
    ).toBeInTheDocument();
    expect(backend.requestsTo("GET /api/recipes/:id")).toHaveLength(2);
  });

  it("shows the server's message and a way back for a missing recipe", async () => {
    mockBackend({ "GET /api/recipes/:id": new HttpError(404, "Recipe not found") });
    renderApp("/recipes/999");

    expect(await screen.findByRole("heading", { name: "Recipe not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to recipes" })).toHaveAttribute(
      "href",
      "/recipes",
    );
  });

  it("marks the ingredient a grocery line was followed here for", async () => {
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1?ingredient=11");
    await screen.findByText("coconut milk");

    expect(rowFor("coconut milk")).toHaveAttribute("aria-current", "true");
    // Marked, not merely different: the rest of the list is left alone.
    expect(rowFor("chicken thighs")).not.toHaveAttribute("aria-current");
    expect(rowFor("salt")).not.toHaveAttribute("aria-current");
  });

  it("scrolls the marked ingredient into view and gives it focus", async () => {
    // The ingredients sit below the photo, so on a phone a highlight on its own
    // lands off screen: arriving from the grocery list would look like nothing
    // happened at all.
    layoutRowsAt(2_000);
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1?ingredient=11");
    await screen.findByText("coconut milk");

    expect(scrollIntoView.mock.instances).toEqual([rowFor("coconut milk")]);
    expect(rowFor("coconut milk")).toHaveFocus();
  });

  it("leaves the page where it is when the ingredient is already in view", async () => {
    // Scrolling to a row the cook can already see gains nothing, and takes the
    // recipe's title under the sticky header on the way.
    layoutRowsAt(300);
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1?ingredient=11");
    await screen.findByText("coconut milk");

    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(rowFor("coconut milk")).toHaveFocus();
  });

  it("scrolls when the ingredient is hidden behind the sticky header", async () => {
    // In view by the viewport's reckoning, under the topbar by the cook's.
    layoutRowsAt(20);
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1?ingredient=11");
    await screen.findByText("coconut milk");

    expect(scrollIntoView.mock.instances).toEqual([rowFor("coconut milk")]);
  });

  it("scrolls when the ingredient is hidden behind a phone's tab bar", async () => {
    // Inside the window, but its foot is under the tab bar along the bottom.
    const TAB_BAR = 56;
    layoutRowsAt(window.innerHeight - TAB_BAR - 20, { tabBar: TAB_BAR });
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1?ingredient=11");
    await screen.findByText("coconut milk");

    expect(scrollIntoView.mock.instances).toEqual([rowFor("coconut milk")]);
  });

  it("leaves a row clear of the tab bar where it is", async () => {
    const TAB_BAR = 56;
    layoutRowsAt(window.innerHeight - TAB_BAR - 40, { tabBar: TAB_BAR });
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1?ingredient=11");
    await screen.findByText("coconut milk");

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  describe("waits for what loads above the ingredients before it scrolls", () => {
    // The plan mark and the cost and nutrition cards sit above the list and
    // arrive after the recipe; a row judged in view before them is pushed down,
    // under the tab bar or off the screen, once they land.

    /** A request held open until the test answers it. */
    function held() {
      let answer: (value: unknown) => void = () => {};
      const pending = new Promise((resolve) => (answer = resolve));
      return { route: () => pending, answer };
    }

    it("holds the scroll while the cost is loading, and scrolls once it lands", async () => {
      layoutRowsAt(2_000);
      const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
      const cost = held();
      mockBackend({ "GET /api/recipes/:id/cost": cost.route, "GET /api/recipes/:id": curry });
      renderApp("/recipes/1?ingredient=11");
      await screen.findByText("coconut milk");

      expect(scrollIntoView).not.toHaveBeenCalled();
      cost.answer(null);

      await waitFor(() => expect(scrollIntoView.mock.instances).toEqual([rowFor("coconut milk")]));
      expect(rowFor("coconut milk")).toHaveFocus();
    });

    it("holds the scroll while the plan is loading, and scrolls once it lands", async () => {
      layoutRowsAt(2_000);
      const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
      const plan = held();
      mockBackend({ "GET /api/meal-plan": plan.route, "GET /api/recipes/:id": curry });
      renderApp("/recipes/1?ingredient=11");
      await screen.findByText("coconut milk");

      expect(scrollIntoView).not.toHaveBeenCalled();
      plan.answer([]);

      await waitFor(() => expect(scrollIntoView.mock.instances).toEqual([rowFor("coconut milk")]));
    });

    it("still scrolls when a load fails", async () => {
      layoutRowsAt(2_000);
      const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
      mockBackend({
        "GET /api/recipes/:id/cost": new HttpError(500, "Kroger is down"),
        "GET /api/recipes/:id/nutrition": new HttpError(500, "Database is down"),
        "GET /api/meal-plan": new HttpError(500, "Database is down"),
        "GET /api/recipes/:id": curry,
      });
      renderApp("/recipes/1?ingredient=11");
      await screen.findByText("coconut milk");

      await waitFor(() => expect(scrollIntoView.mock.instances).toEqual([rowFor("coconut milk")]));
    });

    it("leaves the page to a reader who scrolled while it waited, row still focused", async () => {
      layoutRowsAt(2_000);
      const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
      const cost = held();
      mockBackend({ "GET /api/recipes/:id/cost": cost.route, "GET /api/recipes/:id": curry });
      renderApp("/recipes/1?ingredient=11");
      await screen.findByText("coconut milk");

      window.dispatchEvent(new Event("touchmove"));
      cost.answer(null);

      await waitFor(() => expect(rowFor("coconut milk")).toHaveFocus());
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    /** A marked row far down, with the cost held, so the page is still waiting. */
    async function waiting() {
      layoutRowsAt(2_000);
      const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
      const cost = held();
      mockBackend({ "GET /api/recipes/:id/cost": cost.route, "GET /api/recipes/:id": curry });
      renderApp("/recipes/1?ingredient=11");
      await screen.findByText("coconut milk");
      return { scrollIntoView, cost };
    }

    it.each(["PageDown", " ", "ArrowDown", "End"])(
      "leaves the page to a reader who pressed %j to scroll while it waited",
      async (key) => {
        const { scrollIntoView, cost } = await waiting();

        fireEvent.keyDown(document.body, { key });
        cost.answer(null);

        await waitFor(() => expect(rowFor("coconut milk")).toHaveFocus());
        expect(scrollIntoView).not.toHaveBeenCalled();
      },
    );

    it("still scrolls after keys typed into a field, which move nothing", async () => {
      const { scrollIntoView, cost } = await waiting();

      fireEvent.keyDown(screen.getByLabelText("Serves", { selector: "input" }), { key: " " });
      cost.answer(null);

      await waitFor(() => expect(scrollIntoView.mock.instances).toEqual([rowFor("coconut milk")]));
    });

    it("still scrolls after keys a control kept for itself, which move nothing", async () => {
      // A menu, a toggle group or a select takes the arrows and Space for its
      // own choices, and says so by preventing the browser's scroll.
      const { scrollIntoView, cost } = await waiting();
      const control = document.createElement("div");
      document.body.append(control);
      control.addEventListener("keydown", (event) => event.preventDefault());

      for (const key of ["ArrowDown", " "]) fireEvent.keyDown(control, { key });
      cost.answer(null);

      await waitFor(() => expect(scrollIntoView.mock.instances).toEqual([rowFor("coconut milk")]));
      control.remove();
    });

    it("leaves the page to a reader who dragged the scrollbar while it waited", async () => {
      const { scrollIntoView, cost } = await waiting();

      vi.stubGlobal("scrollY", 300);
      window.dispatchEvent(new Event("scroll"));
      cost.answer(null);

      await waitFor(() => expect(rowFor("coconut milk")).toHaveFocus());
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("still scrolls after a scroll that left the page where it was drawn", async () => {
      // Arriving from far down a long list, the browser pulls the page up to
      // fit the new one, and says so with a scroll event; that is not a reader.
      const { scrollIntoView, cost } = await waiting();

      window.dispatchEvent(new Event("scroll"));
      cost.answer(null);

      await waitFor(() => expect(scrollIntoView.mock.instances).toEqual([rowFor("coconut milk")]));
    });
  });

  it("marks every row one grocery line stood for, scrolling to the first", async () => {
    // One canonical ingredient, two lines of the recipe: the merged amount on
    // the grocery list came from both, so both are the answer.
    layoutRowsAt(2_000);
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1?ingredient=12&ingredient=10");
    await screen.findByText("chicken thighs");

    expect(rowFor("chicken thighs")).toHaveAttribute("aria-current", "true");
    expect(rowFor("salt")).toHaveAttribute("aria-current", "true");
    expect(rowFor("coconut milk")).not.toHaveAttribute("aria-current");
    expect(scrollIntoView.mock.instances).toEqual([rowFor("chicken thighs")]);
  });

  it("opens as usual when the marked ingredient is no longer in the recipe", async () => {
    // An edit between reading the grocery list and following it. The recipe is
    // still the right page, so nothing is marked and nothing is broken.
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1?ingredient=999");

    expect(await screen.findByText("chicken thighs")).toBeVisible();
    for (const row of within(ingredientList()).getAllByRole("listitem")) {
      expect(row).not.toHaveAttribute("aria-current");
    }
  });

  it("links to the edit form for this recipe", async () => {
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");

    expect(await screen.findByRole("link", { name: "Edit" })).toHaveAttribute(
      "href",
      "/recipes/1/edit",
    );
  });

  describe("where it came from", () => {
    it("links to the original page, named for its site, in a new tab", async () => {
      mockBackend({
        "GET /api/recipes/:id": {
          ...curry,
          source_url: "https://www.budgetbytes.com/chicken-curry/",
          source_label: "Budget Bytes",
        },
      });
      renderApp("/recipes/1");

      const link = await screen.findByRole("link", { name: "Budget Bytes" });
      expect(link).toHaveAttribute("href", "https://www.budgetbytes.com/chicken-curry/");
      // Part of the line under the title, as where the recipe came from.
      expect(spokenText(link.closest("p")!).trim()).toBe(
        "Prep 10 min, cook 20 min, serves 4, from Budget Bytes",
      );
      // Leaving the app for someone else's site: a new tab, so the recipe is
      // still here, and nothing about this page handed to the other one.
      expect(link).toHaveAttribute("target", "_blank");
      expect(link.getAttribute("rel")?.split(" ")).toEqual(
        expect.arrayContaining(["noopener", "noreferrer"]),
      );
    });

    it("offers no link for a recipe saved without one", async () => {
      mockBackend({ "GET /api/recipes/:id": curry });
      renderApp("/recipes/1");

      await screen.findByRole("heading", { name: "Weeknight chicken curry" });
      const leaving = within(screen.getByRole("main"))
        .queryAllByRole("link")
        .filter((link) => link.getAttribute("target") === "_blank");
      expect(leaving).toEqual([]);
    });

    it("starts the line with the source when there are no times or servings", async () => {
      mockBackend({
        "GET /api/recipes/:id": {
          ...curry,
          prep_minutes: null,
          cook_minutes: null,
          servings: null,
          source_url: "https://www.budgetbytes.com/chicken-curry/",
          source_label: "Budget Bytes",
        },
      });
      renderApp("/recipes/1");

      const link = await screen.findByRole("link", { name: "Budget Bytes" });
      expect(link.closest("p")).toHaveTextContent(/^From Budget Bytes$/);
    });
  });

  describe("what it costs", () => {
    const STORE = {
      location_id: "01400765",
      name: "Kroger - Riverside",
      address: "601 Woodman Dr, Dayton, OH 45431",
      chain: "KROGER",
    };
    const chicken = curry.ingredients[0];

    function withCost(cost: unknown) {
      return mockBackend({
        // Declared first: ":id" would otherwise swallow "/cost" as well.
        "GET /api/recipes/:id/cost": cost,
        "GET /api/recipes/:id": curry,
      });
    }

    it("shows the total with what it covers, and each line's share", async () => {
      // Coverage is part of the number: "$8.40" with three ingredients
      // unpriced reads exactly like "$8.40" priced in full.
      withCost({
        store: STORE,
        total: 8.4,
        per_serving: 2.1,
        priced: 1,
        total_lines: curry.ingredients.length,
        lines: [
          {
            ingredient_id: chicken.id,
            name: chicken.name,
            key: "chicken-thigh",
            cost: 8.4,
            whole_package: false,
            product: null,
          },
        ],
      });

      renderApp("/recipes/1");

      expect(await screen.findByText("Cost at Kroger - Riverside")).toBeInTheDocument();
      expect(screen.getByText("$2.10 a serving")).toBeInTheDocument();
      expect(screen.getByText("$8.40 for 4 · 1 of 3 lines priced")).toBeInTheDocument();
      expect(costFor("chicken thighs").textContent).toBe("$8.40");
    });

    it("scales the cost with the servings stepper", async () => {
      withCost({
        store: STORE,
        total: 8.4,
        per_serving: 2.1,
        priced: 1,
        total_lines: 1,
        lines: [
          { ingredient_id: chicken.id, name: chicken.name, key: "chicken-thigh", cost: 8.4, whole_package: false, product: null },
        ],
      });
      const { user } = renderApp("/recipes/1");
      await screen.findByText("$8.40 for 4 · its one line priced");

      await user.click(screen.getByRole("button", { name: "More servings" }));

      // Serves 4, now 5: a quarter more of everything.
      expect(screen.getByText("$10.50 for 5 · its one line priced")).toBeInTheDocument();
      expect(costFor("chicken thighs").textContent).toBe("$10.50");
      // Per serving is per serving whatever the batch.
      expect(screen.getByText("$2.10 a serving")).toBeInTheDocument();
    });

    it("scales a line's cost with the amounts", async () => {
      withCost({
        store: STORE,
        total: 8.4,
        per_serving: 2.1,
        priced: 1,
        total_lines: 1,
        lines: [
          { ingredient_id: chicken.id, name: chicken.name, key: "chicken-thigh", cost: 8.4, whole_package: false, product: null },
        ],
      });
      const { user } = renderApp("/recipes/1");
      await screen.findByText("Cost at Kroger - Riverside");

      const more = screen.getByRole("button", { name: "More servings" });
      await user.click(more);
      await user.click(more);

      expectAmount("chicken thighs", "3 lb");
      expect(costFor("chicken thighs").textContent).toBe("$12.60");
    });

    it("offers a product for an unpriced line, and says plainly when it cannot", async () => {
      const coconut = curry.ingredients[1];
      const salt = curry.ingredients[2];
      withCost({
        store: STORE,
        total: 8.4,
        per_serving: 2.1,
        priced: 1,
        total_lines: 3,
        lines: [
          { ingredient_id: chicken.id, name: chicken.name, key: "chicken-thigh", cost: 8.4, whole_package: false, product: null, hand_picked: false },
          { ingredient_id: coconut.id, name: coconut.name, key: "coconut-milk", cost: null, whole_package: false, product: null, hand_picked: true },
          { ingredient_id: salt.id, name: salt.name, key: "salt", cost: null, whole_package: false, product: null, hand_picked: false },
        ],
      });
      renderApp("/recipes/1");
      await screen.findByText("Cost at Kroger - Riverside");

      expect(
        within(rowFor("coconut milk")).getByRole("button", {
          name: "coconut milk: not priced. Choose a product",
        }),
      ).toHaveTextContent("Not priced");
      // No amount to price, so no product would help: words, not a button.
      expect(within(rowFor("salt")).getByText("Not priced")).toBeInTheDocument();
      expect(within(rowFor("salt")).queryByRole("button")).toBeNull();
    });

    it("says why an unpriced line is unpriced", async () => {
      const coconut = curry.ingredients[1];
      const product = {
        product_id: "0009",
        description: "Kroger® Coconut Milk",
        size: "13.5 fl oz",
        regular: 2.29,
        promo: null,
        aisle: "",
        in_stock: true,
        estimated: null,
      };
      withCost({
        store: STORE,
        total: 0,
        per_serving: null,
        priced: 0,
        total_lines: 2,
        lines: [
          { ingredient_id: chicken.id, name: chicken.name, key: "chicken-thigh", cost: null, whole_package: false, product, hand_picked: false },
          { ingredient_id: coconut.id, name: coconut.name, key: "coconut-milk", cost: null, whole_package: false, product: null, hand_picked: false },
        ],
      });
      renderApp("/recipes/1");

      expect(
        await within(await screen.findByRole("list", { name: "Ingredients" })).findByRole(
          "button",
          { name: "chicken thighs: not priced. Choose a product" },
        ),
      ).toHaveTextContent("No price");
      expect(
        within(rowFor("coconut milk")).getByRole("button", {
          name: "coconut milk: not priced. Choose a product",
        }),
      ).toHaveTextContent("No match");
    });

    it("says when a line was priced as a whole package", async () => {
      withCost({
        store: STORE,
        total: 1.29,
        per_serving: 0.32,
        priced: 1,
        total_lines: 1,
        lines: [
          { ingredient_id: chicken.id, name: chicken.name, key: "chicken-thigh", cost: 1.29, whole_package: true, product: null },
        ],
      });
      renderApp("/recipes/1");
      await screen.findByText("Cost at Kroger - Riverside");

      const cost = costFor("chicken thighs");
      expect(cost.textContent).toBe("$1.29 whole");
      expect(cost).toHaveAttribute("title", expect.stringMatching(/whole package/));
    });

    it("says which line's package a second line of the same product is in", async () => {
      // One recipe naming one product twice buys one package, so the second
      // line costs nothing and says so rather than showing "$0.00 whole".
      const coconut = curry.ingredients[1];
      withCost({
        store: STORE,
        total: 1.29,
        per_serving: 0.32,
        priced: 2,
        total_lines: 2,
        lines: [
          { ingredient_id: chicken.id, name: chicken.name, key: "chicken-thigh", cost: 1.29, whole_package: true, in_package_of: null, product: null },
          { ingredient_id: coconut.id, name: coconut.name, key: "coconut-milk", cost: 0, whole_package: true, in_package_of: chicken.id, product: null },
        ],
      });
      renderApp("/recipes/1");
      await screen.findByText("Cost at Kroger - Riverside");

      expect(costFor("chicken thighs").textContent).toBe("$1.29 whole");
      const shared = costFor(coconut.name);
      expect(shared.textContent).toBe("same package");
      expect(shared).toHaveAttribute("title", expect.stringMatching(/chicken thighs/));
    });

    it("says when the product a line is priced against is out of stock", async () => {
      // A hand pick is never swapped for another product, so the row is
      // where the shopper learns the shelf is empty.
      const empty = {
        product_id: "0001",
        description: "Shirakiku Pure Sesame Oil",
        size: "5.5 fl oz",
        regular: 3.29,
        promo: null,
        aisle: "",
        in_stock: false,
        estimated: null,
      };
      withCost({
        store: STORE,
        total: 0.6,
        per_serving: 0.15,
        priced: 1,
        total_lines: 1,
        lines: [
          { ingredient_id: chicken.id, name: chicken.name, key: "chicken-thigh", cost: 0.6, whole_package: false, in_package_of: null, product: empty, hand_picked: true },
        ],
      });
      renderApp("/recipes/1");
      await screen.findByText("Cost at Kroger - Riverside");

      expect(within(rowFor("chicken thighs")).getByText("out of stock today")).toBeInTheDocument();
    });

    it("prices an unpriced ingredient from the recipe, searching in words of your own", async () => {
      // A name the shop would never use matches nothing under that name, so
      // the row has to say so and offer a search for the right words.
      const coconut = curry.ingredients[1];
      const COCONUT_MILK = {
        product_id: "0009",
        description: "Kroger® Coconut Milk",
        size: "13.5 fl oz",
        regular: 2.29,
        promo: null,
        aisle: "",
        in_stock: true,
        estimated: null,
      };
      let pinned = false;
      const backend = mockBackend({
        "GET /api/recipes/:id/cost": () => ({
          store: STORE,
          total: 8.4,
          per_serving: 2.1,
          priced: pinned ? 2 : 1,
          total_lines: 2,
          lines: [
            { ingredient_id: chicken.id, name: chicken.name, key: "chicken-thigh", cost: 8.4, whole_package: false, product: null, hand_picked: false },
            pinned
              ? { ingredient_id: coconut.id, name: coconut.name, key: "coconut-milk", cost: 0.85, whole_package: false, product: COCONUT_MILK, hand_picked: true }
              : { ingredient_id: coconut.id, name: coconut.name, key: "coconut-milk", cost: null, whole_package: false, product: null, hand_picked: false },
          ],
        }),
        "GET /api/recipes/:id": curry,
        "GET /api/pricing/alternatives": [COCONUT_MILK],
        "PUT /api/pricing/match": () => {
          pinned = true;
        },
      });
      const { user } = renderApp("/recipes/1");
      await screen.findByText("Cost at Kroger - Riverside");

      await user.click(
        within(rowFor("coconut milk")).getByRole("button", {
          name: "coconut milk: not priced. Choose a product",
        }),
      );
      const dialog = await screen.findByRole("dialog", { name: "Product for “coconut milk”" });
      const field = within(dialog).getByRole("textbox", { name: "Search products" });
      await user.clear(field);
      await user.type(field, "canned coconut milk");

      await waitFor(() =>
        expect(
          backend
            .requestsTo("GET /api/pricing/alternatives")
            .map((r) => r.searchParams.get("q")),
        ).toContain("canned coconut milk"),
      );
      // The first search is the ingredient's own name, with no words of the cook's.
      const first = backend.requestsTo("GET /api/pricing/alternatives")[0].searchParams;
      expect(first.get("key")).toBe("coconut-milk");
      expect(first.get("q")).toBeNull();

      await user.click(within(dialog).getByRole("button", { name: /Kroger® Coconut Milk/ }));

      expect(backend.requestsTo("PUT /api/pricing/match")[0].body).toEqual({
        canonical_key: "coconut-milk",
        product_id: "0009",
      });
      expect(await screen.findByText("$0.85")).toBeInTheDocument();
    });

    it("shows no cost at all without pricing", async () => {
      withCost(null);
      renderApp("/recipes/1");

      await screen.findByRole("heading", { name: "Weeknight chicken curry" });
      expect(screen.queryByText(/Cost/)).not.toBeInTheDocument();
      for (const row of within(ingredientList()).getAllByRole("listitem")) {
        expect(within(row).queryByRole("button")).toBeNull();
        expect(within(row).queryByText(/\$|Not priced|No price|No match/)).toBeNull();
      }
    });

    it("shows no cost card when nothing is priced", async () => {
      // Absent cost data says nothing, never "$0.00".
      withCost({
        store: STORE,
        total: 0,
        per_serving: null,
        priced: 0,
        total_lines: 3,
        lines: [],
      });
      renderApp("/recipes/1");

      await screen.findByRole("heading", { name: "Weeknight chicken curry" });
      expect(screen.queryByText(/Cost/)).not.toBeInTheDocument();
      expect(screen.queryByText(/\$0\.00/)).not.toBeInTheDocument();
    });

    it("names the unpriced lines in the card", async () => {
      withCost({
        store: STORE,
        total: 4.96,
        per_serving: 1.24,
        priced: 1,
        total_lines: 2,
        lines: [
          { ingredient_id: chicken.id, name: chicken.name, key: "chicken-thigh", cost: 4.96, whole_package: false, product: null },
          { ingredient_id: 11, name: "coconut milk", key: "coconut-milk", cost: null, whole_package: false, product: null },
        ],
      });
      renderApp("/recipes/1");

      expect(await screen.findByText("$1.24 a serving")).toBeInTheDocument();
      expect(
        screen.getByText("$4.96 for 4 · 1 of 2 lines priced; coconut milk is not"),
      ).toBeInTheDocument();
    });
  });

  it("marks a row that will shop wrongly, where the fix is", async () => {
    mockBackend({
      "GET /api/recipes/:id": recipe({
        id: 1,
        ingredients: [
          { id: 1, name: "Optional: 1 diced ripe avocado", quantity: null, unit: null, issue: "amount_in_name" },
          { id: 2, name: "salt", quantity: null, unit: null, issue: null },
        ],
      }),
    });
    renderApp("/recipes/1");

    const row = await screen.findByText(/Optional: 1 diced ripe avocado/);
    expect(within(row.closest("li")!).getByText("amount is in the name")).toBeInTheDocument();
    expect(within(rowFor("salt")).queryByText(/amount|no amount|check/)).not.toBeInTheDocument();
  });

  describe("the way back", () => {
    /** The page's own link back, not the navigation's "Recipes". */
    function backLink(): HTMLElement {
      return within(screen.getByRole("main")).getByRole("link", { name: "Recipes" });
    }

    it("goes to the recipe list by default", async () => {
      mockBackend({ "GET /api/recipes/:id": curry });
      renderApp("/recipes/1");
      await screen.findByRole("heading", { name: "Weeknight chicken curry" });

      expect(backLink()).toHaveAttribute("href", "/recipes");
    });

    it("goes back to the search the recipe was opened from", async () => {
      mockBackend({
        "GET /api/recipes/facets": { tags: [], on_sale: null, ingredients: [] },
        "GET /api/recipes": page([recipeSummary({ id: 1, title: curry.title })]),
        "GET /api/recipes/suggest": { ingredients: [], tags: [], recipes: [] },
        "GET /api/recipes/searches": [],
        "POST /api/recipes/searches": undefined,
        "GET /api/recipes/:id": curry,
      });
      const { user } = renderApp("/recipes?q=turkey");

      await user.click(await screen.findByRole("link", { name: curry.title }));
      await screen.findByRole("heading", { level: 1, name: curry.title });

      expect(backLink()).toHaveAttribute("href", "/recipes?q=turkey");
    });

    it("goes back to Home, by name, when the recipe was opened there", async () => {
      mockBackend({ "GET /api/recipes/:id": curry });
      renderApp({ pathname: "/recipes/1", state: { from: "/" } });
      await screen.findByRole("heading", { name: "Weeknight chicken curry" });

      const main = within(screen.getByRole("main"));
      expect(main.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
      expect(main.queryByRole("link", { name: "Recipes" })).toBeNull();
    });

    it("ignores a place to go back to that is neither", async () => {
      mockBackend({ "GET /api/recipes/:id": curry });
      renderApp({ pathname: "/recipes/1", state: { from: "/plan" } });
      await screen.findByRole("heading", { name: "Weeknight chicken curry" });

      expect(backLink()).toHaveAttribute("href", "/recipes");
    });
  });

  describe("on the plan", () => {
    const today = toISODate(new Date());
    const day = new Date();

    it("says when the recipe is on tonight's dinner", async () => {
      const backend = mockBackend({
        "GET /api/recipes/:id": curry,
        "GET /api/meal-plan": [
          plannedMeal({ plan_date: today, meal: "dinner", recipe: recipeSummary({ id: 1 }) }),
        ],
      });
      renderApp("/recipes/1");

      expect(
        await screen.findByText(`On the plan · ${formatDay(day)} ${formatDate(day)}, tonight`),
      ).toBeInTheDocument();
      expect(backend.requestsTo("GET /api/meal-plan")).toHaveLength(1);
    });

    it("shows the page with no mark when the plan cannot be read", async () => {
      const backend = mockBackend({
        "GET /api/recipes/:id": curry,
        "GET /api/meal-plan": new HttpError(500, "Database is down"),
      });
      renderApp("/recipes/1");

      expect(await screen.findByRole("heading", { name: "Weeknight chicken curry" })).toBeVisible();
      await waitFor(() => expect(backend.requestsTo("GET /api/meal-plan")).toHaveLength(1));
      expect(screen.queryByText(/On the plan/)).not.toBeInTheDocument();
      expect(screen.queryByText("Database is down")).not.toBeInTheDocument();
    });
  });

  describe("more actions", () => {
    async function openMore(user: ReturnType<typeof renderApp>["user"]) {
      await screen.findByRole("heading", { name: "Weeknight chicken curry" });
      await user.click(screen.getByRole("button", { name: "More actions" }));
      return screen.findByRole("menu");
    }

    it("offers Duplicate and Delete", async () => {
      mockBackend({ "GET /api/recipes/:id": curry });
      const { user } = renderApp("/recipes/1");

      const menu = await openMore(user);
      expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
        "Duplicate",
        "Delete",
      ]);
    });

    it("duplicates the recipe and opens the copy's edit form", async () => {
      const copy = recipe({ ...curry, id: 2, title: "Weeknight chicken curry (copy)" });
      const backend = mockBackend({
        "GET /api/recipes/:id": (req: { params: { id: string } }) =>
          req.params.id === "2" ? copy : curry,
        "POST /api/recipes/:id/duplicate": copy,
        "GET /api/recipes/tags": [],
      });
      const { user } = renderApp("/recipes/1");

      await openMore(user);
      await user.click(screen.getByRole("menuitem", { name: "Duplicate" }));

      expect(await screen.findByRole("heading", { name: "Edit recipe" })).toBeInTheDocument();
      expect(await screen.findByDisplayValue("Weeknight chicken curry (copy)")).toBeInTheDocument();
      expect(backend.requestsTo("POST /api/recipes/:id/duplicate")[0].params.id).toBe("1");
    });

    it("makes one copy when Duplicate is chosen again before the first is back", async () => {
      let answer: (value: unknown) => void = () => {};
      const copy = recipe({ ...curry, id: 2, title: "Weeknight chicken curry (copy)" });
      const backend = mockBackend({
        "GET /api/recipes/:id": (req: { params: { id: string } }) =>
          req.params.id === "2" ? copy : curry,
        "POST /api/recipes/:id/duplicate": () => new Promise((resolve) => (answer = resolve)),
        "GET /api/recipes/tags": [],
      });
      const { user } = renderApp("/recipes/1");

      await openMore(user);
      await user.click(screen.getByRole("menuitem", { name: "Duplicate" }));
      await waitFor(() =>
        expect(backend.requestsTo("POST /api/recipes/:id/duplicate")).toHaveLength(1),
      );
      await openMore(user);
      const again = screen.getByRole("menuitem", { name: "Duplicate" });
      expect(again).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(again);
      answer(copy);

      expect(await screen.findByRole("heading", { name: "Edit recipe" })).toBeInTheDocument();
      expect(backend.requestsTo("POST /api/recipes/:id/duplicate")).toHaveLength(1);
    });

    it("says so when the duplicate did not happen", async () => {
      mockBackend({
        "GET /api/recipes/:id": curry,
        "POST /api/recipes/:id/duplicate": new HttpError(503, "Server is restarting"),
      });
      const { user } = renderApp("/recipes/1");

      await openMore(user);
      await user.click(screen.getByRole("menuitem", { name: "Duplicate" }));

      expect(await screen.findByText("Server is restarting")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Weeknight chicken curry" })).toBeVisible();
    });

    it("asks before deleting, and keeps the recipe on Cancel", async () => {
      const backend = mockBackend({ "GET /api/recipes/:id": curry });
      const { user } = renderApp("/recipes/1");

      await openMore(user);
      await user.click(screen.getByRole("menuitem", { name: "Delete" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Delete Weeknight chicken curry?",
      });
      expect(within(dialog).getByText("This also takes it off your plan.")).toBeInTheDocument();

      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(backend.requestsTo("DELETE /api/recipes/:id")).toHaveLength(0);
      expect(screen.getByRole("heading", { name: "Weeknight chicken curry" })).toBeVisible();
    });

    it("deletes once confirmed, then returns to the recipe list", async () => {
      const backend = mockBackend({
        "GET /api/recipes/:id": curry,
        "DELETE /api/recipes/:id": undefined,
        "GET /api/recipes": page([]),
        "GET /api/recipes/facets": { tags: [], on_sale: null, ingredients: [] },
      });
      const { user } = renderApp("/recipes/1");

      await openMore(user);
      await user.click(screen.getByRole("menuitem", { name: "Delete" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Delete Weeknight chicken curry?",
      });
      await user.click(within(dialog).getByRole("button", { name: "Delete" }));

      expect(
        await screen.findByRole("heading", { name: "Your recipe box is empty" }),
      ).toBeInTheDocument();
      expect(backend.requestsTo("DELETE /api/recipes/:id")[0].params.id).toBe("1");
    });

    it("says so when the delete did not happen, rather than nothing at all", async () => {
      // Confirming a warning about the plan and then seeing no change is
      // indistinguishable from a tap that missed the button.
      mockBackend({
        "GET /api/recipes/:id": curry,
        "DELETE /api/recipes/:id": new HttpError(503, "Server is restarting"),
      });
      const { user } = renderApp("/recipes/1");

      await openMore(user);
      await user.click(screen.getByRole("menuitem", { name: "Delete" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Delete Weeknight chicken curry?",
      });
      await user.click(within(dialog).getByRole("button", { name: "Delete" }));

      expect(await screen.findByText("Server is restarting")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Weeknight chicken curry" })).toBeVisible();
    });
  });

  describe("the per-serving card", () => {
    const NUTRITION = {
      servings: 4,
      per_serving: { kcal: 173.2, protein_g: 18.6, fat_g: 8.7, carbs_g: 5.4, sodium_mg: 650 },
      counted: 2,
      total_lines: 2,
      lines: [],
    };

    it("shows the calories and what is behind them, and opens the breakdown", async () => {
      mockBackend({
        "GET /api/recipes/:id/nutrition": NUTRITION,
        "GET /api/recipes/:id": curry,
      });
      const { user } = renderApp("/recipes/1");

      expect(await screen.findByText("Per serving")).toBeInTheDocument();
      expect(screen.getByText("173 kcal")).toBeInTheDocument();
      expect(
        screen.getByText("19 g protein · 9 g fat · 5 g carbs · 650 mg sodium."),
      ).toBeInTheDocument();
      const breakdown = screen.getByText("Nutrition breakdown").closest("details")!;
      expect(breakdown).not.toHaveAttribute("open");

      await user.click(screen.getByRole("button", { name: "Breakdown" }));

      expect(breakdown).toHaveAttribute("open");
    });

    it("is left out for a recipe with nothing measured", async () => {
      mockBackend({
        "GET /api/recipes/:id/nutrition": { ...NUTRITION, per_serving: null, counted: 0, total_lines: 0 },
        "GET /api/recipes/:id": curry,
      });
      renderApp("/recipes/1");

      await screen.findByRole("heading", { name: "Weeknight chicken curry" });
      expect(screen.queryByText("Per serving")).not.toBeInTheDocument();
    });
  });

  describe("on a phone", () => {
    const STORE = { location_id: "1", name: "Kroger - Riverside", address: "", chain: "KROGER" };

    it("puts Edit in the top row as an icon, and says each line short", async () => {
      setViewportWidth(390);
      mockBackend({
        "GET /api/recipes/:id/cost": {
          store: STORE,
          total: 8.4,
          per_serving: 2.1,
          priced: 1,
          total_lines: 3,
          lines: [],
        },
        "GET /api/recipes/:id/nutrition": {
          servings: 4,
          per_serving: { kcal: 173.2, protein_g: 18.6, fat_g: 8.7, carbs_g: 5.4, sodium_mg: 650 },
          counted: 2,
          total_lines: 2,
          lines: [],
        },
        "GET /api/recipes/:id": curry,
        "GET /api/meal-plan": [
          plannedMeal({
            plan_date: toISODate(new Date()),
            meal: "dinner",
            recipe: recipeSummary({ id: 1 }),
          }),
        ],
      });
      renderApp("/recipes/1");

      expect(await screen.findByText("On the plan · tonight")).toBeInTheDocument();
      const edits = screen.getAllByRole("link", { name: "Edit" });
      expect(edits).toHaveLength(1);
      expect(edits[0]).toHaveAttribute("href", "/recipes/1/edit");
      expect(edits[0].textContent).toBe("");
      expect(screen.getByRole("button", { name: "More actions" })).toBeInTheDocument();

      expect(screen.getByText("Cost")).toBeInTheDocument();
      expect(screen.queryByText(/Cost at/)).not.toBeInTheDocument();
      expect(screen.getByText("$8.40 for 4 · 1 of 3 priced")).toBeInTheDocument();
      expect(screen.getByText("19 g protein")).toBeInTheDocument();
    });
  });
});
