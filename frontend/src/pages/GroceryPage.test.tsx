import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  HttpError,
  mockBackend,
  type MockRequest,
} from "../test/backend";
import type { GroceryStatus } from "../api";
import {
  cartStatus,
  groceryItem,
  groceryList,
  itemPrice,
  pricedBackend,
  recipe,
  sentItem,
} from "../test/fixtures";
import { findLine, haveIt, line, listRequests, summary } from "../test/groceries";
import { renderApp, type AppRender } from "../test/render";
import { setViewportWidth } from "../test/viewport";

// A Wednesday, so this week's list is Wed 29 Jul - Sun 2 Aug 2026: it starts today.
const NOW = new Date(2026, 6, 29, 12, 0);

const WEEK = "/groceries?start=2026-07-29&end=2026-08-02";

const STORE = {
  location_id: "01400765",
  name: "Kroger - Kroger Riverside",
  address: "601 Woodman Dr, Dayton, OH 45431",
  chain: "KROGER",
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

/** The "for Curry, Tacos" links on an item's line, in the order they read. */
function recipeLinks(name: string): HTMLElement[] {
  return within(line(name)).getAllByRole("link");
}

/** Open the dialog the dates are changed in. */
async function openDates(user: AppRender["user"]): Promise<HTMLElement> {
  await user.click(await screen.findByRole("button", { name: "Change dates" }));
  return screen.findByRole("dialog", { name: "Change dates" });
}

describe("GroceryPage", () => {
  it("marks a line whose ingredient has a note without marking the line", async () => {
    const backend = mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "soba-noodle", name: "soba noodles", note: "Check the label." })],
      }),
      "POST /api/grocery-list/mark": undefined,
    });
    const { user } = renderApp(WEEK);

    await user.click(await screen.findByRole("button", { name: "Note about soba noodles" }));

    expect(screen.getByRole("note")).toHaveTextContent("Check the label.");
    expect(haveIt("soba noodles")).toHaveAttribute("aria-pressed", "false");
    expect(backend.requestsTo("POST /api/grocery-list/mark")).toHaveLength(0);
  });

  it("offers one mark per line, not a checkbox beside it", async () => {
    // A tick and "Have it" did the same job, and only one is wanted (ADR 14).
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "chicken", name: "chicken thighs" })],
      }),
    });
    renderApp(WEEK);

    const chicken = await findLine("chicken thighs");
    expect(within(chicken).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(chicken).getAllByRole("button")).toEqual([haveIt("chicken thighs")]);
  });

  it("defaults to this week, from today, without asking for any other list first", async () => {
    const backend = mockBackend({ "GET /api/grocery-list": groceryList() });
    renderApp("/groceries");

    await waitFor(() => expect(listRequests(backend, "2026-07-29", "2026-08-02")).toHaveLength(1));
    expect(summary()).toContain("meals Jul 29 - Aug 2");
    expect(listRequests(backend, "2026-07-27", "2026-08-02")).toHaveLength(0);
  });

  it("uses the range handed over from the planner", async () => {
    const backend = mockBackend({ "GET /api/grocery-list": groceryList() });
    renderApp("/groceries?start=2026-08-03&end=2026-08-05");

    await waitFor(() => expect(listRequests(backend, "2026-08-03", "2026-08-05")).toHaveLength(1));
    expect(summary()).toContain("meals Aug 3 - 5");
  });

  it("names a single day once", async () => {
    mockBackend({ "GET /api/grocery-list": groceryList() });
    renderApp("/groceries?start=2026-08-03&end=2026-08-03");

    await screen.findByRole("heading", { name: "Nothing to buy" });
    expect(summary()).toMatch(/^For meals Aug 3 ·/);
  });

  it("asks for the new dates once they are settled, not as they are typed", async () => {
    const backend = mockBackend({ "GET /api/grocery-list": groceryList() });
    const { user } = renderApp(WEEK);
    const dialog = await openDates(user);
    const [from, to] = [within(dialog).getByLabelText("From"), within(dialog).getByLabelText("To")];

    fireEvent.change(from, { target: { value: "2026-07-29" } });
    fireEvent.blur(from);
    // A date typed at the keyboard is a date after every digit, and each of
    // these is before From: none of them may drag it back.
    for (const value of ["2026-01-02", "2026-12-02", "0002-12-25", "0202-12-25", "2026-12-25"]) {
      fireEvent.change(to, { target: { value } });
    }
    expect(from).toHaveValue("2026-07-29");
    await waitFor(() => expect(listRequests(backend, "2026-07-29", "2026-08-02")).toHaveLength(1));
    expect(listRequests(backend, "2026-07-29", "2026-12-25")).toHaveLength(0);

    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(listRequests(backend, "2026-07-29", "2026-12-25")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(summary()).toContain("meals Jul 29 - Dec 25");
  });

  it("shows the other end moving when the dates would cross", async () => {
    const backend = mockBackend({ "GET /api/grocery-list": groceryList() });
    const { user } = renderApp(WEEK);
    const dialog = await openDates(user);
    const from = within(dialog).getByLabelText("From");

    fireEvent.change(from, { target: { value: "2026-08-10" } });
    fireEvent.blur(from);
    expect(within(dialog).getByLabelText("To")).toHaveValue("2026-08-14");

    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(listRequests(backend, "2026-08-10", "2026-08-14")).not.toHaveLength(0));
  });

  it("leaves the dates alone when the dialog is closed without Done", async () => {
    const backend = mockBackend({ "GET /api/grocery-list": groceryList() });
    const { user } = renderApp(WEEK);
    const dialog = await openDates(user);
    fireEvent.change(within(dialog).getByLabelText("From"), { target: { value: "2026-07-30" } });

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(listRequests(backend, "2026-07-30", "2026-08-02")).toHaveLength(0);
    expect(within(await openDates(user)).getByLabelText("From")).toHaveValue("2026-07-29");
  });

  it("goes back to this week in one press", async () => {
    mockBackend({ "GET /api/grocery-list": groceryList() });
    const { user } = renderApp("/groceries?start=2026-08-10&end=2026-08-14");
    const dialog = await openDates(user);

    await user.click(within(dialog).getByRole("button", { name: "This week" }));

    await waitFor(() => expect(summary()).toContain("meals Jul 29 - Aug 2"));
  });

  it("ignores a half-cleared range instead of asking for an open-ended one", async () => {
    const backend = mockBackend({ "GET /api/grocery-list": groceryList() });
    const { user } = renderApp(WEEK);
    const dialog = await openDates(user);
    const from = within(dialog).getByLabelText("From");

    fireEvent.change(from, { target: { value: "" } });
    fireEvent.blur(from);

    expect(from).toHaveValue("2026-07-29");
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(listRequests(backend, "2026-07-29", "2026-08-02")).toHaveLength(1);
  });

  it("lists what to buy with the amounts each recipe needs", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({
            name: "chicken thighs",
            amounts: ["2 lb", "1½ lb"],
            uses: [
              { recipe_id: 1, recipe_title: "Curry", ingredient_id: 10, quantity: 2, unit: "lb", plan_date: "2026-07-29", meal_key: "e1" },
              { recipe_id: 2, recipe_title: "Tacos", ingredient_id: 20, quantity: 1.5, unit: "lb", plan_date: "2026-07-29", meal_key: "e1" },
            ],
          }),
        ],
      }),
    });
    renderApp(WEEK);

    const chicken = await findLine("chicken thighs");
    expect(screen.getByRole("region", { name: "To buy" })).toContainElement(chicken);
    expect(summary()).toMatch(/^1 to buy · for meals/);
    expect(chicken).toHaveTextContent("chicken thighs 2 lb + 1½ lb");
    expect(chicken).toHaveTextContent("for Curry, Tacos");
  });

  it("names the first of many recipes, and the rest when asked", async () => {
    const titles = ["Curry", "Tacos", "Soup"];
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({
            name: "limes",
            uses: titles.map((recipe_title, i) => ({
              recipe_id: i + 1,
              recipe_title,
              ingredient_id: i + 10,
              quantity: 1,
              unit: null,
              plan_date: "2026-07-29",
              meal_key: "e1",
            })),
          }),
        ],
      }),
    });
    const { user } = renderApp(WEEK);
    expect(await findLine("limes")).toHaveTextContent("for Curry and 2 more");

    await user.click(screen.getByRole("button", { name: "2 more for limes" }));

    expect(recipeLinks("limes").map((a) => a.textContent)).toEqual(titles);
  });

  it("names a recipe once even when it uses the ingredient twice", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({
            name: "olive oil",
            amounts: ["2 tbsp", "1 tbsp"],
            uses: [
              { recipe_id: 1, recipe_title: "Curry", ingredient_id: 11, quantity: 2, unit: "tbsp", plan_date: "2026-07-29", meal_key: "e1" },
              { recipe_id: 1, recipe_title: "Curry", ingredient_id: 12, quantity: 1, unit: "tbsp", plan_date: "2026-07-29", meal_key: "e1" },
            ],
          }),
        ],
      }),
    });
    renderApp(WEEK);

    await findLine("olive oil");
    expect(line("olive oil")).toHaveTextContent("for Curry");
    // One link, naming both rows of that recipe: following it shows the cook
    // every line the merged amount was added up from.
    expect(recipeLinks("olive oil").map((a) => a.getAttribute("href"))).toEqual([
      "/recipes/1?ingredient=11&ingredient=12",
    ]);
  });

  it("links each recipe to the ingredient it asked for", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({
            name: "chicken thighs",
            uses: [
              { recipe_id: 1, recipe_title: "Curry", ingredient_id: 10, quantity: 2, unit: "lb", plan_date: "2026-07-29", meal_key: "e1" },
              { recipe_id: 2, recipe_title: "Tacos", ingredient_id: 20, quantity: 1.5, unit: "lb", plan_date: "2026-07-29", meal_key: "e1" },
            ],
          }),
        ],
      }),
    });
    renderApp(WEEK);

    await findLine("chicken thighs");
    expect(
      recipeLinks("chicken thighs").map((a) => [a.textContent, a.getAttribute("href")]),
    ).toEqual([
      ["Curry", "/recipes/1?ingredient=10"],
      ["Tacos", "/recipes/2?ingredient=20"],
    ]);
  });

  it("opens the recipe on that ingredient without marking the line", async () => {
    // The links once sat beside a checkbox whose label swallowed clicks on
    // anything inside it, so a tap meant for the recipe crossed the line out.
    const backend = mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({
            name: "chicken thighs",
            uses: [
              { recipe_id: 1, recipe_title: "Curry", ingredient_id: 10, quantity: 2, unit: "lb", plan_date: "2026-07-29", meal_key: "e1" },
            ],
          }),
        ],
      }),
      "GET /api/recipes/:id": recipe({
        id: 1,
        title: "Curry",
        ingredients: [{ id: 10, name: "chicken thighs", quantity: 2, unit: "lb" }],
      }),
      // Routed so a stray toggle is recorded and asserted on. An unmocked call
      // is answered 501 and never reaches the request log, so leaving it out
      // would make the assertion below pass whatever the click did.
      "POST /api/grocery-list/mark": undefined,
    });
    const { user } = renderApp(WEEK);
    await findLine("chicken thighs");

    await user.click(recipeLinks("chicken thighs")[0]);

    expect(await screen.findByRole("heading", { name: "Curry" })).toBeVisible();
    expect(screen.getByText("chicken thighs").closest("li")).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(backend.requestsTo("POST /api/grocery-list/mark")).toHaveLength(0);
  });

  it("shows an unquantified item as its name alone", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ name: "salt", amounts: [], uses: [] })],
      }),
    });
    renderApp(WEEK);

    expect((await findLine("salt")).querySelector("p")!.textContent).toBe("salt");
  });

  it("says which lines are staples that ran out", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ name: "chicken thighs" })],
        pantry_restock: [
          groceryItem({
            name: "olive oil",
            amounts: [],
            uses: [],
            from_pantry: true,
            pantry_item_id: 3,
          }),
          groceryItem({
            name: "rice",
            uses: [
              { recipe_id: 1, recipe_title: "Biryani", ingredient_id: 30, quantity: 3, unit: "cup", plan_date: "2026-07-29", meal_key: "e1" },
            ],
            from_pantry: true,
            pantry_item_id: 4,
          }),
        ],
      }),
    });
    renderApp(WEEK);

    // One list in one walk of the store, so each says for itself why it is there.
    expect(await findLine("olive oil")).toHaveTextContent("Staple, out of stock");
    expect(line("rice")).toHaveTextContent("Staple, for Biryani");
    expect(line("chicken thighs")).not.toHaveTextContent(/staple/i);
    expect(summary()).toMatch(/^3 to buy/);
  });

  it("shows what the pantry already covers instead of hiding it", async () => {
    // The old behaviour dropped these outright, so a half-empty bag of rice
    // marked "in stock" went missing until the cook reached for it.
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ name: "chicken thighs" })],
        in_pantry: [
          groceryItem({
            name: "rice",
            amounts: ["3 cups"],
            uses: [
              { recipe_id: 1, recipe_title: "Biryani", ingredient_id: 30, quantity: 3, unit: "cup", plan_date: "2026-07-29", meal_key: "e1" },
            ],
            from_pantry: true,
            pantry_item_id: 7,
          }),
        ],
      }),
    });
    const { user } = renderApp(WEEK);

    const card = await screen.findByRole("region", { name: "Staples in stock, set aside" });
    // Named without being asked, so one that has run low is noticed.
    expect(card).toHaveTextContent("rice. Each has a Need it button if you run low.");

    await user.click(within(card).getByRole("button", { name: "Show 1" }));

    const rice = within(card).getByRole("listitem");
    // The amount is the point: it is what the decision to buy more rests on.
    expect(rice).toHaveTextContent("rice 3 cups");
    expect(rice).toHaveTextContent("for Biryani");
    // Not something to mark - there is no sent or have-it state for it.
    expect(screen.queryByRole("button", { name: "Have it: rice" })).not.toBeInTheDocument();

    await user.click(within(card).getByRole("button", { name: "Hide them" }));
    expect(within(card).queryByRole("listitem")).not.toBeInTheDocument();
  });

  it("opens the staples when they are the only thing on the page", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        in_pantry: [groceryItem({ name: "rice", from_pantry: true, pantry_item_id: 7 })],
      }),
    });
    renderApp(WEEK);

    expect(await screen.findByRole("button", { name: "Need it: rice" })).toBeInTheDocument();
    expect(screen.getByText("Nothing to buy: the staples in stock cover it.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Nothing to buy" })).not.toBeInTheDocument();
  });

  it("moves a staple onto the list when it is needed", async () => {
    let inStock = true;
    const backend = mockBackend({
      "GET /api/grocery-list": () => {
        const rice = groceryItem({
          key: "rice",
          name: "rice",
          from_pantry: true,
          pantry_item_id: 7,
        });
        return inStock
          ? groceryList({ in_pantry: [rice] })
          : groceryList({ items: [rice] });
      },
      "PUT /api/pantry/7": (req: MockRequest) => {
        inStock = (req.body as { in_stock: boolean }).in_stock;
        return { id: 7, name: "rice", in_stock: inStock };
      },
    });
    const { user } = renderApp(WEEK);
    await user.click(await screen.findByRole("button", { name: "Need it: rice" }));

    await waitFor(() =>
      expect(backend.requestsTo("PUT /api/pantry/7")[0].body).toEqual({ in_stock: false }),
    );
    // It comes back as a normal line to buy.
    await waitFor(() => expect(haveIt("rice")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Need it: rice" })).not.toBeInTheDocument();
  });

  it("reports a failure to move a staple onto the list", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        in_pantry: [groceryItem({ name: "rice", from_pantry: true, pantry_item_id: 7 })],
      }),
      "PUT /api/pantry/7": new HttpError(503, "Server is restarting"),
    });
    const { user } = renderApp(WEEK);
    await user.click(await screen.findByRole("button", { name: "Need it: rice" }));

    expect(await screen.findByText("Server is restarting")).toBeInTheDocument();
    // Still where it was, rather than looking like it moved.
    expect(screen.getByRole("button", { name: "Need it: rice" })).toBeInTheDocument();
  });

  it("marks a line as already at home at once, then tells the server", async () => {
    // Waiting for a round trip feels broken, so the mark is shown first.
    // Held open so the optimistic mark can be seen before the server answers.
    let release: () => void = () => {};
    const backend = mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "avocado", name: "avocados" })],
      }),
      "POST /api/grocery-list/mark": () =>
        new Promise<undefined>((r) => (release = () => r(undefined))),
    });
    const { user } = renderApp(WEEK);
    await findLine("avocados");

    await user.click(haveIt("avocados"));

    expect(haveIt("avocados")).toHaveAttribute("aria-pressed", "true");
    expect(backend.requestsTo("POST /api/grocery-list/mark")[0].body).toEqual({
      key: "avocado",
      status: "have",
      start: "2026-07-29",
      end: "2026-08-02",
    });
    release();
  });

  it("says what was marked, and takes it back from there", async () => {
    const backend = mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "avocado", name: "avocados" })],
      }),
      "POST /api/grocery-list/mark": undefined,
    });
    const { user } = renderApp(WEEK);
    await findLine("avocados");

    await user.click(haveIt("avocados"));
    const said = screen.getByText("Marked avocados Have it");
    // Read out, so it is in a live region.
    expect(said.closest('[role="status"]')).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Undo" }));

    expect(screen.queryByText("Marked avocados Have it")).not.toBeInTheDocument();
    expect(haveIt("avocados")).toHaveAttribute("aria-pressed", "false");
    // Undo went with its message; the focus goes to the line it was about.
    expect(haveIt("avocados")).toHaveFocus();
    await waitFor(() =>
      expect(
        backend.requestsTo("POST /api/grocery-list/mark").map((r) => r.body),
      ).toEqual([
        { key: "avocado", status: "have", start: "2026-07-29", end: "2026-08-02" },
        { key: "avocado", status: "to_buy", start: "2026-07-29", end: "2026-08-02" },
      ]),
    );
  });

  it("folds away what was already marked at home, and still takes the mark back", async () => {
    const backend = mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "avocado", name: "avocados", status: "have" })],
      }),
      "POST /api/grocery-list/mark": undefined,
    });
    const { user } = renderApp(WEEK);
    // Marked before the page was opened, so folded, not in the aisles.
    const fold = await screen.findByRole("button", { name: "Have it (1)" });
    expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Have it: avocados" })).not.toBeInTheDocument();
    await user.click(fold);
    expect(fold).toHaveAttribute("aria-expanded", "true");

    await user.click(haveIt("avocados"));

    await waitFor(() =>
      expect(backend.requestsTo("POST /api/grocery-list/mark")[0].body).toEqual({
        key: "avocado",
        status: "to_buy",
        start: "2026-07-29",
        end: "2026-08-02",
      }),
    );
  });

  it("counts what is left to buy, and says how many were set aside", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({ name: "avocados", status: "have" }),
          groceryItem({ name: "limes" }),
          groceryItem({ name: "onions" }),
        ],
      }),
    });
    renderApp(WEEK);

    await findLine("limes");
    expect(summary()).toMatch(/^2 to buy, 1 marked Have it · for meals/);
  });

  it("explains an empty list rather than showing a bare page", async () => {
    mockBackend({ "GET /api/grocery-list": groceryList() });
    renderApp(WEEK);

    expect(await screen.findByRole("heading", { name: "Nothing to buy" })).toBeInTheDocument();
    const note = screen.getByText(/set a staple out of stock under/);
    expect(within(note).getByRole("link", { name: "Ingredients" })).toHaveAttribute(
      "href",
      "/ingredients?view=staples",
    );
  });

  it("reports a failed load instead of claiming there is nothing to buy", async () => {
    mockBackend({ "GET /api/grocery-list": new HttpError(500, "Database is down") });
    renderApp(WEEK);

    expect(
      await screen.findByRole("heading", { name: /Couldn't load your grocery list/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Database is down\. Nothing has been lost/)).toBeInTheDocument();
    expect(screen.queryByText("Nothing to buy")).not.toBeInTheDocument();
  });

  it("retries a failed load", async () => {
    let attempt = 0;
    const backend = mockBackend({
      "GET /api/grocery-list": () =>
        ++attempt === 1
          ? new HttpError(503, "Server is restarting")
          : groceryList({ items: [groceryItem({ name: "chicken thighs" })] }),
    });
    const { user } = renderApp(WEEK);
    await screen.findByRole("heading", { name: /Couldn't load your grocery list/ });

    await user.click(screen.getByRole("button", { name: /try again/i }));

    expect(await findLine("chicken thighs")).toBeInTheDocument();
    expect(listRequests(backend, "2026-07-29", "2026-08-02")).toHaveLength(2);
  });

  it("keeps a mark the server never took, and says it is unsaved", async () => {
    // Taking it back because the signal went would lose the one thing the
    // shopper actually did.
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "chicken", name: "chicken thighs" })],
      }),
      "POST /api/grocery-list/mark": new HttpError(503, "Server is restarting"),
    });
    const { user } = renderApp(WEEK);
    await findLine("chicken thighs");

    await user.click(haveIt("chicken thighs"));

    expect(haveIt("chicken thighs")).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByText(/1 mark not saved yet/)).toBeInTheDocument();
  });

  it("sends the unsaved marks again when asked", async () => {
    let reachable = false;
    let status: GroceryStatus = "to_buy";
    const backend = mockBackend({
      "GET /api/grocery-list": () =>
        groceryList({
          items: [groceryItem({ key: "chicken", name: "chicken thighs", status })],
        }),
      "POST /api/grocery-list/mark": (req: MockRequest) => {
        if (!reachable) return new HttpError(503, "Server is restarting");
        status = (req.body as { status: GroceryStatus }).status;
        return undefined;
      },
    });
    const { user } = renderApp(WEEK);
    await findLine("chicken thighs");
    await user.click(haveIt("chicken thighs"));
    await screen.findByText(/1 mark not saved yet/);

    reachable = true;
    await user.click(screen.getByRole("button", { name: "Save now" }));

    await waitFor(() =>
      expect(screen.queryByText(/not saved yet/)).not.toBeInTheDocument(),
    );
    expect(haveIt("chicken thighs")).toHaveAttribute("aria-pressed", "true");
    expect(backend.requestsTo("POST /api/grocery-list/mark")).toHaveLength(2);
  });

  it("does not let a later reload undo an unsaved mark", async () => {
    // Marking a second item reloads the list, and the server's copy has never
    // heard of the first mark.
    const backend = mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({ key: "chicken", name: "chicken thighs" }),
          groceryItem({ key: "rice", name: "rice" }),
        ],
      }),
      "POST /api/grocery-list/mark": (req: MockRequest) =>
        (req.body as { key: string }).key === "chicken"
          ? new HttpError(503, "Server is restarting")
          : undefined,
    });
    const { user } = renderApp(WEEK);
    await findLine("chicken thighs");

    await user.click(haveIt("chicken thighs"));
    await screen.findByText(/1 mark not saved yet/);
    await user.click(haveIt("rice"));

    await waitFor(() =>
      expect(listRequests(backend, "2026-07-29", "2026-08-02")).toHaveLength(2),
    );
    expect(haveIt("chicken thighs")).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the list on screen when refreshing it fails", async () => {
    let attempt = 0;
    mockBackend({
      "GET /api/grocery-list": () =>
        ++attempt === 1
          ? groceryList({ items: [groceryItem({ key: "chicken", name: "chicken thighs" })] })
          : new HttpError(503, "Server is restarting"),
      "POST /api/grocery-list/mark": undefined,
    });
    const { user } = renderApp(WEEK);
    await findLine("chicken thighs");

    await user.click(haveIt("chicken thighs"));

    expect(
      await screen.findByText(/Showing the last version that loaded/),
    ).toBeInTheDocument();
    expect(line("chicken thighs")).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't load your grocery list/)).not.toBeInTheDocument();
  });
});

const priced = (name: string, aisle: string, status: GroceryStatus = "to_buy") =>
  groceryItem({ key: name, name, status, price: itemPrice({ description: `Kroger ${name}`, aisle }) });

describe("the list on a phone", () => {
  beforeEach(() => setViewportWidth(390));

  const onThePhone = (lastSent: string | null = null, items = [
    priced("apples", "PRODUCE", "have"),
    priced("limes", "PRODUCE TABLE 6"),
    priced("rice", "AISLE 4"),
  ]) =>
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items,
        pricing: { store: STORE, total: 4, saved: 0, priced: 2, total_lines: 2 },
      }),
      "GET /api/cart/status": cartStatus({ connected: true, last_sent_at: lastSent }),
      "POST /api/grocery-list/mark": undefined,
    });

  it("says how much is left and how far along that is", async () => {
    onThePhone();
    renderApp(WEEK);
    await findLine("limes");

    expect(screen.getByText("2 left to buy").parentElement).toHaveTextContent(
      /^2 left to buy · 1 of 3 lines done$/,
    );
    const progress = screen.getByRole("progressbar", { name: "Lines done" });
    expect(progress).toHaveAttribute("aria-valuenow", "1");
    expect(progress).toHaveAttribute("aria-valuemax", "3");
    // And what is left in each stretch of the store.
    const produce = (await screen.findByRole("heading", { name: "Produce" })).parentElement!;
    expect(produce).toHaveTextContent("1 left");
  });

  it("names the days only when they are not this week's", async () => {
    onThePhone();
    const { unmount } = renderApp(WEEK);
    await findLine("limes");
    expect(screen.queryByText(/^For meals/)).not.toBeInTheDocument();
    unmount();

    renderApp("/groceries?start=2026-08-03&end=2026-08-09");
    await findLine("limes");
    expect(screen.getByText("For meals Aug 3 - 9")).toBeInTheDocument();
  });

  it("counts a line a send covers as done, beside the ones marked Have it", async () => {
    onThePhone(null, [
      priced("apples", "PRODUCE", "have"),
      priced("limes", "PRODUCE TABLE 6"),
      sentItem({ key: "rice", name: "rice", price: itemPrice({ aisle: "AISLE 4" }) }),
    ]);
    renderApp(WEEK);
    await findLine("limes");

    expect(screen.getByText("1 left to buy").parentElement).toHaveTextContent(
      /^1 left to buy · 2 of 3 lines done$/,
    );
    expect(screen.getByRole("progressbar", { name: "Lines done" })).toHaveAttribute(
      "aria-valuenow",
      "2",
    );
  });

  it("keeps the review one press away, fixed above the tab bar and clear of the home indicator", async () => {
    onThePhone();
    const { user } = renderApp(WEEK);
    const button = await screen.findByRole("button", { name: "Review and send 2" });

    const bar = button.closest("[data-slot=review-bar]")!;
    expect(bar).toHaveClass("fixed");
    expect(bar.className).toContain("bottom-[calc(var(--tab-bar-height)+env(safe-area-inset-bottom)");
    // The page leaves room for it, safe-area included, so the last line is never under it.
    expect(document.querySelector("[class*='h-[calc(--spacing(3)+env(safe-area-inset-bottom))]']")).not.toBeNull();

    await user.click(button);
    expect(await screen.findByRole("dialog", { name: "Review and send to cart" })).toBeInTheDocument();
  });

  it("lifts a toast above the review button, so neither covers the other", async () => {
    onThePhone();
    const { user } = renderApp(WEEK);
    await findLine("limes");
    await user.click(haveIt("limes"));

    const toast = (await screen.findByText("Marked limes Have it")).closest('[role="status"]')!;
    expect(toast.className).toContain("--spacing(18)");
  });

  it("has no review button when nothing is left to send, or no cart is connected", async () => {
    onThePhone(null, [priced("apples", "PRODUCE", "have")]);
    const { unmount } = renderApp(WEEK);
    await screen.findByRole("button", { name: "Have it (1)" });
    expect(screen.queryByRole("button", { name: /^Review and send \d+$/ })).not.toBeInTheDocument();
    unmount();

    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({ items: [priced("limes", "PRODUCE")] }),
      "GET /api/cart/status": cartStatus({ connected: false }),
    });
    renderApp(WEEK);
    await findLine("limes");
    expect(screen.queryByRole("button", { name: /^Review and send \d+$/ })).not.toBeInTheDocument();
  });

  it("puts the list's tools behind one button", async () => {
    onThePhone();
    const { user } = renderApp(WEEK);
    await screen.findByRole("heading", { name: "Aisle 4" });

    await user.click(screen.getByRole("button", { name: "List tools" }));
    const names = (await screen.findAllByRole("menuitem")).map((i) => i.textContent);
    expect(names).toEqual([
      "Sort A to Z",
      "Change dates",
      "Find cheaper products",
      "Paste a list for the cart",
    ]);

    await user.click(screen.getByRole("menuitem", { name: "Sort A to Z" }));
    expect(screen.queryByRole("heading", { name: "Aisle 4" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "List tools" }));
    await user.click(await screen.findByRole("menuitem", { name: "Change dates" }));
    expect(await screen.findByRole("dialog", { name: "Change dates" })).toBeInTheDocument();
  });

  it("names the product on one line with its price, and opens the choice of it", async () => {
    onThePhone();
    const { user } = renderApp(WEEK);

    const product = await screen.findByRole("button", {
      name: "rice: Kroger rice. Choose a different product",
    });
    expect(product).toHaveTextContent(/^Kroger rice, .+ · \$/);
    await user.click(product);
    expect(await screen.findByRole("dialog", { name: "Product for “rice”" })).toBeInTheDocument();
  });
});
