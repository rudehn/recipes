/**
 * Prices on the grocery list.
 *
 * The point of interest is honesty rather than layout. A total that leaves
 * out the lines it could not match reads exactly like a complete one, so
 * coverage has to be on screen beside it, and the list has to look completely
 * normal when there are no prices at all - which is the state anyone without
 * a Kroger account is permanently in.
 */

import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { groceryItem, groceryList, pricedBackend } from "../test/fixtures";
import { renderApp } from "../test/render";

const NOW = new Date(2026, 6, 29, 12, 0);
const WEEK = "/groceries?start=2026-07-27&end=2026-08-02";

const STORE = {
  location_id: "01400765",
  name: "Kroger - Kroger Riverside",
  address: "601 Woodman Dr, Dayton, OH 45431",
  chain: "KROGER",
};

const flour = groceryItem({
  key: "all-purpose-flour",
  name: "flour",
  price: {
    product_id: "0001",
    description: "Kroger® All Purpose Flour",
    size: "5 lb",
    regular: 2.59,
    promo: null,
    aisle: "AISLE 18",
    in_stock: true,
    estimated: null,
  },
});

const sugar = groceryItem({
  key: "granulated-sugar",
  name: "sugar",
  price: {
    product_id: "0002",
    description: "Kroger® Granulated Sugar",
    size: "4 lb",
    regular: 3.99,
    promo: 2.99,
    aisle: "AISLE 18",
    in_stock: true,
    estimated: null,
  },
});

// Nothing at the store matched it, which the prices response says.
const saffron = groceryItem({ key: "saffron", name: "saffron", issue: "no_match" });

const onion = groceryItem({
  key: "onion",
  name: "onion",
  price: {
    product_id: "0001",
    description: "Green Onions",
    size: "1 bunch",
    regular: 1.19,
    promo: null,
    aisle: "PRODUCE",
    in_stock: true,
    estimated: null,
  },
});

/** Best fit first, and deliberately unfiltered: the automatic pick was wrong. */
const ALTERNATIVES = [
  {
    product_id: "0001",
    description: "Green Onions",
    size: "1 bunch",
    regular: 1.19,
    promo: null,
    aisle: "PRODUCE",
    in_stock: true,
    estimated: null,
  },
  {
    product_id: "0002",
    description: "Jumbo Yellow Onions",
    size: "1 lb",
    regular: 1.29,
    promo: null,
    aisle: "PRODUCE TABLE 6",
    in_stock: true,
    estimated: null,
  },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

function withList(list: unknown) {
  return pricedBackend({
    "GET /api/pricing/status": { enabled: true, store: STORE },
    "GET /api/grocery-list": list,
  });
}

describe("grocery list pricing", () => {
  it("shows the total with how much of the list it covers", async () => {
    withList(
      groceryList({
        items: [flour, sugar, saffron],
        pricing: { store: STORE, total: 5.58, saved: 0, priced: 2, total_lines: 3 },
      }),
    );

    renderApp(WEEK);

    expect(await screen.findByText("est. $5.58")).toBeInTheDocument();
    expect(screen.getByText(/2 of 3 priced/)).toBeInTheDocument();
    expect(screen.getByText(/1 not matched/)).toBeInTheDocument();
    expect(screen.getByText(STORE.name)).toBeInTheDocument();
  });

  it("puts the price and Kroger's own product name on each line", async () => {
    withList(groceryList({ items: [flour], pricing: { store: STORE, total: 2.59, saved: 0, priced: 1, total_lines: 1 } }));

    renderApp(WEEK);

    const row = (await screen.findByText("flour")).closest(".grocery-item")!;
    expect(within(row as HTMLElement).getByText("$2.59")).toBeInTheDocument();
    // Shown exactly as Kroger returns it, never reworded.
    expect(
      within(row as HTMLElement).getByText(/Kroger® All Purpose Flour · 5 lb/),
    ).toBeInTheDocument();
  });

  it("shows the sale price against the regular one", async () => {
    withList(groceryList({ items: [sugar], pricing: { store: STORE, total: 2.99, saved: 0, priced: 1, total_lines: 1 } }));

    renderApp(WEEK);

    const row = (await screen.findByText("sugar")).closest(".grocery-item")!;
    expect(within(row as HTMLElement).getByText("$3.99").tagName).toBe("S");
    expect(within(row as HTMLElement).getByText("$2.99")).toBeInTheDocument();
  });

  it("costs a weight-sold item at its rate, keeping Kroger's price beside it", async () => {
    /*
     * Kroger's "1 lb" on fresh chicken thighs is $4.49 *per pound*, not a
     * pack, so three pounds is $13.47. Counting the shelf figure understated
     * that line by two thirds. Kroger's own price is shown alongside rather
     * than replaced, since altering it is not allowed.
     */
    withList(
      groceryList({
        items: [
          groceryItem({
            key: "chicken-thigh",
            name: "chicken thighs",
            amounts: ["3 lb"],
            price: {
              product_id: "0003",
              description: "Perdue® Fresh Boneless Skinless Chicken Thighs",
              size: "1 lb",
              regular: 4.49,
              promo: null,
              aisle: "MEAT",
              in_stock: true,
              estimated: 13.47,
            },
          }),
        ],
        pricing: { store: STORE, total: 13.47, saved: 0, priced: 1, total_lines: 1 },
      }),
    );

    renderApp(WEEK);

    const row = (await screen.findByText("chicken thighs")).closest(".grocery-item")!;
    expect(within(row as HTMLElement).getByText("$13.47")).toBeInTheDocument();
    expect(
      within(row as HTMLElement).getByText(/Perdue® Fresh Boneless Skinless Chicken Thighs · \$4\.49 \/ 1 lb/),
    ).toBeInTheDocument();
  });

  it("leaves an unmatched line with no price rather than a zero", async () => {
    withList(
      groceryList({
        items: [saffron],
        pricing: { store: STORE, total: 2.59, saved: 0, priced: 0, total_lines: 1 },
      }),
    );

    renderApp(WEEK);

    const row = (await screen.findByText("saffron")).closest(".grocery-item")!;
    expect(within(row as HTMLElement).queryByText(/\$/)).not.toBeInTheDocument();
  });

  it("offers alternatives when the price is tapped, and pins the one chosen", async () => {
    const backend = pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [onion],
        pricing: { store: STORE, total: 1.19, saved: 0, priced: 1, total_lines: 1 },
      }),
      "GET /api/pricing/alternatives": ALTERNATIVES,
      "PUT /api/pricing/match": undefined,
    });

    const { user } = renderApp(WEEK);

    // Nothing is fetched until asked for: the panel costs a search.
    await screen.findByText("onion");
    expect(backend.requestsTo("GET /api/pricing/alternatives")).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: /Choose a different product/ }));

    const panel = await screen.findByRole("group", { name: "Products for onion" });
    await user.click(within(panel).getByRole("button", { name: /Jumbo Yellow Onions/ }));

    await waitFor(() =>
      expect(backend.requestsTo("PUT /api/pricing/match")).toHaveLength(1),
    );
    expect(backend.requestsTo("PUT /api/pricing/match")[0].body).toEqual({
      canonical_key: "onion",
      product_id: "0002",
    });
  });

  it("searches the alternatives in words of the shopper's own", async () => {
    // A misspelled ingredient finds nothing under its own name, however many
    // times the panel opens. Typing the right word is the way out.
    const backend = pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [onion],
        pricing: { store: STORE, total: 1.19, saved: 0, priced: 1, total_lines: 1 },
      }),
      "GET /api/pricing/alternatives": ALTERNATIVES,
      "PUT /api/pricing/match": undefined,
    });

    const { user } = renderApp(WEEK);
    await screen.findByText("onion");
    await user.click(screen.getByRole("button", { name: /Choose a different product/ }));
    const panel = await screen.findByRole("group", { name: "Products for onion" });

    const field = within(panel).getByRole("textbox", { name: "Search products for onion" });
    expect(field).toHaveValue("onion");
    await user.clear(field);
    await user.type(field, "sweet onion");

    await waitFor(() =>
      expect(
        backend.requestsTo("GET /api/pricing/alternatives").map((r) => r.searchParams.get("q")),
      ).toContain("sweet onion"),
    );
    // Still pinned under the ingredient, whatever was typed.
    await user.click(
      within(await screen.findByRole("group", { name: "Products for onion" })).getByRole(
        "button",
        { name: /Jumbo Yellow Onions/ },
      ),
    );
    await waitFor(() => expect(backend.requestsTo("PUT /api/pricing/match")).toHaveLength(1));
    expect(backend.requestsTo("PUT /api/pricing/match")[0].body).toEqual({
      canonical_key: "onion",
      product_id: "0002",
    });
  });

  it("marks the product in force among the alternatives", async () => {
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [onion],
        pricing: { store: STORE, total: 1.19, saved: 0, priced: 1, total_lines: 1 },
      }),
      "GET /api/pricing/alternatives": ALTERNATIVES,
    });

    const { user } = renderApp(WEEK);
    await user.click(
      await screen.findByRole("button", { name: /Choose a different product/ }),
    );

    // Scoped to the panel: the toggle's own label names the product too.
    const panel = await screen.findByRole("group", { name: "Products for onion" });
    expect(within(panel).getByRole("button", { name: /Green Onions/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      within(panel).getByRole("button", { name: /Jumbo Yellow Onions/ }),
    ).toHaveAttribute("aria-pressed", "false");
  });

  it("still lists the product in force when the search misses it", async () => {
    /*
     * Kroger's search is fuzzy and answers a different limit with a different
     * set, so the automatic pick can genuinely be absent from the
     * alternatives to itself - black pepper matched whole peppercorns, which
     * a narrower search for the same term does not return. Without this the
     * panel shows nothing marked as chosen.
     */
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [onion],
        pricing: { store: STORE, total: 1.19, saved: 0, priced: 1, total_lines: 1 },
      }),
      // The onion the row is actually priced at is not among these.
      "GET /api/pricing/alternatives": [ALTERNATIVES[1]],
    });

    const { user } = renderApp(WEEK);
    await user.click(
      await screen.findByRole("button", { name: /Choose a different product/ }),
    );

    const panel = await screen.findByRole("group", { name: "Products for onion" });
    expect(within(panel).getByRole("button", { name: /Green Onions/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("lets a line with no match be given one", async () => {
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [saffron],
        pricing: { store: STORE, total: 2.59, saved: 0, priced: 0, total_lines: 1 },
      }),
      "GET /api/pricing/alternatives": ALTERNATIVES,
    });

    const { user } = renderApp(WEEK);

    // The affordance is there precisely because the automatic pass failed.
    const toggle = await screen.findByRole("button", { name: /not priced/ });
    expect(within(toggle).getByText("no match")).toBeInTheDocument();

    await user.click(toggle);
    const panel = await screen.findByRole("group", { name: "Products for saffron" });
    expect(within(panel).getByRole("button", { name: /Green Onions/ })).toBeInTheDocument();
  });

  it("can mark a line as one not to price", async () => {
    const backend = pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [saffron],
        pricing: { store: STORE, total: 2.59, saved: 0, priced: 0, total_lines: 1 },
      }),
      "GET /api/pricing/alternatives": ALTERNATIVES,
      "PUT /api/pricing/match": undefined,
    });

    const { user } = renderApp(WEEK);
    await user.click(await screen.findByRole("button", { name: /not priced/ }));
    const panel = await screen.findByRole("group", { name: "Products for saffron" });
    await user.click(within(panel).getByRole("button", { name: /Don.t price this/ }));

    await waitFor(() =>
      expect(backend.requestsTo("PUT /api/pricing/match")[0].body).toEqual({
        canonical_key: "saffron",
        product_id: null,
      }),
    );
  });

  it("offers no product choice when no store is set", async () => {
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/grocery-list": groceryList({ items: [saffron], pricing: null }),
    });

    renderApp(WEEK);

    await screen.findByText("saffron");
    expect(screen.queryByRole("button", { name: /Choose a product/ })).not.toBeInTheDocument();
  });

  it("looks like an ordinary list when there is no pricing at all", async () => {
    withList(groceryList({ items: [saffron], pricing: null }));

    renderApp(WEEK);

    expect(await screen.findByText("saffron")).toBeInTheDocument();
    expect(screen.queryByText(/est\. \$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/priced/)).not.toBeInTheDocument();
  });

  it("opens the ingredient's page from its product panel", async () => {
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [onion],
        pricing: { store: STORE, total: 1.19, saved: 0, priced: 1, total_lines: 1 },
      }),
      "GET /api/pricing/alternatives": ALTERNATIVES,
    });
    const { user } = renderApp(WEEK);
    await screen.findByText("onion");

    await user.click(screen.getByRole("button", { name: /Choose a different product/ }));

    const panel = await screen.findByRole("group", { name: "Products for onion" });
    expect(within(panel).getByRole("link", { name: "Open onion’s page" })).toHaveAttribute(
      "href",
      `/ingredients/${onion.key}`,
    );
  });
});

describe("remembered picks", () => {
  const handPicked = groceryItem({
    ...onion,
    key: "onion",
    hand_picked: true,
    price: { ...onion.price!, description: "Jumbo Yellow Onions", product_id: "0002" },
  });

  it("says when the product was the shopper's own choice, and that nothing is left to do", async () => {
    // The choice is remembered either way. A remembered choice nobody can
    // see is indistinguishable from a guess - and a "your pick" tag read as
    // a job still to do in the Kroger app, so the mark explains itself.
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [handPicked, flour],
        pricing: { store: STORE, total: 3.88, saved: 0, priced: 2, total_lines: 2 },
      }),
    });

    const { user } = renderApp(WEEK);
    await screen.findByText("onion");

    expect(screen.queryByText("your pick")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "flour: about your choice" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "onion: about your choice" }));
    expect(screen.getByRole("note")).toHaveTextContent(
      /You chose this product.*nothing to change in the Kroger app/,
    );
  });

  it("tells a line left unpriced on purpose apart from a miss", async () => {
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({ ...saffron, hand_picked: true, issue: null }),
          groceryItem({ name: "bay leaf", issue: "no_match" }),
        ],
        pricing: { store: STORE, total: 0, saved: 0, priced: 0, total_lines: 2 },
      }),
    });

    const { user } = renderApp(WEEK);

    const saffronRow = (await screen.findByText("saffron")).closest(".grocery-item")!;
    expect(within(saffronRow as HTMLElement).getByText("not priced")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "saffron: about your choice" }));
    expect(screen.getByRole("note")).toHaveTextContent(/You chose not to price this/);
    const bayRow = screen.getByText("bay leaf").closest(".grocery-item")!;
    expect(within(bayRow as HTMLElement).getByText("no match")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "bay leaf: about your choice" }),
    ).not.toBeInTheDocument();
  });

  it("goes back to the automatic pick from the mark", async () => {
    const backend = pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [handPicked],
        pricing: { store: STORE, total: 1.19, saved: 0, priced: 1, total_lines: 1 },
      }),
      "DELETE /api/pricing/match": undefined,
    });

    const { user } = renderApp(WEEK);
    await user.click(await screen.findByRole("button", { name: "onion: about your choice" }));
    await user.click(
      within(screen.getByRole("note")).getByRole("button", { name: "Back to the automatic pick" }),
    );

    await waitFor(() => expect(backend.requestsTo("DELETE /api/pricing/match")).toHaveLength(1));
    expect(backend.requestsTo("DELETE /api/pricing/match")[0].searchParams.get("key")).toBe("onion");
  });

  it("offers a way back to the automatic pick, and only on a hand-picked line", async () => {
    const backend = pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [handPicked, flour],
        pricing: { store: STORE, total: 3.88, saved: 0, priced: 2, total_lines: 2 },
      }),
      "GET /api/pricing/alternatives": ALTERNATIVES,
      "DELETE /api/pricing/match": undefined,
    });

    const { user } = renderApp(WEEK);
    await screen.findByText("onion");

    await user.click(screen.getByRole("button", { name: /^flour: .*Choose a different product/ }));
    const flourPanel = await screen.findByRole("group", { name: "Products for flour" });
    expect(
      within(flourPanel).queryByRole("button", { name: /back to the automatic pick/i }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^onion: .*Choose a different product/ }));
    const onionPanel = await screen.findByRole("group", { name: "Products for onion" });
    await user.click(
      within(onionPanel).getByRole("button", { name: /back to the automatic pick/i }),
    );

    await waitFor(() => expect(backend.requestsTo("DELETE /api/pricing/match")).toHaveLength(1));
    expect(backend.requestsTo("DELETE /api/pricing/match")[0].searchParams.get("key")).toBe(
      "onion",
    );
    // The list is asked for again, since the line now prices differently.
    await waitFor(() => expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(2));
  });

  it("says what the offers took off the total", async () => {
    withList(
      groceryList({
        items: [sugar],
        pricing: { store: STORE, total: 2.99, saved: 1.0, priced: 1, total_lines: 1 },
      }),
    );

    renderApp(WEEK);

    expect(await screen.findByText("$1.00 off with offers")).toBeInTheDocument();
  });

  it("no longer lists offers on the grocery page", async () => {
    // The list's own lines show a sale price and the total says what the
    // offers saved. What a discount is good for is deciding what to cook,
    // and that lives with the recipes.
    withList(groceryList({ items: [sugar] }));

    renderApp(WEEK);

    await screen.findByText("sugar");
    expect(screen.queryByText(/^On sale/)).not.toBeInTheDocument();
  });

  it("says when the store is out of a line's product today", async () => {
    withList(
      groceryList({
        items: [groceryItem({ ...flour, price: { ...flour.price!, in_stock: false } })],
        pricing: { store: STORE, total: 2.59, saved: 0, priced: 1, total_lines: 1 },
      }),
    );

    renderApp(WEEK);

    const row = (await screen.findByText("flour")).closest(".grocery-item")!;
    expect(within(row as HTMLElement).getByText("out of stock today")).toBeInTheDocument();
    // Still priced: it is the right product, just not on the shelf this morning.
    expect(within(row as HTMLElement).getByText("$2.59")).toBeInTheDocument();
  });
});

describe("walking the store", () => {
  const meat = groceryItem({
    key: "chicken",
    name: "chicken",
    price: { ...flour.price!, description: "Chicken Thighs", aisle: "MEAT" },
  });
  const bread = groceryItem({
    key: "bread-flour",
    name: "bread flour",
    price: { ...flour.price!, aisle: "AISLE 3" },
  });
  const salt = groceryItem({ key: "salt", name: "salt" });

  function rowNames(): string[] {
    return [...document.querySelectorAll(".grocery-item .name")].map((n) => n.textContent ?? "");
  }

  it("orders by name until asked, then by aisle with the aisles named", async () => {
    // Numbered aisles first and in order, departments after, and lines with
    // no aisle last under a heading that says so.
    withList(groceryList({ items: [meat, salt, bread, flour] }));
    const { user } = renderApp(WEEK);
    await screen.findByText("flour");

    expect(screen.queryByText("MEAT")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "By aisle" }));

    expect(rowNames()).toEqual(["bread flour", "flour", "chicken", "salt"]);
    const heads = [...document.querySelectorAll(".aisle-head")].map((h) => h.textContent);
    expect(heads).toEqual(["AISLE 3", "AISLE 18", "MEAT", "Elsewhere"]);

    await user.click(screen.getByRole("button", { name: "By name" }));
    expect(screen.queryByText("MEAT")).not.toBeInTheDocument();
  });

  it("offers no ordering when no line has an aisle", async () => {
    withList(groceryList({ items: [salt] }));
    renderApp(WEEK);

    await screen.findByText("salt");
    expect(screen.queryByRole("button", { name: "By aisle" })).not.toBeInTheDocument();
  });

  it("says why a number is doubtful, in the price column", async () => {
    // Nine cups of corn against a 10 oz can cannot be sized, so the count
    // is one by default; the column says so rather than showing a figure
    // that reads as worked out.
    withList(
      groceryList({
        items: [
          groceryItem({
            key: "corn",
            name: "corn",
            amounts: ["9 cups"],
            issue: "unsized",
            price: { ...flour.price!, description: "Whole Kernel Corn", size: "10 oz" },
          }),
        ],
        pricing: { store: STORE, total: 0.99, saved: 0, priced: 1, total_lines: 1 },
      }),
    );

    renderApp(WEEK);

    const row = (await screen.findByText("corn")).closest(".grocery-item")!;
    expect(
      within(row as HTMLElement).getByText("can't size 9 cups against 10 oz"),
    ).toBeInTheDocument();
  });

  it("points at the recipe line when the recipe is what is wrong", async () => {
    // The product is not the problem: the amount ended up in the name. The
    // popover says so above the products and links to the row.
    withList(
      groceryList({
        items: [
          groceryItem({
            key: "1-avocado",
            name: "1 avocado",
            amounts: [],
            issue: "amount_in_name",
            uses: [
              {
                recipe_id: 15,
                recipe_title: "Fresh Corn Salsa",
                ingredient_id: 77,
                quantity: null,
                unit: null,
              },
            ],
          }),
        ],
        pricing: null,
      }),
    );

    const { user } = renderApp(WEEK);
    const row = (await screen.findByText("1 avocado")).closest(".grocery-item")!;
    expect(within(row as HTMLElement).getByText("amount is in the name")).toBeInTheDocument();

    await user.click(within(row as HTMLElement).getByRole("button", { name: /not priced/ }));

    const fix = await screen.findByRole("link", { name: /fix the recipe line/ });
    expect(fix).toHaveAttribute("href", expect.stringMatching(/^\/recipes\/15\?/));
  });

  it("splits the shortfall by cause in the summary", async () => {
    withList(
      groceryList({
        items: [
          flour,
          saffron,
          groceryItem({ key: "lettuce", name: "lettuce", amounts: [], issue: "no_amount" }),
        ],
        pricing: { store: STORE, total: 2.59, saved: 0, priced: 1, total_lines: 3 },
      }),
    );

    renderApp(WEEK);

    expect(await screen.findByText(/1 of 3 priced/)).toBeInTheDocument();
    expect(screen.getByText(/1 not matched/)).toBeInTheDocument();
    expect(screen.getByText(/1 need a look/)).toBeInTheDocument();
  });

  it("shows the list before the prices arrive", async () => {
    // The list is served from the database alone; prices fill in when
    // Kroger answers. Held open, the page must already show what to buy.
    let release: () => void = () => {};
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({ items: [groceryItem({ ...flour, price: null })] }),
      "GET /api/grocery-list/prices": () =>
        new Promise((r) => {
          release = () =>
            r({
              pricing: { store: STORE, total: 2.59, saved: 0, priced: 1, total_lines: 1 },
              lines: [{ key: flour.key, price: flour.price, hand_picked: false, issue: null }],
            });
        }),
    });

    renderApp(WEEK);

    expect(await screen.findByText("flour")).toBeInTheDocument();
    expect(screen.queryByText("est. $2.59")).not.toBeInTheDocument();
    release();
    expect(await screen.findByText("est. $2.59")).toBeInTheDocument();
  });

  it("carries a recipe-side reason on the row when there is no store to price at", async () => {
    pricedBackend({
      "GET /api/pricing/status": { enabled: false, store: null },
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "lettuce", name: "lettuce", amounts: [], issue: "no_amount" })],
      }),
    });

    renderApp(WEEK);

    const row = (await screen.findByText("lettuce")).closest(".grocery-item")!;
    expect(within(row as HTMLElement).getByText("no amount")).toBeInTheDocument();
  });
});

describe("a cheaper product", () => {
  const cheaperFlour = {
    key: "all-purpose-flour",
    saves: 0.9,
    product: {
      product_id: "0009",
      description: "Gold Medal All Purpose Flour",
      size: "5 lb",
      regular: 1.69,
      promo: null,
      aisle: "AISLE 18",
      in_stock: true,
      estimated: 1.69,
      image: "https://img.test/0009",
    },
  };

  it("is marked on the line, and switched to with a tap", async () => {
    const backend = pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [flour, sugar],
        pricing: { store: STORE, total: 5.58, saved: 1, priced: 2, total_lines: 2 },
      }),
      "GET /api/grocery-list/cheaper": [cheaperFlour],
      "PUT /api/pricing/match": undefined,
    });

    const { user } = renderApp(WEEK);
    await user.click(await screen.findByRole("button", { name: "flour: $0.90 cheaper" }));

    const note = screen.getByRole("note");
    expect(note).toHaveTextContent("Gold Medal All Purpose Flour · 5 lb");
    expect(note).toHaveTextContent("$1.69, saves $0.90");
    expect(note.querySelector("img")).toHaveAttribute("src", "https://img.test/0009");
    expect(screen.queryByRole("button", { name: /sugar: .* cheaper/ })).not.toBeInTheDocument();

    await user.click(within(note).getByRole("button", { name: "Switch to it" }));

    await waitFor(() => expect(backend.requestsTo("PUT /api/pricing/match")).toHaveLength(1));
    expect(backend.requestsTo("PUT /api/pricing/match")[0].body).toEqual({
      canonical_key: "all-purpose-flour",
      product_id: "0009",
    });
  });

  it("is not offered on a line already at home", async () => {
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [{ ...flour, status: "have" }],
        pricing: { store: STORE, total: 0, saved: 0, priced: 0, total_lines: 0 },
      }),
      "GET /api/grocery-list/cheaper": [cheaperFlour],
    });

    renderApp(WEEK);
    await screen.findByText("flour");

    expect(screen.queryByRole("button", { name: /cheaper/ })).not.toBeInTheDocument();
  });
});

describe("product pictures", () => {
  it("shows the package beside the price", async () => {
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [
          { ...flour, price: { ...flour.price!, image: "https://img.test/0001" } },
          sugar,
        ],
        pricing: { store: STORE, total: 5.58, saved: 1, priced: 2, total_lines: 2 },
      }),
    });

    renderApp(WEEK);
    await screen.findByText("flour");

    const flourRow = screen.getByText("flour").closest<HTMLElement>(".grocery-item")!;
    expect(flourRow.querySelector("img.product-image")).toHaveAttribute(
      "src",
      "https://img.test/0001",
    );
    // No picture is no frame at all, not a broken one.
    const sugarRow = screen.getByText("sugar").closest<HTMLElement>(".grocery-item")!;
    expect(sugarRow.querySelector("img")).toBeNull();
  });
});
