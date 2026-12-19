/**
 * Home: what is tonight, what is left to get, and the week around it.
 *
 * On a fixed Tuesday, Dec 15 2026, in the week of Monday Dec 14. Only the date
 * is faked, so loads and waits run on real time.
 */

import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GroceryPricing, PlanPick, RecipeCost } from "../api";
import { HttpError, mockBackend, type MockRequest, type Routes } from "../test/backend";
import {
  cartStatus,
  groceryItem,
  groceryList,
  ingredientList,
  ingredientSummary,
  pantryItem,
  plannedMeal,
  recipe,
  recipeSummary,
} from "../test/fixtures";
import { renderApp } from "../test/render";
import { setViewportWidth } from "../test/viewport";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 15, 17, 0) });
});
afterEach(() => {
  vi.useRealTimers();
});

const STORE = {
  location_id: "1",
  name: "Kroger Marketplace Beavercreek",
  address: "",
  chain: "KROGER",
};

const bowls = recipeSummary({
  id: 55,
  title: "20 Minute Korean Ground Turkey Bowls",
  image_filename: "bowls.jpg",
  prep_minutes: 10,
  cook_minutes: 10,
  servings: 6,
});
const burgers = recipeSummary({ id: 10, title: "Burger Bowls" });
const padThai = recipeSummary({ id: 21, title: "Healthy Chicken Pad Thai" });
const salmon = recipeSummary({ id: 70, title: "Sheet Pan Salmon" });

const dinner = (day: number, r = padThai, overrides = {}) =>
  plannedMeal({ plan_date: `2026-12-${day}`, meal: "dinner", recipe: r, ...overrides });

/** Monday, tonight and Wednesday planned; the rest of the week open. */
const PLAN = [dinner(14, burgers), dinner(15, bowls), dinner(16)];

const usedBy = (recipe_id: number) => ({
  recipe_id,
  recipe_title: "r",
  ingredient_id: 1,
  quantity: null,
  unit: null,
});
const line = (name: string, recipeId = 55) => groceryItem({ name, uses: [usedBy(recipeId)] });

const LIST = groceryList({
  start: "2026-12-14",
  end: "2026-12-20",
  items: [line("ground turkey"), line("ginger"), line("rice noodles", 21)],
  pantry_restock: [groceryItem({ name: "eggs" })],
});

const pricing = (overrides: Partial<GroceryPricing> = {}) => ({
  pricing: { store: STORE, total: 89.53, saved: 6.03, priced: 4, total_lines: 4, ...overrides },
  lines: [],
});

const cost = (overrides: Partial<RecipeCost> = {}): RecipeCost => ({
  store: STORE,
  total: 7.44,
  per_serving: 1.24,
  priced: 7,
  total_lines: 8,
  lines: [],
  ...overrides,
});

const pick = (r: typeof salmon, suggested = true): PlanPick => ({
  id: r.id,
  week_start: "2026-12-14",
  recipe: r,
  suggested,
});

/** A household with no pricing, nothing out and nothing to look at, unless the test says more. */
const backend = (routes: Routes = {}) =>
  mockBackend({
    "GET /api/meal-plan": PLAN,
    "GET /api/grocery-list": LIST,
    "GET /api/grocery-list/prices": { pricing: null, lines: [] },
    "GET /api/cart/status": cartStatus(),
    "GET /api/meal-plan/picks": [],
    "GET /api/pantry": [],
    "GET /api/ingredients": ingredientList(),
    "GET /api/recipes/:id/cost": () => Response.json(null),
    ...routes,
  });

const never = () => new Promise(() => {});

const region = (name: RegExp | string) => screen.getByRole("region", { name });
const tonight = () => region(/^Tonight/);
const groceries = () => region("Groceries");
const week = () => region("This week");
const nights = () => within(within(week()).getByRole("list")).getAllByRole("listitem");

describe("HomePage", () => {
  it("is headed Home, for a screen reader", async () => {
    backend();
    renderApp("/");
    expect(await screen.findByRole("heading", { level: 1, name: "Home" })).toBeInTheDocument();
  });

  it("is where the app's name leads", async () => {
    backend();
    renderApp("/");
    expect(await screen.findByRole("link", { name: "Rude Food" })).toHaveAttribute("href", "/");
  });

  it("asks for this week, Monday to Sunday", async () => {
    const server = backend();
    renderApp("/");
    await screen.findByText("ground turkey · ginger");

    for (const path of [
      "/api/meal-plan",
      "/api/grocery-list",
      "/api/grocery-list/prices",
      "/api/ingredients",
    ]) {
      const asked = server.requestsTo(`GET ${path}`).map((r) => r.searchParams.toString());
      expect(asked, path).toEqual(["start=2026-12-14&end=2026-12-20"]);
    }
    const [picks] = server.requestsTo("GET /api/meal-plan/picks");
    expect(picks.searchParams.get("week")).toBe("2026-12-14");
  });

  describe("tonight", () => {
    it("names the day, the dinner, and its time, servings and cost", async () => {
      backend({ "GET /api/recipes/:id/cost": cost() });
      renderApp("/");

      expect(
        await within(tonight()).findByText(
          "20 min · serves 6 · $1.24 a serving, 7 of 8 lines priced",
        ),
      ).toBeVisible();
      expect(
        within(tonight()).getByRole("heading", { name: "Tonight, Tuesday Dec 15 · dinner" }),
      ).toBeVisible();
      expect(within(tonight()).getByRole("link", { name: bowls.title })).toHaveAttribute(
        "href",
        "/recipes/55",
      );
    });

    it("offers to cook it and to view it", async () => {
      backend();
      renderApp("/");

      const start = await within(tonight()).findByRole("link", { name: "Start cooking" });
      expect(start).toHaveAttribute("href", "/recipes/55/cook");
      expect(within(tonight()).getByRole("link", { name: "View recipe" })).toHaveAttribute(
        "href",
        "/recipes/55",
      );
    });

    it("cooks at the planned servings when they are not the recipe's", async () => {
      backend({ "GET /api/meal-plan": [dinner(15, bowls, { servings: 4 })] });
      renderApp("/");

      expect(await within(tonight()).findByText(/serves 4/)).toBeVisible();
      expect(within(tonight()).getByRole("link", { name: "Start cooking" })).toHaveAttribute(
        "href",
        "/recipes/55/cook?servings=4",
      );
    });

    it("lists what is still to get for it, and links to the list", async () => {
      backend();
      renderApp("/");

      expect(await within(tonight()).findByText("Still to get for tonight")).toBeVisible();
      expect(within(tonight()).getByText("ground turkey · ginger")).toBeVisible();
      expect(
        within(tonight()).getByText(
          /^From the grocery list: lines for this recipe not marked Have it\./,
        ),
      ).toBeVisible();
      expect(within(tonight()).getByRole("link", { name: "Open the list" })).toHaveAttribute(
        "href",
        "/groceries",
      );
    });

    it("names six things to get, then says how many more", async () => {
      const items = ["a", "b", "c", "d", "e", "f", "g", "h"].map((n) => line(n));
      backend({ "GET /api/grocery-list": groceryList({ items }) });
      renderApp("/");
      expect(await screen.findByText("a · b · c · d · e · f and 2 more")).toBeVisible();
    });

    it("says nothing is left to get, without the explanation", async () => {
      backend({ "GET /api/grocery-list": groceryList({ items: [line("rice noodles", 21)] }) });
      renderApp("/");

      expect(await screen.findByText("Nothing left to get for tonight.")).toBeVisible();
      expect(screen.queryByText("Still to get for tonight")).toBeNull();
      expect(screen.queryByText(/From the grocery list/)).toBeNull();
    });

    it("leaves the box out until the list is loaded", async () => {
      backend({ "GET /api/grocery-list": never });
      renderApp("/");

      await within(tonight()).findByRole("link", { name: bowls.title });
      expect(within(tonight()).queryByText(/to get for tonight/i)).toBeNull();
    });

    it.each([
      [1, "And 1 more dinner tonight"],
      [2, "And 2 more dinners tonight"],
    ])("says when there are %i more dinners, and links to the plan", async (more, words) => {
      const others = Array.from({ length: more }, () => dinner(15, salmon));
      backend({ "GET /api/meal-plan": [dinner(15, bowls), ...others] });
      renderApp("/");

      expect(await within(tonight()).findByRole("link", { name: words })).toHaveAttribute(
        "href",
        "/plan",
      );
    });

    it("says nothing is planned, and opens the plan", async () => {
      backend({ "GET /api/meal-plan": [dinner(14, burgers)] });
      renderApp("/");

      expect(await within(tonight()).findByText("Nothing planned tonight")).toBeVisible();
      expect(within(tonight()).getByRole("link", { name: "Open the plan" })).toHaveAttribute(
        "href",
        "/plan",
      );
    });
  });

  describe("groceries", () => {
    it("counts what is to buy, restocks included, with the estimate and what offers save", async () => {
      backend({ "GET /api/grocery-list/prices": pricing() });
      renderApp("/");

      await within(groceries()).findByText(/About/);
      expect(groceries()).toHaveTextContent("4 to buy for Dec 14 - 20");
      expect(groceries()).toHaveTextContent(
        "About $89.53 at Kroger Marketplace Beavercreek, $6.03 off with offers",
      );
      expect(groceries()).not.toHaveTextContent("priced");
      expect(within(groceries()).getByRole("link", { name: "Open the list" })).toHaveAttribute(
        "href",
        "/groceries",
      );
    });

    it("says how much of the list the estimate covers when it is not all of it", async () => {
      backend({
        "GET /api/grocery-list/prices": pricing({ saved: 0, priced: 20, total_lines: 24 }),
      });
      renderApp("/");

      await within(groceries()).findByText(/About/);
      expect(groceries()).toHaveTextContent("20 of 24 priced");
      expect(groceries()).not.toHaveTextContent("off with offers");
    });

    it("gives no estimate when nothing is priced", async () => {
      backend({
        "GET /api/grocery-list/prices": pricing({ total: 0, saved: 0, priced: 0 }),
        "GET /api/cart/status": cartStatus({ last_sent_at: "2026-12-13T17:00:00" }),
      });
      renderApp("/");
      await within(groceries()).findByText(/^Sent to/);
      await waitFor(() => expect(groceries().querySelector("[aria-hidden]")).toBeNull());
      expect(groceries()).not.toHaveTextContent(/About|\$|priced/);
    });

    it("names both months when the week runs over one", async () => {
      vi.setSystemTime(new Date(2026, 11, 30, 17, 0));
      backend();
      renderApp("/");
      await waitFor(() => expect(groceries()).toHaveTextContent("to buy for Dec 28 - Jan 3"));
    });

    it("says when the list was last sent", async () => {
      backend({
        "GET /api/cart/status": cartStatus({ last_sent_at: "2026-12-13T17:00:00" }),
      });
      renderApp("/");
      expect(
        await within(groceries()).findByText(
          "Sent to your Kroger cart Sun Dec 13. Anything added since is not in the cart.",
        ),
      ).toBeVisible();
    });

    it("says nothing of a cart never sent to, or of prices it does not have", async () => {
      backend();
      renderApp("/");
      await within(groceries()).findByText("4");
      expect(groceries()).not.toHaveTextContent(/Sent to|About|\$/);
    });

    it("says there is nothing to buy", async () => {
      backend({ "GET /api/grocery-list": groceryList() });
      renderApp("/");
      expect(
        await within(groceries()).findByText("Nothing to buy for Dec 14 - 20"),
      ).toBeVisible();
    });
  });

  describe("this week", () => {
    it.each([1280, 390])("shows seven nights, Monday to Sunday, at %ipx", async (width) => {
      setViewportWidth(width);
      backend();
      renderApp("/");
      await within(week()).findByRole("link", { name: burgers.title });

      const all = nights();
      expect(all).toHaveLength(7);
      expect(all[0]).toHaveTextContent("Mon Dec 14");
      expect(all[1]).toHaveTextContent("Tue Dec 15 · tonight");
      expect(within(all[1]).getByRole("link", { name: bowls.title })).toHaveAttribute(
        "href",
        "/recipes/55",
      );
      expect(all[2]).toHaveTextContent("Wed Dec 16");
      expect(all[6]).toHaveTextContent("Sun Dec 20");
      expect(all[6]).toHaveTextContent("Open night");
      expect(within(week()).getByRole("link", { name: "Open the plan" })).toHaveAttribute(
        "href",
        "/plan",
      );
    });

    it.each([1280, 390])("says how many more dinners a night has, at %ipx", async (width) => {
      setViewportWidth(width);
      backend({
        "GET /api/meal-plan": [
          ...PLAN,
          dinner(14, salmon),
          dinner(16, salmon),
          dinner(16, burgers),
        ],
      });
      renderApp("/");

      const one = await within(week()).findByText("And 1 more");
      expect(nights()[0]).toContainElement(one);
      expect(nights()[2]).toContainElement(within(week()).getByText("And 2 more"));
      expect(within(week()).getAllByText(/^And/)).toHaveLength(2);
      expect(within(week()).queryByRole("link", { name: /^And/ })).toBeNull();
    });

    it("says a past night had no dinner, not that it is open", async () => {
      backend({ "GET /api/meal-plan": [dinner(15, bowls)] });
      renderApp("/");
      await within(week()).findByText("No dinner planned");
      expect(nights()[0]).toHaveTextContent("No dinner planned");
      expect(nights()[0]).not.toHaveTextContent("Open night");
    });

    it("says a suggestion is waiting on the first open night only", async () => {
      backend({ "GET /api/meal-plan/picks": [pick(salmon), pick(padThai), pick(burgers, false)] });
      renderApp("/");

      const see = await within(week()).findByRole("link", { name: "See it" });
      expect(see).toHaveAttribute("href", "/plan");
      expect(nights()[3]).toContainElement(see);
      expect(nights()[3]).toHaveTextContent("1 suggestion waiting on the plan");
      expect(within(week()).getAllByText(/waiting on the plan/)).toHaveLength(1);
    });

    it("does not hang a suggestion on a past night", async () => {
      backend({
        "GET /api/meal-plan": [],
        "GET /api/meal-plan/picks": [pick(salmon), pick(padThai)],
      });
      renderApp("/");
      await within(week()).findByText("2 suggestions waiting on the plan");
      expect(nights()[0]).not.toHaveTextContent("waiting");
      expect(nights()[1]).toHaveTextContent("waiting");
    });

    it("does not say the same name twice for a photo beside its title", async () => {
      backend();
      renderApp("/");
      await within(week()).findByRole("link", { name: bowls.title });
      expect(screen.queryByRole("img", { name: bowls.title })).toBeNull();
    });
  });

  describe("the notes", () => {
    it("names the staples that are out", async () => {
      backend({
        "GET /api/pantry": [
          pantryItem({ name: "2% milk", in_stock: false }),
          pantryItem({ name: "rice" }),
          pantryItem({ name: "eggs", in_stock: false }),
        ],
      });
      renderApp("/");
      const notes = await screen.findByRole("region", { name: "Needs attention" });
      expect(notes).toHaveTextContent("Out at home, already on the list: 2% milk, eggs.");
      expect(within(notes).queryByRole("link")).toBeNull();
    });

    it("says what needs a look, and links to the ingredients", async () => {
      backend({
        "GET /api/ingredients": ingredientList(
          ingredientSummary({
            name: "burger seasoning",
            problems: ["no_food"],
            planned_recipes: [bowls.title],
          }),
        ),
      });
      renderApp("/");
      const notes = await screen.findByRole("region", { name: "Needs attention" });
      expect(notes).toHaveTextContent(
        "1 ingredient needs a look. 1 is in this week's meals " +
          "(burger seasoning has no nutrition food). Review them",
      );
      expect(within(notes).getByRole("link", { name: "Review them" })).toHaveAttribute(
        "href",
        "/ingredients",
      );
      expect(notes).not.toHaveTextContent("Out at home");
    });

    it("goes altogether when there is nothing to say", async () => {
      const server = backend({ "GET /api/pantry": [pantryItem()] });
      renderApp("/");
      await screen.findByText("ground turkey · ginger");
      expect(server.requestsTo("GET /api/pantry")).toHaveLength(1);
      expect(screen.queryByRole("region", { name: "Needs attention" })).toBeNull();
    });
  });

  describe("while loading", () => {
    it("does not say a night is open, or nothing is planned, before the plan is in", async () => {
      backend({ "GET /api/meal-plan": never, "GET /api/meal-plan/picks": [pick(salmon)] });
      renderApp("/");
      await within(groceries()).findByText("4");

      expect(
        screen.queryByText(/Nothing planned|Open night|No dinner planned|suggestion/),
      ).toBeNull();
      // The days themselves are no claim.
      expect(nights()).toHaveLength(7);
    });

    it("does not say there is nothing to buy before the list is in", async () => {
      backend({ "GET /api/grocery-list": never });
      renderApp("/");
      await within(tonight()).findByRole("link", { name: bowls.title });
      expect(screen.queryByText(/Nothing (to buy|left to get)/)).toBeNull();
      expect(groceries()).not.toHaveTextContent("to buy");
    });

    it("waits on nothing but the plan and the list", async () => {
      backend({
        "GET /api/grocery-list/prices": never,
        "GET /api/cart/status": never,
        "GET /api/meal-plan/picks": never,
        "GET /api/pantry": never,
        "GET /api/ingredients": never,
        "GET /api/recipes/:id/cost": never,
      });
      renderApp("/");

      expect(await within(tonight()).findByText("ground turkey · ginger")).toBeVisible();
      expect(within(tonight()).getByText("20 min · serves 6")).toBeVisible();
      expect(groceries()).toHaveTextContent("4 to buy");
      expect(nights()[6]).toHaveTextContent("Open night");
    });
  });

  describe("when a load fails", () => {
    it("says the plan could not load once, in Tonight, and tries again", async () => {
      let down = true;
      backend({
        "GET /api/meal-plan": () => (down ? new HttpError(500, "Database is down") : PLAN),
      });
      const { user } = renderApp("/");

      expect(
        await within(tonight()).findByRole("heading", { name: "Couldn't load your plan" }),
      ).toBeVisible();
      expect(screen.getAllByRole("alert")).toHaveLength(1);
      expect(screen.queryByRole("heading", { name: "This week" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Open the plan" })).toBeNull();
      expect(
        screen.queryByText(/Nothing planned|Open night|No dinner planned/),
      ).toBeNull();
      await waitFor(() => expect(groceries()).toHaveTextContent("4 to buy"));

      down = false;
      await user.click(within(tonight()).getByRole("button", { name: "Try again" }));
      expect(await within(tonight()).findByRole("link", { name: bowls.title })).toBeVisible();
      expect(screen.queryByText("Couldn't load your plan")).toBeNull();
      expect(nights()).toHaveLength(7);
    });

    it("says the list could not load, and leaves the box out of Tonight", async () => {
      backend({ "GET /api/grocery-list": new HttpError(500, "Database is down") });
      renderApp("/");

      expect(
        await within(groceries()).findByRole("heading", {
          name: "Couldn't load your grocery list",
        }),
      ).toBeVisible();
      expect(await within(tonight()).findByRole("link", { name: bowls.title })).toBeVisible();
      expect(screen.queryByText(/to get for tonight|Nothing to buy/i)).toBeNull();
    });

    it("leaves out the line of any other load that fails", async () => {
      const down = new HttpError(500, "Down");
      backend({
        "GET /api/grocery-list/prices": down,
        "GET /api/cart/status": down,
        "GET /api/meal-plan/picks": down,
        "GET /api/pantry": down,
        "GET /api/ingredients": down,
        "GET /api/recipes/:id/cost": down,
      });
      renderApp("/");

      expect(await within(tonight()).findByText("20 min · serves 6")).toBeVisible();
      await waitFor(() => expect(groceries()).toHaveTextContent("4 to buy"));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("region", { name: "Needs attention" })).toBeNull();
    });
  });

  describe("when the day moves on", () => {
    /** The page comes back into view at `date`. */
    const wakeAt = (date: Date) => {
      vi.setSystemTime(date);
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
    };

    it("shows the new night's dinner, and not the last one's cost", async () => {
      backend({
        "GET /api/recipes/:id/cost": ({ params }: MockRequest) =>
          params.id === "55" ? cost() : never(),
      });
      renderApp("/");
      await within(tonight()).findByText(/\$1\.24 a serving/);

      wakeAt(new Date(2026, 11, 16, 7, 0));
      expect(await within(tonight()).findByRole("link", { name: padThai.title })).toBeVisible();
      expect(tonight()).toHaveTextContent("Tonight, Wednesday Dec 16 · dinner");
      expect(tonight()).not.toHaveTextContent("$");
      expect(nights()[1]).not.toHaveTextContent("tonight");
    });

    it("asks for everything again, though the week is the same", async () => {
      const paths = [
        "/api/meal-plan",
        "/api/grocery-list",
        "/api/grocery-list/prices",
        "/api/meal-plan/picks",
        "/api/ingredients",
        "/api/cart/status",
        "/api/pantry",
        "/api/recipes/:id/cost",
      ];
      // The same dinner both nights, so its cost is not asked for as a new recipe's.
      const server = backend({ "GET /api/meal-plan": [dinner(15, bowls), dinner(16, bowls)] });
      renderApp("/");
      await screen.findByText("ground turkey · ginger");
      for (const path of paths) expect(server.requestsTo(`GET ${path}`), path).toHaveLength(1);

      wakeAt(new Date(2026, 11, 16, 7, 0));
      // Yesterday's answers are not shown as today's while the new ones load.
      expect(groceries()).not.toHaveTextContent("to buy");
      await screen.findByText("ground turkey · ginger");
      for (const path of paths) {
        await waitFor(() => expect(server.requestsTo(`GET ${path}`), path).toHaveLength(2));
      }
      const asked = server.requestsTo("GET /api/meal-plan").map((r) => r.searchParams.toString());
      expect(asked).toEqual(Array(2).fill("start=2026-12-14&end=2026-12-20"));
    });

    it("does not show last week's failure as this week's", async () => {
      vi.setSystemTime(new Date(2026, 11, 20, 17, 0));
      backend({
        "GET /api/meal-plan": (req: MockRequest) =>
          req.searchParams.get("start") === "2026-12-14" ? new HttpError(500, "Down") : never(),
      });
      renderApp("/");
      await within(tonight()).findByRole("alert");

      wakeAt(new Date(2026, 11, 21, 7, 0));
      expect(tonight()).toHaveTextContent("Tonight, Monday Dec 21 · dinner");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(tonight()).toHaveTextContent("Loading…");
    });

    it("asks for the new week, and shows none of the old one's answers as its own", async () => {
      const thisWeekOnly = (answer: unknown) => (req: MockRequest) =>
        (req.searchParams.get("start") ?? req.searchParams.get("week")) === "2026-12-14"
          ? answer
          : never();
      backend({
        "GET /api/meal-plan": thisWeekOnly(PLAN),
        "GET /api/grocery-list": thisWeekOnly(LIST),
        "GET /api/grocery-list/prices": thisWeekOnly(pricing()),
        "GET /api/meal-plan/picks": thisWeekOnly([pick(salmon)]),
      });
      renderApp("/");
      await within(groceries()).findByText(/About/);
      await within(week()).findByText(/waiting on the plan/);

      wakeAt(new Date(2026, 11, 21, 7, 0));
      await waitFor(() => expect(nights()[0]).toHaveTextContent("Mon Dec 21 · tonight"));
      expect(groceries()).not.toHaveTextContent(/to buy|About/);
      expect(screen.queryByText(/Nothing planned|Open night|waiting/)).toBeNull();
    });
  });

  it("never offers to send the list or swap a meal", async () => {
    backend({
      "GET /api/cart/status": cartStatus({
        connected: true,
        last_sent_at: "2026-12-13T17:00:00",
      }),
      "GET /api/grocery-list/prices": pricing(),
    });
    renderApp("/");
    await within(groceries()).findByText(/^Sent to/);
    for (const role of ["button", "link"]) {
      expect(screen.queryByRole(role, { name: /send|swap/i })).toBeNull();
    }
  });

  it.each([
    ["tonight's title", () => within(tonight()).findByRole("link", { name: bowls.title })],
    ["View recipe", () => within(tonight()).findByRole("link", { name: "View recipe" })],
    ["the week", () => within(week()).findByRole("link", { name: bowls.title })],
  ])("comes back here from a recipe opened by %s", async (_, find) => {
    backend({ "GET /api/recipes/:id": recipe({ id: 55, title: bowls.title }) });
    const { user } = renderApp("/");
    await user.click(await find());

    await screen.findByRole("heading", { level: 1, name: bowls.title });
    const back = within(screen.getByRole("main")).getByRole("link", { name: "Home" });
    expect(back).toHaveAttribute("href", "/");
  });
});
