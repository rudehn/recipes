import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  HttpError,
  mockBackend,
  type MockBackend,
  type MockRequest,
} from "../test/backend";
import type { GroceryStatus } from "../api";
import { groceryItem, groceryList, recipe } from "../test/fixtures";
import { renderApp } from "../test/render";

// A Wednesday, so the default range is Mon 27 Jul - Sun 2 Aug 2026.
const NOW = new Date(2026, 6, 29, 12, 0);

const WEEK = "/groceries?start=2026-07-27&end=2026-08-02";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

function loadedRange(backend: MockBackend): [string, string] {
  const last = backend.requestsTo("GET /api/grocery-list").at(-1)!;
  return [last.searchParams.get("start")!, last.searchParams.get("end")!];
}

/** The row for an item, as a shopper sees it: checkbox, name, amounts. */
function row(name: string): HTMLElement {
  return screen.getByText(name).closest<HTMLElement>(".grocery-item")!;
}

/** The "for Curry, Tacos" links on an item's row, in the order they read. */
function recipeLinks(name: string): HTMLAnchorElement[] {
  return [...row(name).querySelectorAll<HTMLAnchorElement>(".uses a")];
}

describe("GroceryPage", () => {
  it("marks a line whose ingredient has a note without ticking it", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "soba-noodle", name: "soba noodles", note: "Check the label." })],
      }),
    });
    const { user } = renderApp(WEEK);

    await user.click(await screen.findByRole("button", { name: "Note about soba noodles" }));

    expect(screen.getByRole("note")).toHaveTextContent("Check the label.");
    expect(within(row("soba noodles")).getByRole("checkbox")).not.toBeChecked();
  });

  it("defaults to the current week", async () => {
    const backend = mockBackend({ "GET /api/grocery-list": groceryList() });
    renderApp("/groceries");

    await waitFor(() => expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(1));
    expect(loadedRange(backend)).toEqual(["2026-07-27", "2026-08-02"]);
    expect(screen.getByText("7 days of meals")).toBeInTheDocument();
  });

  it("uses the range handed over from the planner", async () => {
    const backend = mockBackend({ "GET /api/grocery-list": groceryList() });
    renderApp("/groceries?start=2026-08-03&end=2026-08-05");

    await waitFor(() => expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(1));
    expect(loadedRange(backend)).toEqual(["2026-08-03", "2026-08-05"]);
    expect(screen.getByText("3 days of meals")).toBeInTheDocument();
  });

  it("counts a single-day range in the singular", async () => {
    mockBackend({ "GET /api/grocery-list": groceryList() });
    renderApp("/groceries?start=2026-08-03&end=2026-08-03");

    expect(await screen.findByText("1 day of meals")).toBeInTheDocument();
  });

  it("reloads when the shopper changes the date range", async () => {
    const backend = mockBackend({ "GET /api/grocery-list": groceryList() });
    renderApp(WEEK);
    await waitFor(() => expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(1));

    // A native date picker sets the value outright rather than typing into it.
    fireEvent.change(screen.getByLabelText(/from/i), { target: { value: "2026-07-29" } });
    await waitFor(() => expect(loadedRange(backend)).toEqual(["2026-07-29", "2026-08-02"]));

    fireEvent.change(screen.getByLabelText(/to/i), { target: { value: "2026-07-31" } });
    await waitFor(() => expect(loadedRange(backend)).toEqual(["2026-07-29", "2026-07-31"]));
  });

  it("ignores a half-cleared range instead of asking for an open-ended one", async () => {
    const backend = mockBackend({ "GET /api/grocery-list": groceryList() });
    renderApp(WEEK);
    await waitFor(() => expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(1));

    fireEvent.change(screen.getByLabelText(/from/i), { target: { value: "" } });

    expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(1);
    expect(screen.getByLabelText(/from/i)).toHaveValue("2026-07-27");
  });

  it("lists what to buy with the amounts each recipe needs", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({
            name: "chicken thighs",
            amounts: ["2 lb", "1½ lb"],
            uses: [
              { recipe_id: 1, recipe_title: "Curry", ingredient_id: 10, quantity: 2, unit: "lb" },
              { recipe_id: 2, recipe_title: "Tacos", ingredient_id: 20, quantity: 1.5, unit: "lb" },
            ],
          }),
        ],
      }),
    });
    renderApp(WEEK);

    await screen.findByText("chicken thighs");
    expect(screen.getByText("To buy")).toBeInTheDocument();
    expect(screen.getByText("1 item")).toBeInTheDocument();
    expect(row("chicken thighs")).toHaveTextContent("· 2 lb + 1½ lb");
    expect(row("chicken thighs")).toHaveTextContent("for Curry, Tacos");
  });

  it("names a recipe once even when it uses the ingredient twice", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({
            name: "olive oil",
            amounts: ["2 tbsp", "1 tbsp"],
            uses: [
              { recipe_id: 1, recipe_title: "Curry", ingredient_id: 11, quantity: 2, unit: "tbsp" },
              { recipe_id: 1, recipe_title: "Curry", ingredient_id: 12, quantity: 1, unit: "tbsp" },
            ],
          }),
        ],
      }),
    });
    renderApp(WEEK);

    await screen.findByText("olive oil");
    expect(row("olive oil")).toHaveTextContent("for Curry");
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
              { recipe_id: 1, recipe_title: "Curry", ingredient_id: 10, quantity: 2, unit: "lb" },
              { recipe_id: 2, recipe_title: "Tacos", ingredient_id: 20, quantity: 1.5, unit: "lb" },
            ],
          }),
        ],
      }),
    });
    renderApp(WEEK);

    await screen.findByText("chicken thighs");
    expect(
      recipeLinks("chicken thighs").map((a) => [a.textContent, a.getAttribute("href")]),
    ).toEqual([
      ["Curry", "/recipes/1?ingredient=10"],
      ["Tacos", "/recipes/2?ingredient=20"],
    ]);
  });

  it("opens the recipe on that ingredient without ticking the item off", async () => {
    // The links sit beside a checkbox whose label used to swallow clicks on
    // anything inside it, so a tap meant for the recipe crossed the line out.
    const backend = mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({
            name: "chicken thighs",
            uses: [
              { recipe_id: 1, recipe_title: "Curry", ingredient_id: 10, quantity: 2, unit: "lb" },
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
    await screen.findByText("chicken thighs");

    await user.click(recipeLinks("chicken thighs")[0]);

    expect(await screen.findByRole("heading", { name: "Curry" })).toBeVisible();
    expect(screen.getByText("chicken thighs").closest("li")).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(backend.requestsTo("POST /api/grocery-list/mark")).toHaveLength(0);
  });

  it("shows an unquantified item without a trailing separator", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ name: "salt", amounts: [], uses: [] })],
      }),
    });
    renderApp(WEEK);

    await screen.findByText("salt");
    expect(row("salt").querySelector(".item-name")!.textContent).toBe("salt");
  });

  it("keeps pantry restocking in its own section", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ name: "chicken thighs" })],
        pantry_restock: [
          groceryItem({ name: "olive oil", amounts: [], from_pantry: true, pantry_item_id: 3 }),
        ],
      }),
    });
    renderApp(WEEK);

    await screen.findByText("olive oil");
    const restock = screen.getByText("Restock pantry").closest<HTMLElement>("section")!;
    expect(within(restock).getByText("olive oil")).toBeInTheDocument();
    expect(within(restock).queryByText("chicken thighs")).not.toBeInTheDocument();
    expect(row("olive oil")).toHaveTextContent("pantry");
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
              { recipe_id: 1, recipe_title: "Biryani", ingredient_id: 30, quantity: 3, unit: "cup" },
            ],
            from_pantry: true,
            pantry_item_id: 7,
          }),
        ],
      }),
    });
    renderApp(WEEK);

    await screen.findByText("rice");
    const stocked = screen.getByText("Already in your pantry").closest<HTMLElement>("details")!;
    expect(within(stocked).getByText("1 item")).toBeInTheDocument();
    // The amount is the point: it is what the decision to buy more rests on.
    expect(row("rice")).toHaveTextContent("· 3 cups");
    expect(row("rice")).toHaveTextContent("for Biryani");
    // Not something to tick off - there is no trip for it.
    expect(within(row("rice")).queryByRole("checkbox")).not.toBeInTheDocument();
    const buy = screen.getByText("To buy").closest<HTMLElement>("section")!;
    expect(within(buy).queryByText("rice")).not.toBeInTheDocument();
  });

  it("opens the pantry section when it is the only thing on the page", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        in_pantry: [groceryItem({ name: "rice", from_pantry: true, pantry_item_id: 7 })],
      }),
    });
    renderApp(WEEK);

    await screen.findByText("rice");
    expect(screen.getByText("Already in your pantry").closest("details")).toHaveAttribute(
      "open",
    );
    expect(screen.queryByText("Nothing to buy")).not.toBeInTheDocument();
  });

  it("moves a stocked item onto the list when asked to buy it anyway", async () => {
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
    await screen.findByText("rice");

    await user.click(screen.getByRole("button", { name: "Buy anyway" }));

    await waitFor(() =>
      expect(backend.requestsTo("PUT /api/pantry/7")[0].body).toEqual({ in_stock: false }),
    );
    // It comes back as a normal line to tick off at the shop.
    await waitFor(() =>
      expect(within(row("rice")).getByRole("checkbox")).toBeInTheDocument(),
    );
    expect(screen.queryByRole("button", { name: "Buy anyway" })).not.toBeInTheDocument();
  });

  it("reports a failure to move a stocked item onto the list", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        in_pantry: [groceryItem({ name: "rice", from_pantry: true, pantry_item_id: 7 })],
      }),
      "PUT /api/pantry/7": new HttpError(503, "Server is restarting"),
    });
    const { user } = renderApp(WEEK);
    await screen.findByText("rice");

    await user.click(screen.getByRole("button", { name: "Buy anyway" }));

    expect(await screen.findByText("Server is restarting")).toBeInTheDocument();
    // Still where it was, rather than looking like it moved.
    expect(screen.getByRole("button", { name: "Buy anyway" })).toBeInTheDocument();
  });

  it("ticks an item off immediately, then tells the server", async () => {
    // Waiting for a round trip in a supermarket aisle feels broken.
    let release: () => void = () => {};
    const backend = mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "chicken", name: "chicken thighs" })],
      }),
      "POST /api/grocery-list/mark": () => new Promise<undefined>((r) => (release = () => r(undefined))),
    });
    const { user } = renderApp(WEEK);
    await screen.findByText("chicken thighs");

    await user.click(within(row("chicken thighs")).getByRole("checkbox"));

    expect(within(row("chicken thighs")).getByRole("checkbox")).toBeChecked();
    expect(backend.requestsTo("POST /api/grocery-list/mark")[0].body).toEqual({
      key: "chicken",
      status: "bought",
    });
    release();
  });

  it("unticks an item that was already checked", async () => {
    const backend = mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "chicken", name: "chicken thighs", status: "bought" })],
      }),
      "POST /api/grocery-list/mark": undefined,
    });
    const { user } = renderApp(WEEK);
    await screen.findByText("chicken thighs");

    await user.click(within(row("chicken thighs")).getByRole("checkbox"));

    await waitFor(() =>
      expect(backend.requestsTo("POST /api/grocery-list/mark")[0].body).toEqual({
        key: "chicken",
        status: "to_buy",
      }),
    );
  });

  it("starts a new trip, clearing every mark, and reloads", async () => {
    const backend = mockBackend({
      "GET /api/grocery-list": groceryList({ items: [groceryItem()] }),
      "POST /api/grocery-list/new-trip": undefined,
    });
    const { user } = renderApp(WEEK);
    await waitFor(() => expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "Start a new trip" }));

    await waitFor(() =>
      expect(backend.requestsTo("POST /api/grocery-list/new-trip")).toHaveLength(1),
    );
    await waitFor(() => expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(2));
  });

  it("lets a line be marked as already at home, without ticking it", async () => {
    // Enough avocados on the counter is not the same as avocados in the
    // trolley: the line is not struck through, and the estimate and the
    // cart both leave it out.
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
    await screen.findByText("avocados");

    await user.click(screen.getByRole("button", { name: "avocados: have it already" }));

    expect(within(row("avocados")).getByRole("checkbox")).not.toBeChecked();
    expect(row("avocados")).toHaveClass("have");
    expect(within(row("avocados")).getByText("have it")).toBeInTheDocument();
    expect(backend.requestsTo("POST /api/grocery-list/mark")[0].body).toEqual({
      key: "avocado",
      status: "have",
    });
    release();
  });

  it("can take an at-home mark back", async () => {
    const backend = mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "avocado", name: "avocados", status: "have" })],
      }),
      "POST /api/grocery-list/mark": undefined,
    });
    const { user } = renderApp(WEEK);
    await screen.findByText("avocados");

    await user.click(screen.getByRole("button", { name: "avocados: need it after all" }));

    await waitFor(() =>
      expect(backend.requestsTo("POST /api/grocery-list/mark")[0].body).toEqual({
        key: "avocado",
        status: "to_buy",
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

    const heading = await screen.findByRole("heading", { name: /to buy/i });
    expect(heading).toHaveTextContent("2 items");
    expect(heading).toHaveTextContent("1 you have");
  });

  it("explains an empty list rather than showing a bare page", async () => {
    mockBackend({ "GET /api/grocery-list": groceryList() });
    renderApp(WEEK);

    expect(await screen.findByText("Nothing to buy")).toBeInTheDocument();
    // Staples are marked out of stock under Ingredients now, not in a pantry.
    const note = screen.getByText(/mark a staple out of stock under/);
    expect(within(note).getByRole("link", { name: "Ingredients" })).toHaveAttribute(
      "href",
      "/ingredients?view=staples",
    );
  });

  it("reports a failed load instead of claiming there is nothing to buy", async () => {
    mockBackend({ "GET /api/grocery-list": new HttpError(500, "Database is down") });
    renderApp(WEEK);

    expect(await screen.findByText(/Couldn't load your grocery list/)).toBeInTheDocument();
    expect(screen.getByText("Database is down")).toBeInTheDocument();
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
    await screen.findByText(/Couldn't load your grocery list/);

    await user.click(screen.getByRole("button", { name: /try again/i }));

    expect(await screen.findByText("chicken thighs")).toBeInTheDocument();
    expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(2);
  });

  it("keeps a tick the server never took, and says it is unsaved", async () => {
    // Mid-aisle the mark means "it is in the cart". Taking it back because the
    // signal went would lose the one thing the shopper actually did.
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "chicken", name: "chicken thighs" })],
      }),
      "POST /api/grocery-list/mark": new HttpError(503, "Server is restarting"),
    });
    const { user } = renderApp(WEEK);
    await screen.findByText("chicken thighs");

    await user.click(within(row("chicken thighs")).getByRole("checkbox"));

    expect(within(row("chicken thighs")).getByRole("checkbox")).toBeChecked();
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
    await screen.findByText("chicken thighs");
    await user.click(within(row("chicken thighs")).getByRole("checkbox"));
    await screen.findByText(/1 mark not saved yet/);

    reachable = true;
    await user.click(screen.getByRole("button", { name: "Save now" }));

    await waitFor(() =>
      expect(screen.queryByText(/not saved yet/)).not.toBeInTheDocument(),
    );
    expect(within(row("chicken thighs")).getByRole("checkbox")).toBeChecked();
    expect(backend.requestsTo("POST /api/grocery-list/mark")).toHaveLength(2);
  });

  it("does not let a later reload undo an unsaved tick", async () => {
    // Ticking a second item reloads the list, and the server's copy has never
    // heard of the first tick.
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
    await screen.findByText("chicken thighs");

    await user.click(within(row("chicken thighs")).getByRole("checkbox"));
    await screen.findByText(/1 mark not saved yet/);
    await user.click(within(row("rice")).getByRole("checkbox"));

    await waitFor(() => expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(2));
    expect(within(row("chicken thighs")).getByRole("checkbox")).toBeChecked();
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
    await screen.findByText("chicken thighs");

    await user.click(within(row("chicken thighs")).getByRole("checkbox"));

    expect(
      await screen.findByText(/Showing the last version that loaded/),
    ).toBeInTheDocument();
    expect(screen.getByText("chicken thighs")).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't load your grocery list/)).not.toBeInTheDocument();
  });

  it("reports a failure to start a new trip", async () => {
    mockBackend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ name: "chicken thighs" })],
      }),
      "POST /api/grocery-list/new-trip": new HttpError(503, "Server is restarting"),
    });
    const { user } = renderApp(WEEK);
    await screen.findByText("chicken thighs");

    await user.click(screen.getByRole("button", { name: "Start a new trip" }));

    expect(await screen.findByText("Server is restarting")).toBeInTheDocument();
    expect(screen.getByText("chicken thighs")).toBeInTheDocument();
  });
});
