import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../App";
import { RecipeCard } from "../components/RecipeCard";
import { HttpError, mockBackend, type MockRequest, type RouteHandler, type Routes } from "../test/backend";
import { page, plannedMeal, recipe, recipeSummary, tagCount } from "../test/fixtures";
import { renderApp, renderInRouter } from "../test/render";

const curry = recipeSummary({
  id: 1,
  title: "Weeknight chicken curry",
  description: "Fast and warming.",
  tags: ["quick", "dinner"],
});
const bread = recipeSummary({
  id: 2,
  title: "Banana bread",
  description: "A classic loaf.",
  tags: ["baking"],
});

/** What the filter row is built from, with pricing off unless a test says otherwise. */
const FACETS = {
  tags: [tagCount("dinner", 12), tagCount("quick", 9), tagCount("baking", 3)],
  on_sale: null,
  ingredients: [],
};

const NO_SUGGESTIONS = { ingredients: [], tags: [], recipes: [] };

/**
 * The page asks for a page of recipes and for the filter row's facets, and
 * the search box asks for recent searches and suggestions, so every test
 * needs those answered.
 */
function recipesBackend(
  recipes: RouteHandler | object,
  facets: unknown = FACETS,
  routes: Routes = {},
) {
  return mockBackend({
    "GET /api/recipes/facets": facets,
    "GET /api/recipes": recipes,
    "GET /api/recipes/suggest": NO_SUGGESTIONS,
    "GET /api/recipes/searches": [],
    "POST /api/recipes/searches": undefined,
    ...routes,
  });
}

/** The cards on screen, by their titles, in order. */
function cardTitles(): string[] {
  const list = screen.queryByRole("list", { name: "Recipes" });
  if (!list) return [];
  return within(list)
    .queryAllByRole("heading")
    .map((h) => h.textContent ?? "");
}

/** A card, found by its title. */
function card(title: string): HTMLElement {
  return screen.getByRole("heading", { name: title }).closest("li")!;
}

/**
 * The page's own requests for the grid, leaving out the one-recipe asks
 * that count the box and the removals the empty state offers.
 */
function listRequests(backend: { requestsTo(p: string): MockRequest[] }): MockRequest[] {
  return backend
    .requestsTo("GET /api/recipes")
    .filter((r) => r.searchParams.get("per_page") !== "1");
}

function lastListRequest(backend: { requestsTo(p: string): MockRequest[] }): MockRequest {
  const requests = listRequests(backend);
  return requests[requests.length - 1];
}

/**
 * Requests for one recipe. The ":id" pattern also matches the literal paths
 * beside it (facets, suggest, searches), so they are told apart by path.
 */
function recipeRequests(backend: { requestsTo(p: string): MockRequest[] }, id: number) {
  return backend.requestsTo("GET /api/recipes/:id").filter((r) => r.path === `/api/recipes/${id}`);
}

function searchBox(): HTMLElement {
  return screen.getByRole("combobox", { name: "Search recipes" });
}

function sortMenu(): HTMLElement {
  return screen.getByRole("combobox", { name: "Sort" });
}

function filters(): HTMLElement {
  return screen.getByRole("group", { name: "Filters" });
}

function filter(name: string | RegExp): HTMLElement {
  return within(filters()).getByRole("button", { name });
}

/** The count at the end of the filter row, of the results on screen. */
function resultLine(): string {
  return filters().parentElement?.querySelector("p")?.textContent ?? "";
}

type User = ReturnType<typeof userEvent.setup>;

/** Opens the sort menu and reads its options. */
async function sortOptions(user: User): Promise<string[]> {
  await user.click(sortMenu());
  const options = (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
  await user.keyboard("{Escape}");
  return options;
}

async function chooseSort(user: User, name: string) {
  await user.click(sortMenu());
  await user.click(await screen.findByRole("option", { name }));
}

/** Checks a tag in the Tags popover, then closes it. */
async function pickTag(user: User, name: string) {
  await user.click(filter(/^Tags/));
  const tags = await screen.findByRole("dialog", { name: "Tags" });
  await user.click(within(tags).getByRole("checkbox", { name }));
  await user.keyboard("{Escape}");
}

/** Where the app is, for tests about what the URL carries. */
function Where() {
  const { search } = useLocation();
  return <output aria-label="Location">{search}</output>;
}

function renderWithLocation(route: string) {
  return renderInRouter(
    <>
      <App />
      <Where />
    </>,
    route,
  );
}

function location(): URLSearchParams {
  return new URLSearchParams(screen.getByRole("status", { name: "Location" }).textContent ?? "");
}

describe("RecipesPage", () => {
  describe("the header", () => {
    it("names the page and counts the box beside it", async () => {
      recipesBackend(page([curry, bread], { total: 60 }));
      renderApp("/recipes");

      const heading = await screen.findByRole("heading", { level: 1, name: "Recipes" });
      await waitFor(() => expect(heading.nextElementSibling).toHaveTextContent("60 recipes"));
    });

    it("leaves the count out until it is known", async () => {
      recipesBackend(() => new Promise(() => {}));
      renderApp("/recipes");

      const heading = await screen.findByRole("heading", { level: 1, name: "Recipes" });
      expect(heading.nextElementSibling).toBeNull();
    });

    it("counts the whole box while a search is applied", async () => {
      // The filter row counts the matches; the header keeps saying how many
      // recipes there are, even when the page opens filtered.
      recipesBackend((req) =>
        req.searchParams.get("tag") ? page([curry]) : page([curry], { total: 33 }),
      );
      renderApp("/recipes?tag=dinner");

      expect(await screen.findByText("33 recipes")).toBeInTheDocument();
      expect(resultLine()).toBe("1 recipe");
    });

    it("offers no other buttons beside Add recipe", async () => {
      recipesBackend(page([curry]));
      renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      expect(screen.queryByRole("link", { name: /find online/i })).toBeNull();
      expect(screen.queryByRole("link", { name: /new recipe/i })).toBeNull();
      expect(screen.getByRole("button", { name: "Add recipe" })).toBeInTheDocument();
    });
  });

  describe("Add recipe", () => {
    it("opens a menu of the four ways to add a recipe", async () => {
      recipesBackend(page([curry]));
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      await user.click(screen.getByRole("button", { name: "Add recipe" }));

      const menu = await screen.findByRole("menu");
      expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
        "Paste a linkFrom any recipe site",
        "Search the webCompare a dozen versions",
        "Paste textFrom an email or a note",
        "Start blankType it in yourself",
      ]);
    });

    it("makes each way a link, so it can open in a new tab", async () => {
      recipesBackend(page([curry]));
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      await user.click(screen.getByRole("button", { name: "Add recipe" }));

      const menu = await screen.findByRole("menu");
      expect(within(menu).getAllByRole("menuitem").map((item) => item.getAttribute("href"))).toEqual([
        "/recipes/new?import=link",
        "/recipes/search",
        "/recipes/new?import=text",
        "/recipes/new",
      ]);
    });

    it.each([
      ["Paste a link", "Recipe link"],
      ["Paste text", "Recipe text"],
    ])("goes to the form ready to %s", async (way, field) => {
      recipesBackend(page([curry]), FACETS, { "GET /api/recipes/tags": [] });
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      await user.click(screen.getByRole("button", { name: "Add recipe" }));
      await user.click(await screen.findByRole("menuitem", { name: new RegExp(`^${way}`) }));

      expect(await screen.findByRole("heading", { level: 1, name: "New recipe" })).toBeInTheDocument();
      expect(screen.getByLabelText(field)).toHaveFocus();
    });

    it("goes to the web search", async () => {
      recipesBackend(page([curry]));
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      await user.click(screen.getByRole("button", { name: "Add recipe" }));
      await user.click(await screen.findByRole("menuitem", { name: /^Search the web/ }));

      expect(await screen.findByRole("heading", { level: 1, name: /find a recipe/i })).toBeInTheDocument();
    });

    it("starts a blank recipe at its title", async () => {
      recipesBackend(page([curry]), FACETS, { "GET /api/recipes/tags": [] });
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      await user.click(screen.getByRole("button", { name: "Add recipe" }));
      await user.click(await screen.findByRole("menuitem", { name: /^Start blank/ }));

      expect(await screen.findByRole("heading", { level: 1, name: "New recipe" })).toBeInTheDocument();
      expect(screen.getByLabelText("Title")).toHaveFocus();
    });
  });

  describe("cards", () => {
    it("lists a page of recipes with the count of what matched", async () => {
      recipesBackend(page([curry, bread], { total: 87 }));
      renderApp("/recipes");

      expect(await screen.findByText("Weeknight chicken curry")).toBeInTheDocument();
      expect(cardTitles()).toEqual(["Weeknight chicken curry", "Banana bread"]);
      // The whole point of `total`: 87 match, 2 fetched.
      expect(resultLine()).toBe("87 recipes");
    });

    it("shows the time, servings and cost a serving", async () => {
      const bowls = recipeSummary({
        id: 3,
        title: "Korean ground turkey bowls",
        prep_minutes: 5,
        cook_minutes: 15,
        servings: 6,
        serving_cost: { per_serving: 1.24, priced: 7, total_lines: 8 },
      });
      recipesBackend(page([bowls, { ...bread, serving_cost: null }]));
      renderApp("/recipes");
      await screen.findByText("Korean ground turkey bowls");

      expect(within(card("Korean ground turkey bowls")).getByText("20 min · serves 6")).toBeInTheDocument();
      expect(
        within(card("Korean ground turkey bowls")).getByText("$1.24 a serving, 7 of 8 priced"),
      ).toBeInTheDocument();
      // Nothing priced says nothing, rather than a zero.
      expect(card("Banana bread")).not.toHaveTextContent("$");
      expect(card("Banana bread")).not.toHaveTextContent("a serving");
    });

    it("leaves out a time line with nothing to say", async () => {
      recipesBackend(
        page([recipeSummary({ id: 4, title: "Toast", prep_minutes: null, cook_minutes: null, servings: null })]),
      );
      renderApp("/recipes");
      await screen.findByText("Toast");

      expect(card("Toast").querySelectorAll("p")).toHaveLength(0);
    });

    it("never says how much off a recipe is", async () => {
      recipesBackend(page([{ ...curry, sale_percent: 24 }, bread]), { ...FACETS, on_sale: 1 });
      renderApp("/recipes");
      await screen.findByText(curry.title);

      expect(screen.queryByText(/% off/)).not.toBeInTheDocument();
    });

    it("leaves descriptions and tags to the recipe's own page", async () => {
      recipesBackend(page([curry]));
      renderApp("/recipes");
      await screen.findByText(curry.title);

      expect(card(curry.title)).not.toHaveTextContent("Fast and warming");
      expect(card(curry.title)).not.toHaveTextContent("quick");
    });

    it("links each card's title to its recipe", async () => {
      recipesBackend(page([curry, bread]));
      renderApp("/recipes");
      await screen.findByText("Banana bread");

      expect(within(card("Banana bread")).getByRole("link", { name: "Banana bread" })).toHaveAttribute(
        "href",
        "/recipes/2",
      );
    });

    it.each([
      [{ kind: "planned", day: "Tue" } as const, "On the plan · Tue"],
      [{ kind: "picked" } as const, "Picked for this week"],
      [{ kind: "suggested" } as const, "Suggested"],
    ])("marks a recipe in this week (%o)", (mark, words) => {
      renderInRouter(<RecipeCard recipe={curry} mark={mark} onOpen={() => {}} />);

      expect(screen.getByText(words)).toBeInTheDocument();
    });

    it("keeps an action of its own beside the link", async () => {
      const { user } = renderInRouter(
        <RecipeCard
          recipe={curry}
          onOpen={() => {}}
          action={<button type="button">Add to this week</button>}
        />,
      );

      const add = screen.getByRole("button", { name: "Add to this week" });
      expect(add.closest("a")).toBeNull();
      await user.click(add);
      expect(screen.getByRole("link", { name: curry.title })).toBeInTheDocument();
    });
  });

  describe("sort", () => {
    it("offers the four sorts, in order, A to Z first", async () => {
      const backend = recipesBackend(page([curry]), { ...FACETS, on_sale: 0 });
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      expect(sortMenu()).toHaveTextContent("A to Z");
      expect(await sortOptions(user)).toEqual([
        "Recently added",
        "A to Z",
        "Recently cooked",
        "Biggest sale",
      ]);

      await chooseSort(user, "Recently cooked");
      await waitFor(() => expect(lastListRequest(backend).searchParams.get("sort")).toBe("cooked"));
    });

    it("hides Biggest sale and On sale today without sale data (pricing off or Kroger down)", async () => {
      recipesBackend(page([curry]), { ...FACETS, on_sale: null });
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      expect(await sortOptions(user)).toEqual(["Recently added", "A to Z", "Recently cooked"]);
      expect(within(filters()).queryByRole("button", { name: "On sale today" })).toBeNull();
    });

    it("opens with the sort the URL names", async () => {
      const backend = recipesBackend(page([curry]));
      renderApp("/recipes?sort=newest");
      await screen.findByText("Weeknight chicken curry");

      expect(sortMenu()).toHaveTextContent("Recently added");
      expect(lastListRequest(backend).searchParams.get("sort")).toBe("newest");
    });

    it("puts a Biggest sale bookmark back to A to Z without sale data", async () => {
      const backend = recipesBackend(page([curry]), { ...FACETS, on_sale: null });
      renderApp("/recipes?sort=sale");
      await screen.findByText("Weeknight chicken curry");

      await waitFor(() => expect(lastListRequest(backend).searchParams.get("sort")).toBe("title"));
      expect(sortMenu()).toHaveTextContent("A to Z");
    });
  });

  describe("filters", () => {
    it("filters by meal, and names the meal on its pill and in the count", async () => {
      const backend = recipesBackend((req) =>
        req.searchParams.get("meal") === "dinner" ? page([curry], { total: 40 }) : page([curry, bread]),
      );
      const { user } = renderApp("/recipes");
      await screen.findByText("Banana bread");
      expect(filter("Meal")).toHaveAttribute("aria-pressed", "false");

      await user.click(filter("Meal"));
      expect(
        (await screen.findAllByRole("menuitemradio")).map((item) => item.textContent),
      ).toEqual(["Any meal", "Breakfast", "Lunch", "Dinner", "Snack"]);
      expect(screen.getByRole("menuitemradio", { name: "Any meal" })).toBeChecked();
      await user.click(screen.getByRole("menuitemradio", { name: "Dinner" }));

      await waitFor(() => expect(cardTitles()).toEqual(["Weeknight chicken curry"]));
      expect(lastListRequest(backend).searchParams.get("meal")).toBe("dinner");
      expect(filter("Dinner")).toHaveAttribute("aria-pressed", "true");
      expect(resultLine()).toBe("40 dinners");

      await user.click(filter("Dinner"));
      // The menu says which meal is on, as the pill does.
      expect(await screen.findByRole("menuitemradio", { name: "Dinner" })).toBeChecked();
      expect(screen.getByRole("menuitemradio", { name: "Any meal" })).not.toBeChecked();
      await user.click(screen.getByRole("menuitemradio", { name: "Any meal" }));
      await waitFor(() => expect(cardTitles()).toEqual(["Weeknight chicken curry", "Banana bread"]));
      expect(filter("Meal")).toHaveAttribute("aria-pressed", "false");
    });

    it("keeps to 30 minutes or less, and lets go again", async () => {
      const backend = recipesBackend((req) =>
        req.searchParams.get("max_minutes") ? page([curry]) : page([curry, bread]),
      );
      const { user } = renderApp("/recipes");
      await screen.findByText("Banana bread");

      await user.click(filter("30 min or less"));

      await waitFor(() => expect(cardTitles()).toEqual(["Weeknight chicken curry"]));
      expect(lastListRequest(backend).searchParams.get("max_minutes")).toBe("30");
      expect(filter("30 min or less")).toHaveAttribute("aria-pressed", "true");

      await user.click(filter("30 min or less"));
      await waitFor(() => expect(lastListRequest(backend).searchParams.get("max_minutes")).toBe(null));
      expect(filter("30 min or less")).toHaveAttribute("aria-pressed", "false");
    });

    it("names a bookmark's own time on the pill, and lets it go for the quick 30 after", async () => {
      const backend = recipesBackend(page([curry]));
      const { user } = renderApp("/recipes?time=45");
      await screen.findByText("Weeknight chicken curry");
      expect(lastListRequest(backend).searchParams.get("max_minutes")).toBe("45");
      expect(filter("45 min or less")).toHaveAttribute("aria-pressed", "true");

      await user.click(filter("45 min or less"));
      await waitFor(() => expect(lastListRequest(backend).searchParams.get("max_minutes")).toBe(null));
      expect(filter("30 min or less")).toHaveAttribute("aria-pressed", "false");

      await user.click(filter("30 min or less"));
      await waitFor(() => expect(lastListRequest(backend).searchParams.get("max_minutes")).toBe("30"));
      expect(filter("30 min or less")).toHaveAttribute("aria-pressed", "true");
    });

    it("toggles On sale today, the same search as the box's on sale token", async () => {
      const backend = recipesBackend(
        (req) => (req.searchParams.get("on_sale") === "true" ? page([curry]) : page([curry, bread])),
        { ...FACETS, on_sale: 1 },
      );
      const { user } = renderApp("/recipes");
      await screen.findByText("Banana bread");

      await user.click(await within(filters()).findByRole("button", { name: "On sale today" }));

      await waitFor(() => expect(cardTitles()).toEqual(["Weeknight chicken curry"]));
      expect(lastListRequest(backend).searchParams.get("on_sale")).toBe("true");
      expect(filter("On sale today")).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("button", { name: "Remove on sale" })).toBeInTheDocument();
      // Filtering leaves the order alone.
      expect(lastListRequest(backend).searchParams.get("sort")).toBe("title");

      await chooseSort(user, "Biggest sale");
      await waitFor(() => expect(lastListRequest(backend).searchParams.get("sort")).toBe("sale"));
      expect(lastListRequest(backend).searchParams.get("on_sale")).toBe("true");
      expect(lastListRequest(backend).searchParams.get("page")).toBe("1");

      await user.click(filter("On sale today"));
      await waitFor(() => expect(lastListRequest(backend).searchParams.get("on_sale")).toBe(null));
    });

    it("lists every tag with its count, most searched first, and adds the one checked", async () => {
      const backend = recipesBackend((req) =>
        req.searchParams.get("tag") === "dinner" ? page([curry]) : page([curry, bread]),
      );
      const { user } = renderApp("/recipes");
      await screen.findByText("Banana bread");
      expect(filter("Tags")).toHaveAttribute("aria-pressed", "false");

      await user.click(filter("Tags"));
      const tags = await screen.findByRole("dialog", { name: "Tags" });
      expect(within(tags).getAllByRole("checkbox")).toHaveLength(3);
      for (const name of ["dinner", "quick", "baking"]) {
        expect(within(tags).getByRole("checkbox", { name })).not.toBeChecked();
      }
      // In the facets' order, each with its count.
      expect(tags).toHaveTextContent(/dinner\s*12\s*quick\s*9\s*baking\s*3/);
      await user.click(within(tags).getByRole("checkbox", { name: "dinner" }));
      await user.keyboard("{Escape}");

      await waitFor(() => expect(cardTitles()).toEqual(["Weeknight chicken curry"]));
      expect(lastListRequest(backend).searchParams.getAll("tag")).toEqual(["dinner"]);
      expect(filter("Tags · 1")).toHaveAttribute("aria-pressed", "true");
      // Checked, it lives in the box too, and the facets are asked within it.
      expect(screen.getByRole("button", { name: "Remove dinner" })).toBeInTheDocument();
      const facets = backend.requestsTo("GET /api/recipes/facets");
      expect(facets[facets.length - 1].searchParams.getAll("tag")).toEqual(["dinner"]);
    });

    it("unchecks a tag to take it out of the search", async () => {
      const backend = recipesBackend((req) =>
        req.searchParams.get("tag") ? page([curry]) : page([curry, bread]),
      );
      const { user } = renderApp("/recipes?tag=dinner");
      await screen.findByText("Weeknight chicken curry");

      await user.click(filter("Tags · 1"));
      const tags = await screen.findByRole("dialog", { name: "Tags" });
      expect(within(tags).getByRole("checkbox", { name: "dinner" })).toBeChecked();
      await user.click(within(tags).getByRole("checkbox", { name: "dinner" }));

      await waitFor(() => expect(lastListRequest(backend).searchParams.getAll("tag")).toEqual([]));
    });

    it("still offers a chosen tag the facets no longer list", async () => {
      // An old bookmark's tag, renamed away since: it can still be unchecked.
      recipesBackend(page([]), FACETS);
      const { user } = renderApp("/recipes?tag=gone");
      await screen.findByRole("heading", { name: "No matches" });

      await user.click(filter("Tags · 1"));
      const tags = await screen.findByRole("dialog", { name: "Tags" });
      expect(within(tags).getByRole("checkbox", { name: "gone" })).toBeChecked();
    });

    it("carries the meal and time in the URL, and a reload restores them", async () => {
      recipesBackend(page([curry]));
      const first = renderWithLocation("/recipes");
      await screen.findByText("Weeknight chicken curry");

      await first.user.click(filter("Meal"));
      await first.user.click(await screen.findByRole("menuitemradio", { name: "Dinner" }));
      await first.user.click(filter("30 min or less"));

      await waitFor(() => expect(location().get("time")).toBe("30"));
      expect(location().get("meal")).toBe("dinner");
      const url = `/recipes?${location().toString()}`;
      first.unmount();

      const backend = recipesBackend(page([curry]));
      render(
        <MemoryRouter initialEntries={[url]}>
          <App />
        </MemoryRouter>,
      );
      await screen.findByText("Weeknight chicken curry");
      expect(filter("Dinner")).toHaveAttribute("aria-pressed", "true");
      expect(filter("30 min or less")).toHaveAttribute("aria-pressed", "true");
      expect(lastListRequest(backend).searchParams.get("meal")).toBe("dinner");
      expect(lastListRequest(backend).searchParams.get("max_minutes")).toBe("30");
    });

    it("keeps the meal and time when the box's Clear empties it", async () => {
      const backend = recipesBackend(page([curry]));
      const { user } = renderApp("/recipes?tag=quick&q=curry");
      await screen.findByText("Weeknight chicken curry");
      await user.click(filter("Meal"));
      await user.click(await screen.findByRole("menuitemradio", { name: "Dinner" }));
      await user.click(filter("30 min or less"));
      await waitFor(() => expect(lastListRequest(backend).searchParams.get("max_minutes")).toBe("30"));

      await user.click(screen.getByRole("button", { name: "Clear" }));

      await waitFor(() => expect(lastListRequest(backend).searchParams.getAll("tag")).toEqual([]));
      const request = lastListRequest(backend);
      expect(request.searchParams.get("q")).toBe(null);
      expect(request.searchParams.get("meal")).toBe("dinner");
      expect(request.searchParams.get("max_minutes")).toBe("30");
      // Clear leaves the box focused with its list open, which hides the page behind it.
      await user.keyboard("{Escape}");
      expect(filter("Dinner")).toHaveAttribute("aria-pressed", "true");
      expect(filter("30 min or less")).toHaveAttribute("aria-pressed", "true");
    });

    it("shows the pills together once the facets answer, so On sale today never pushes Tags along", async () => {
      let answer: (facets: unknown) => void = () => {};
      recipesBackend(page([curry]), () => new Promise((resolve) => (answer = resolve)));
      renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      expect(screen.queryByRole("group", { name: "Filters" })).toBeNull();
      answer({ ...FACETS, on_sale: 1 });

      const pills = await screen.findByRole("group", { name: "Filters" });
      expect(within(pills).getAllByRole("button").map((pill) => pill.textContent)).toEqual([
        "Meal",
        "30 min or less",
        "On sale today",
        "Tags",
      ]);
    });

    it("says the tags could not be loaded, rather than that there are none, and keeps the chosen ones", async () => {
      recipesBackend(page([curry]), new HttpError(500, "No facets for you"));
      const { user } = renderApp("/recipes?tag=dinner");
      await screen.findByText("Weeknight chicken curry");

      await user.click(filter("Tags · 1"));
      const tags = await screen.findByRole("dialog", { name: "Tags" });
      expect(within(tags).getByText("Couldn't load the tags.")).toBeInTheDocument();
      expect(within(tags).queryByText("No tags yet.")).toBeNull();
      expect(within(tags).getByRole("checkbox", { name: "dinner" })).toBeChecked();
    });

    it("still lists recipes when the facets fail to load", async () => {
      recipesBackend(page([curry]), new HttpError(500, "No facets for you"));
      renderApp("/recipes");

      expect(await screen.findByText("Weeknight chicken curry")).toBeInTheDocument();
      expect(screen.queryByText(/Couldn't load/)).not.toBeInTheDocument();
      expect(screen.queryByText("No facets for you")).not.toBeInTheDocument();
    });
  });

  describe("search", () => {
    it("hands the search to the server and shows what comes back", async () => {
      // Searching in the browser would only ever see the page it had loaded, so
      // the query goes to the server and the results are whatever it returns.
      const backend = recipesBackend((req) =>
        req.searchParams.get("q") === "coconut" ? page([curry]) : page([curry, bread]),
      );
      const { user } = renderApp("/recipes");
      await screen.findByText("Banana bread");

      await user.type(searchBox(), "coconut");
      // Done with the suggestions: while they are open they are all that is read.
      await user.keyboard("{Escape}");

      await waitFor(() => expect(cardTitles()).toEqual(["Weeknight chicken curry"]));
      expect(lastListRequest(backend).searchParams.get("q")).toBe("coconut");
      expect(resultLine()).toBe("1 recipe");
      expect(screen.getByText("2 recipes")).toBeInTheDocument();
    });

    it("debounces typing instead of asking on every keystroke", async () => {
      const backend = recipesBackend(page([curry]));
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      await user.type(searchBox(), "curry");

      await waitFor(() => expect(lastListRequest(backend).searchParams.get("q")).toBe("curry"));
      // One request for the initial load and one for the settled query; a
      // request per letter would be six.
      expect(backend.requestsTo("GET /api/recipes").length).toBeLessThan(6);
    });

    it("sends the typing and a checked tag together", async () => {
      const backend = recipesBackend((req) =>
        req.searchParams.get("q") || req.searchParams.get("tag")
          ? page([])
          : page([curry, bread]),
      );
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      await pickTag(user, "baking");
      await user.type(searchBox(), "chicken");

      await waitFor(() => {
        const request = lastListRequest(backend);
        expect(request.searchParams.get("q")).toBe("chicken");
        expect(request.searchParams.get("tag")).toBe("baking");
      });
      expect(await screen.findByText("No recipes match baking · “chicken”.")).toBeInTheDocument();
    });

    it("keeps the count with the results it counts while a search is in flight", async () => {
      // Otherwise the count pairs the query the user just typed with the total
      // from before it, for a search nothing has counted yet.
      let answer: (value: unknown) => void = () => {};
      const backend = recipesBackend((req) =>
        req.searchParams.get("q")
          ? new Promise((resolve) => (answer = resolve))
          : page([curry, bread], { total: 31 }),
      );
      const { user } = renderApp("/recipes");
      await screen.findByText("31 recipes", { selector: "header *" });

      await user.type(searchBox(), "zuppa");
      await user.keyboard("{Escape}");
      await waitFor(() => expect(backend.requestsTo("GET /api/recipes")).toHaveLength(2));

      expect(resultLine()).toBe("31 recipes");

      answer(page([curry], { total: 1 }));
      await waitFor(() => expect(resultLine()).toBe("1 recipe"));
      expect(screen.getByText("31 recipes", { selector: "header *" })).toBeInTheDocument();
    });

    it("opens an old bookmark with its search in the box", async () => {
      const backend = recipesBackend(page([curry]));
      renderApp("/recipes?q=curry&tag=dinner");

      expect(await screen.findByText("Weeknight chicken curry")).toBeInTheDocument();
      const request = lastListRequest(backend);
      expect(request.searchParams.get("q")).toBe("curry");
      expect(request.searchParams.getAll("tag")).toEqual(["dinner"]);
      expect(screen.getByRole("button", { name: "Remove dinner" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Remove “curry”" })).toBeInTheDocument();
      expect(searchBox()).toHaveValue("");
    });

    it("names ingredient tokens from the facets", async () => {
      // The URL carries only the key; the server knows what the owner calls it.
      const backend = recipesBackend(page([curry]), {
        ...FACETS,
        ingredients: [{ key: "chicken-thigh", name: "chicken thighs" }],
      });
      renderApp("/recipes?ing=chicken-thigh");

      expect(
        await screen.findByRole("button", { name: "Remove chicken thighs" }),
      ).toBeInTheDocument();
      expect(lastListRequest(backend).searchParams.getAll("ingredient")).toEqual(["chicken-thigh"]);
    });

    it("names a token for an ingredient merged away since, under the key it holds", async () => {
      // The facets answer under the key the page asked with, so an old bookmark's
      // token takes the name of the ingredient it became.
      const backend = recipesBackend(page([curry]), {
        ...FACETS,
        ingredients: [{ key: "ground-cumin", name: "cumin" }],
      });
      renderApp("/recipes?ing=ground-cumin");

      expect(await screen.findByRole("button", { name: "Remove cumin" })).toBeInTheDocument();
      expect(lastListRequest(backend).searchParams.getAll("ingredient")).toEqual(["ground-cumin"]);
    });
  });

  describe("search history", () => {
    it("records the search when a recipe is opened from it", async () => {
      const backend = recipesBackend(page([curry]), FACETS, { "GET /api/recipes/:id": recipe({ id: 1 }) });
      const { user } = renderApp("/recipes?tag=dinner&sale=1");
      await screen.findByText("Weeknight chicken curry");

      await user.click(screen.getByRole("link", { name: curry.title }));

      await waitFor(() => expect(backend.requestsTo("POST /api/recipes/searches")).toHaveLength(1));
      expect(backend.requestsTo("POST /api/recipes/searches")[0].body).toEqual({
        text: "",
        tags: ["dinner"],
        ingredients: [],
        on_sale: true,
      });
      await waitFor(() => expect(recipeRequests(backend, 1)).toHaveLength(1));
    });

    it("records the typing the results answer, as the search's text", async () => {
      const backend = recipesBackend(
        (req) => (req.searchParams.get("q") ? page([curry]) : page([curry, bread])),
        FACETS,
        { "GET /api/recipes/:id": recipe({ id: 1 }) },
      );
      const { user } = renderApp("/recipes");
      await screen.findByText("Banana bread");
      await user.type(searchBox(), "curry");
      await user.keyboard("{Escape}");
      await waitFor(() => expect(cardTitles()).toEqual(["Weeknight chicken curry"]));

      await user.click(screen.getByRole("link", { name: curry.title }));

      await waitFor(() => expect(backend.requestsTo("POST /api/recipes/searches")).toHaveLength(1));
      expect(backend.requestsTo("POST /api/recipes/searches")[0].body).toEqual({
        text: "curry",
        tags: [],
        ingredients: [],
        on_sale: false,
      });
    });

    it("records the box's tokens when a recipe is opened from its suggestions", async () => {
      const backend = recipesBackend(page([curry, bread]), FACETS, {
        "GET /api/recipes/suggest": { ...NO_SUGGESTIONS, recipes: [{ id: 2, title: "Banana bread" }] },
        "GET /api/recipes/:id": recipe({ id: 2, title: "Banana bread" }),
      });
      const { user } = renderApp("/recipes?tag=baking");
      await screen.findByText("Banana bread");

      await user.type(searchBox(), "bana");
      await user.click(await screen.findByRole("option", { name: /Banana bread/ }));

      await waitFor(() => expect(recipeRequests(backend, 2)).toHaveLength(1));
      // The typing was finding the recipe, not searching: only the tokens count.
      expect(backend.requestsTo("POST /api/recipes/searches").map((r) => r.body)).toEqual([
        { text: "", tags: ["baking"], ingredients: [], on_sale: false },
      ]);
    });

    it("does not record anything when no search is applied", async () => {
      const backend = recipesBackend(page([curry]), FACETS, { "GET /api/recipes/:id": recipe({ id: 1 }) });
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      await user.click(screen.getByRole("link", { name: curry.title }));

      await waitFor(() => expect(recipeRequests(backend, 1)).toHaveLength(1));
      expect(backend.requestsTo("POST /api/recipes/searches")).toHaveLength(0);
    });

    it("still opens the recipe when the search could not be recorded", async () => {
      const backend = recipesBackend(page([curry]), FACETS, {
        "POST /api/recipes/searches": new HttpError(500, "History is down"),
        "GET /api/recipes/:id": recipe({ id: 1, title: "Weeknight chicken curry" }),
      });
      const { user } = renderApp("/recipes?tag=dinner");
      await screen.findByText("Weeknight chicken curry");

      await user.click(screen.getByRole("link", { name: curry.title }));

      expect(
        await screen.findByRole("heading", { level: 1, name: curry.title }),
      ).toBeInTheDocument();
      expect(backend.requestsTo("POST /api/recipes/searches")).toHaveLength(1);
      expect(screen.queryByText("History is down")).not.toBeInTheDocument();
    });
  });

  describe("when nothing matches", () => {
    it("offers the removal that brings results back", async () => {
      // Dinner and on sale together match nothing; on sale alone matches
      // nothing either, but dinner alone matches one.
      const backend = recipesBackend((req) => {
        const dinner = req.searchParams.get("tag") === "dinner";
        const sale = req.searchParams.get("on_sale") === "true";
        if (dinner && sale) return page([]);
        if (sale) return page([], { total: 0 });
        if (dinner) return page([curry]);
        return page([curry, bread]);
      });
      const { user } = renderApp("/recipes?tag=dinner&sale=1");

      expect(await screen.findByText("No recipes match dinner · on sale.")).toBeInTheDocument();
      const remove = await screen.findByRole("button", { name: "Remove “on sale” to see 1" });

      await user.click(remove);

      await waitFor(() => expect(cardTitles()).toEqual(["Weeknight chicken curry"]));
      expect(lastListRequest(backend).searchParams.get("on_sale")).toBe(null);
      expect(lastListRequest(backend).searchParams.getAll("tag")).toEqual(["dinner"]);
      expect(screen.queryByRole("button", { name: "Remove on sale" })).not.toBeInTheDocument();
    });

    it("offers to drop a tag no recipe carries any more", async () => {
      // An old search, opened from history or a bookmark, naming a tag that
      // has since been renamed away.
      recipesBackend((req) => {
        const tags = req.searchParams.getAll("tag");
        if (tags.includes("gone")) return page([]);
        return tags.includes("dinner") ? page([curry]) : page([curry, bread]);
      });
      renderApp("/recipes?tag=dinner&tag=gone");

      expect(await screen.findByText("No recipes match dinner · gone.")).toBeInTheDocument();
      expect(
        await screen.findByRole("button", { name: "Remove “gone” to see 1" }),
      ).toBeInTheDocument();
    });

    it("offers the first removal that helps, in the box's order", async () => {
      // Dropping dinner leaves two on sale, dropping on sale leaves one
      // dinner: both help, and the box's first token is the one offered.
      recipesBackend((req) => {
        const dinner = req.searchParams.get("tag") === "dinner";
        const sale = req.searchParams.get("on_sale") === "true";
        if (dinner && sale) return page([]);
        if (sale) return page([curry, bread]);
        return page([curry]);
      });
      renderApp("/recipes?tag=dinner&sale=1");

      expect(
        await screen.findByRole("button", { name: "Remove “dinner” to see 2" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Remove “on sale”/ })).not.toBeInTheDocument();
    });

    it("offers Clear when no single removal brings anything back", async () => {
      const backend = recipesBackend((req) =>
        req.searchParams.get("q") || req.searchParams.get("tag")
          ? page([])
          : page([curry, bread]),
      );
      const { user } = renderApp("/recipes?q=zuppa&tag=dinner");
      expect(await screen.findByText("No recipes match dinner · “zuppa”.")).toBeInTheDocument();

      const clear = await screen.findByRole("button", { name: "Clear the search" });
      expect(screen.queryByRole("button", { name: /to see/ })).not.toBeInTheDocument();
      await user.click(clear);

      await waitFor(() =>
        expect(cardTitles()).toEqual(["Weeknight chicken curry", "Banana bread"]),
      );
      const request = lastListRequest(backend);
      expect(request.searchParams.get("q")).toBe(null);
      expect(request.searchParams.getAll("tag")).toEqual([]);
    });

    it("keeps the meal and time when Clear the search drops the rest", async () => {
      const backend = recipesBackend((req) =>
        req.searchParams.get("q") || req.searchParams.get("tag") ? page([]) : page([curry]),
      );
      const { user } = renderApp("/recipes?q=zuppa&tag=dinner");
      await screen.findByText("No matches");
      await user.click(filter("Meal"));
      await user.click(await screen.findByRole("menuitemradio", { name: "Dinner" }));
      await user.click(filter("30 min or less"));
      await waitFor(() => expect(lastListRequest(backend).searchParams.get("max_minutes")).toBe("30"));

      await user.click(await screen.findByRole("button", { name: "Clear the search" }));

      await waitFor(() => expect(cardTitles()).toEqual(["Weeknight chicken curry"]));
      const request = lastListRequest(backend);
      expect(request.searchParams.get("q")).toBe(null);
      expect(request.searchParams.getAll("tag")).toEqual([]);
      expect(request.searchParams.get("meal")).toBe("dinner");
      expect(request.searchParams.get("max_minutes")).toBe("30");
      expect(filter("Dinner")).toHaveAttribute("aria-pressed", "true");
      expect(filter("30 min or less")).toHaveAttribute("aria-pressed", "true");
    });

    it("offers Any meal and Any time when those filters are on", async () => {
      const backend = recipesBackend((req) =>
        req.searchParams.get("meal") || req.searchParams.get("max_minutes")
          ? page([])
          : page([curry, bread]),
      );
      const { user } = renderApp("/recipes?meal=breakfast&time=30");

      expect(
        await screen.findByText("No breakfasts match 30 min or less."),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Any time" })).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Any meal" }));

      await waitFor(() => expect(lastListRequest(backend).searchParams.get("meal")).toBe(null));
      expect(lastListRequest(backend).searchParams.get("max_minutes")).toBe("30");
    });

    it("says which meal has no recipes when the meal is all there is", async () => {
      recipesBackend((req) => (req.searchParams.get("meal") ? page([]) : page([curry])));
      renderApp("/recipes?meal=snack");

      expect(await screen.findByText("No recipes are marked for snack.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Any meal" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Any time" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Clear the search" })).toBeNull();
    });
  });

  describe("an empty box", () => {
    it("offers the four ways to add a recipe", async () => {
      recipesBackend(page([]), { ...FACETS, tags: [] });
      renderApp("/recipes");

      expect(
        await screen.findByRole("heading", { name: "Your recipe box is empty" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Paste a link" })).toHaveAttribute(
        "href",
        "/recipes/new?import=link",
      );
      expect(screen.getByRole("link", { name: "Search the web" })).toHaveAttribute(
        "href",
        "/recipes/search",
      );
      expect(screen.getByRole("link", { name: "Paste text" })).toHaveAttribute(
        "href",
        "/recipes/new?import=text",
      );
      expect(screen.getByRole("link", { name: "Start blank" })).toHaveAttribute(
        "href",
        "/recipes/new",
      );
      // Nothing to search, sort or filter: they would only be in the way.
      expect(screen.queryByRole("combobox", { name: "Search recipes" })).toBeNull();
      expect(screen.queryByRole("combobox", { name: "Sort" })).toBeNull();
      expect(screen.queryByRole("group", { name: "Filters" })).toBeNull();
    });
  });

  describe("more results", () => {
    it("loads the next page and appends it to what is already shown", async () => {
      const backend = recipesBackend((req) =>
        req.searchParams.get("page") === "2"
          ? page([bread], { total: 2, page: 2 })
          : page([curry], { total: 2, page: 1 }),
      );
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");
      expect(screen.getByText("Showing 1 of 2")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /load more/i }));

      expect(await screen.findByText("Banana bread")).toBeInTheDocument();
      expect(cardTitles()).toEqual(["Weeknight chicken curry", "Banana bread"]);
      expect(lastListRequest(backend).searchParams.get("page")).toBe("2");
    });

    it("asks for the next page in the same order and with the same search", async () => {
      const backend = recipesBackend((req) =>
        req.searchParams.get("page") === "2"
          ? page([bread], { total: 2, page: 2 })
          : page([curry], { total: 2, page: 1 }),
      );
      const { user } = renderApp("/recipes?tag=dinner&sort=newest&meal=dinner");
      await screen.findByText("Weeknight chicken curry");

      await user.click(screen.getByRole("button", { name: /load more/i }));

      await screen.findByText("Banana bread");
      const request = lastListRequest(backend);
      expect(request.searchParams.get("page")).toBe("2");
      expect(request.searchParams.get("sort")).toBe("newest");
      expect(request.searchParams.getAll("tag")).toEqual(["dinner"]);
      expect(request.searchParams.get("meal")).toBe("dinner");
    });

    it("drops the load-more button once everything is on screen", async () => {
      recipesBackend(page([curry, bread]));
      renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      expect(screen.queryByRole("button", { name: /load more/i })).not.toBeInTheDocument();
    });

    it("starts over at page one when the filter changes", async () => {
      // Otherwise a search run after loading three pages would ask the server
      // for page four of a collection it has not seen the start of.
      const backend = recipesBackend((req) => {
        if (req.searchParams.get("q")) return page([bread]);
        return req.searchParams.get("page") === "2"
          ? page([bread], { total: 2, page: 2 })
          : page([curry], { total: 2, page: 1 });
      });
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");
      await user.click(screen.getByRole("button", { name: /load more/i }));
      await screen.findByText("Banana bread");

      await user.type(searchBox(), "bread{Escape}");

      await waitFor(() => expect(cardTitles()).toEqual(["Banana bread"]));
      expect(lastListRequest(backend).searchParams.get("page")).toBe("1");
    });

    it("does not append a page fetched for a search that has since changed", async () => {
      // "Load more" answering after the search moved on belongs to the old
      // results, and must not be stacked under the new ones.
      let answer: (value: unknown) => void = () => {};
      recipesBackend((req) => {
        if (req.searchParams.get("page") === "2") return new Promise((resolve) => (answer = resolve));
        if (req.searchParams.get("max_minutes")) return page([bread], { total: 3 });
        return page([curry], { total: 2 });
      });
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      await user.click(screen.getByRole("button", { name: /load more/i }));
      await user.click(filter("30 min or less"));
      await waitFor(() => expect(cardTitles()).toEqual(["Banana bread"]));
      answer(page([recipeSummary({ id: 7, title: "Old page two" })], { total: 2, page: 2 }));

      // The button is back once the stalled page has been dealt with.
      expect(await screen.findByRole("button", { name: "Load more" })).toBeEnabled();
      expect(cardTitles()).toEqual(["Banana bread"]);
      expect(screen.getByText("Showing 1 of 3")).toBeInTheDocument();
    });

    it("offers no next page while a new search is loading", async () => {
      // The page it would fetch continues the results about to be replaced.
      let answer: (value: unknown) => void = () => {};
      const backend = recipesBackend((req) => {
        if (req.searchParams.get("max_minutes")) return new Promise((resolve) => (answer = resolve));
        return page([curry], { total: 2 });
      });
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      await user.click(filter("30 min or less"));
      await waitFor(() => expect(listRequests(backend)).toHaveLength(2));

      expect(screen.getByRole("button", { name: "Load more" })).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "Load more" }));
      answer(page([bread], { total: 3 }));

      await waitFor(() => expect(cardTitles()).toEqual(["Banana bread"]));
      expect(screen.getByRole("button", { name: "Load more" })).toBeEnabled();
      expect(listRequests(backend).filter((r) => r.searchParams.get("page") === "2")).toHaveLength(0);
    });
  });

  describe("a failed load", () => {
    it("reports it instead of claiming the recipe box is empty", async () => {
      // Telling someone their recipes are gone when the server is merely
      // unreachable is the one thing this screen must never do.
      recipesBackend(new HttpError(500, "Database is down"));
      renderApp("/recipes");

      expect(
        await screen.findByRole("heading", { name: /Couldn't load your recipes/ }),
      ).toBeInTheDocument();
      expect(screen.getByText(/^Database is down\. Nothing has been lost/)).toBeInTheDocument();
      expect(screen.queryByText("Your recipe box is empty")).not.toBeInTheDocument();
    });

    it("retries when the error state's button is pressed", async () => {
      let attempt = 0;
      const backend = recipesBackend(() =>
        ++attempt === 1 ? new HttpError(503, "Server is restarting") : page([curry]),
      );
      const { user } = renderApp("/recipes");
      await screen.findByRole("heading", { name: /Couldn't load your recipes/ });

      await user.click(screen.getByRole("button", { name: /try again/i }));

      expect(await screen.findByText("Weeknight chicken curry")).toBeInTheDocument();
      expect(screen.queryByText(/Couldn't load/)).not.toBeInTheDocument();
      expect(backend.requestsTo("GET /api/recipes")).toHaveLength(2);
    });
  });
  describe("this week", () => {
    // A Thursday, so the week is Monday 27 July to Sunday 2 August.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 6, 30, 12));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const WEEK = "2026-07-27";

    const soup = recipeSummary({ id: 3, title: "Soup" });

    function weekBackend(routes: Routes = {}) {
      return recipesBackend(page([curry, bread, soup]), FACETS, {
        "GET /api/meal-plan": [],
        "GET /api/meal-plan/picks": [],
        ...routes,
      });
    }

    function addButton(title: string): HTMLElement {
      return within(card(title)).getByRole("button", { name: `Add ${title} to this week` });
    }

    it("marks planned recipes, suggested picks and the owner's picks", async () => {
      weekBackend({
        "GET /api/meal-plan": [plannedMeal({ plan_date: "2026-07-30", recipe: curry })],
        "GET /api/meal-plan/picks": [
          { id: 7, week_start: WEEK, recipe: bread, suggested: true },
          { id: 8, week_start: WEEK, recipe: soup, suggested: false },
        ],
      });
      renderApp("/recipes");

      await screen.findByText("On the plan · today");
      expect(within(card("Banana bread")).getByText("Suggested")).toBeInTheDocument();
      expect(within(card("Soup")).getByText("Picked for this week")).toBeInTheDocument();
    });

    it("names the day of a planned recipe", async () => {
      weekBackend({
        "GET /api/meal-plan": [plannedMeal({ plan_date: "2026-07-31", recipe: curry })],
      });
      renderApp("/recipes");

      expect(await screen.findByText("On the plan · Fri")).toBeInTheDocument();
    });

    it("picks a recipe for this week's Monday, then takes it off again", async () => {
      const backend = weekBackend({
        "POST /api/meal-plan/picks": () => ({
          id: 9,
          week_start: WEEK,
          recipe: curry,
          suggested: false,
        }),
        "DELETE /api/meal-plan/picks/:id": undefined,
      });
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");
      expect(addButton("Weeknight chicken curry")).toHaveAttribute("aria-pressed", "false");

      await user.click(addButton("Weeknight chicken curry"));

      expect(backend.requestsTo("POST /api/meal-plan/picks")[0].body).toEqual({
        week_start: WEEK,
        recipe_id: 1,
      });
      await waitFor(() => expect(addButton("Weeknight chicken curry")).toHaveAttribute("aria-pressed", "true"));
      expect(within(card("Weeknight chicken curry")).getByText("Picked for this week")).toBeInTheDocument();
      expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
        "Added Weeknight chicken curry to this week.",
      );

      await user.click(addButton("Weeknight chicken curry"));

      expect(backend.requestsTo("DELETE /api/meal-plan/picks/:id")[0].path).toBe("/api/meal-plan/picks/9");
      await waitFor(() => expect(addButton("Weeknight chicken curry")).toHaveAttribute("aria-pressed", "false"));
      expect(within(card("Weeknight chicken curry")).queryByText("Picked for this week")).toBeNull();
      expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
        "Took Weeknight chicken curry off this week.",
      );
    });

    it("takes over a suggested pick as the owner's", async () => {
      weekBackend({
        "GET /api/meal-plan/picks": [{ id: 7, week_start: WEEK, recipe: bread, suggested: true }],
        "POST /api/meal-plan/picks": { id: 7, week_start: WEEK, recipe: bread, suggested: false },
      });
      const { user } = renderApp("/recipes");
      await screen.findByText("Suggested");
      expect(addButton("Banana bread")).toHaveAttribute("aria-pressed", "false");

      await user.click(addButton("Banana bread"));

      expect(await within(card("Banana bread")).findByText("Picked for this week")).toBeInTheDocument();
      expect(addButton("Banana bread")).toHaveAttribute("aria-pressed", "true");
    });

    it("adds to the week the page shows, even once the clock has moved on into the next", async () => {
      const backend = weekBackend({
        "POST /api/meal-plan/picks": { id: 9, week_start: WEEK, recipe: curry, suggested: false },
      });
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");
      // Monday of the next week: the cards still mark the week they loaded.
      vi.setSystemTime(new Date(2026, 7, 3, 9));

      await user.click(addButton("Weeknight chicken curry"));

      await waitFor(() => expect(backend.requestsTo("POST /api/meal-plan/picks")).toHaveLength(1));
      expect(backend.requestsTo("POST /api/meal-plan/picks")[0].body).toEqual({
        week_start: WEEK,
        recipe_id: 1,
      });
    });

    it("makes one request for two fast clicks", async () => {
      // Answered by hand, so the second click surely lands while the first is in flight.
      let answer: (pick: unknown) => void = () => {};
      const backend = weekBackend({
        "POST /api/meal-plan/picks": () => new Promise((resolve) => (answer = resolve)),
        "DELETE /api/meal-plan/picks/:id": undefined,
      });
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");
      const button = addButton("Weeknight chicken curry");

      await user.click(button);
      await user.click(button);
      await waitFor(() => expect(backend.requestsTo("POST /api/meal-plan/picks")).toHaveLength(1));
      answer({ id: 9, week_start: WEEK, recipe: curry, suggested: false });

      await waitFor(() => expect(button).toHaveAttribute("aria-pressed", "true"));
      expect(backend.requestsTo("POST /api/meal-plan/picks")).toHaveLength(1);
      expect(backend.requestsTo("DELETE /api/meal-plan/picks/:id")).toHaveLength(0);
    });

    it("says so and stays unpressed when adding fails", async () => {
      weekBackend({ "POST /api/meal-plan/picks": new HttpError(500, "Down") });
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");

      await user.click(addButton("Weeknight chicken curry"));

      expect(await screen.findByText("Couldn't change Weeknight chicken curry this week. Try again.")).toBeInTheDocument();
      expect(screen.getByRole("status", { name: "" })).toHaveTextContent(
        "Couldn't change Weeknight chicken curry this week. Try again.",
      );
      // Shown on the card pressed, where the eye is, however far down the page.
      expect(
        within(card("Weeknight chicken curry")).getByText("Couldn't change this week. Try again."),
      ).toBeInTheDocument();
      expect(within(card("Banana bread")).queryByText(/Couldn't/)).toBeNull();
      expect(addButton("Weeknight chicken curry")).toHaveAttribute("aria-pressed", "false");
    });

    it("drops a failed add's line once the search or the sort changes", async () => {
      const backend = weekBackend({ "POST /api/meal-plan/picks": new HttpError(500, "Down") });
      const { user } = renderApp("/recipes");
      await screen.findByText("Weeknight chicken curry");
      const problem = "Couldn't change this week. Try again.";

      await user.click(addButton("Weeknight chicken curry"));
      expect(await within(card("Weeknight chicken curry")).findByText(problem)).toBeInTheDocument();
      await chooseSort(user, "Recently cooked");
      await waitFor(() => expect(lastListRequest(backend).searchParams.get("sort")).toBe("cooked"));
      await screen.findByText("Weeknight chicken curry");
      expect(screen.queryByText(problem)).toBeNull();

      await user.click(addButton("Weeknight chicken curry"));
      expect(await within(card("Weeknight chicken curry")).findByText(problem)).toBeInTheDocument();
      await pickTag(user, "quick");
      await waitFor(() => expect(lastListRequest(backend).searchParams.getAll("tag")).toEqual(["quick"]));
      await screen.findByText("Weeknight chicken curry");
      expect(screen.queryByText(problem)).toBeNull();
    });

    it("still lists the recipes when the picks fail to load", async () => {
      weekBackend({ "GET /api/meal-plan/picks": new HttpError(500, "Down") });
      renderApp("/recipes");

      expect(await screen.findByText("Weeknight chicken curry")).toBeInTheDocument();
      expect(screen.queryByText(/Couldn't load/)).toBeNull();
      expect(cardTitles()).toEqual(["Weeknight chicken curry", "Banana bread", "Soup"]);
    });
  });
});
