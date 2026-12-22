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

import { HttpError } from "../test/backend";
import { groceryItem, groceryList, pricedBackend } from "../test/fixtures";
import { findLine, haveIt, line, listRequests } from "../test/groceries";
import { renderApp } from "../test/render";

const NOW = new Date(2026, 6, 29, 12, 0);
const WEEK = "/groceries?start=2026-07-29&end=2026-08-02";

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
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

/** The card beside the list with what it all comes to. */
const estimate = () => screen.findByRole("region", { name: "Estimate" });

/** The dialog a line's product is chosen in. */
const picker = (name: string) =>
  screen.findByRole("dialog", { name: `Product for “${name}”` });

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

    const card = await estimate();
    expect(await within(card).findByText("$5.58")).toBeInTheDocument();
    expect(card).toHaveTextContent(`2 of 3 products priced at ${STORE.name}, 1 with no match`);
    expect(within(card).getByRole("link", { name: "Change store" })).toHaveAttribute(
      "href",
      "/settings",
    );
  });

  it("puts the price and Kroger's own product name on each line", async () => {
    withList(groceryList({ items: [flour], pricing: { store: STORE, total: 2.59, saved: 0, priced: 1, total_lines: 1 } }));

    renderApp(WEEK);

    // Shown exactly as Kroger returns it, never reworded.
    const product = await screen.findByRole("button", {
      name: "flour: Kroger® All Purpose Flour. Choose a different product",
    });
    expect(product).toHaveTextContent("Kroger® All Purpose Flour5 lb · $2.59");
    expect(within(line("flour")).getAllByText("$2.59")).toHaveLength(2);
  });

  it("shows the sale price against the regular one", async () => {
    withList(groceryList({ items: [sugar], pricing: { store: STORE, total: 2.99, saved: 0, priced: 1, total_lines: 1 } }));

    renderApp(WEEK);

    const product = await screen.findByRole("button", { name: /^sugar: Kroger/ });
    // Said as well as struck through, which is not read out.
    expect(within(product).getByText("$3.99").closest("s")).toHaveTextContent("was $3.99");
    expect(within(product).getByText("$2.99")).toBeInTheDocument();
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

    const product = await screen.findByRole("button", { name: /^chicken thighs: Perdue/ });
    expect(product).toHaveTextContent(
      "Perdue® Fresh Boneless Skinless Chicken Thighs1 lb · $4.49",
    );
    expect(within(line("chicken thighs")).getByText("$13.47")).toBeInTheDocument();
  });

  it("leaves an unmatched line with no price rather than a zero", async () => {
    withList(
      groceryList({
        items: [saffron],
        pricing: { store: STORE, total: 2.59, saved: 0, priced: 0, total_lines: 1 },
      }),
    );

    renderApp(WEEK);

    const row = await findLine("saffron");
    expect(within(row).queryByText(/\$/)).not.toBeInTheDocument();
  });

  it("offers alternatives when the product is tapped, and pins the one chosen", async () => {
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
    const product = await screen.findByRole("button", {
      name: "onion: Green Onions. Choose a different product",
    });
    expect(backend.requestsTo("GET /api/pricing/alternatives")).toHaveLength(0);

    await user.click(product);

    const panel = await picker("onion");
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
    await findLine("onion");
    await user.click(await screen.findByRole("button", { name: /Choose a different product/ }));
    const panel = await picker("onion");

    const field = within(panel).getByRole("textbox", { name: "Search products" });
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
      within(await picker("onion")).getByRole("button", { name: /Jumbo Yellow Onions/ }),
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
    const panel = await picker("onion");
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

    const panel = await picker("onion");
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
    expect(within(line("saffron")).getByText("No match")).toBeInTheDocument();

    await user.click(toggle);
    const panel = await picker("saffron");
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
    const panel = await picker("saffron");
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

    await findLine("saffron");
    expect(screen.queryByRole("button", { name: /Choose a product/ })).not.toBeInTheDocument();
  });

  it("looks like an ordinary list when there is no pricing at all", async () => {
    withList(groceryList({ items: [saffron], pricing: null }));

    renderApp(WEEK);

    expect(await screen.findByText("saffron")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Estimate" })).not.toBeInTheDocument();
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
    await findLine("onion");

    await user.click(await screen.findByRole("button", { name: /Choose a different product/ }));

    const panel = await picker("onion");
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
    // a job still to do in the Kroger app, so where it is chosen explains it.
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [handPicked, flour],
        pricing: { store: STORE, total: 3.88, saved: 0, priced: 2, total_lines: 2 },
      }),
      "GET /api/pricing/alternatives": ALTERNATIVES,
    });

    const { user } = renderApp(WEEK);
    await user.click(
      await screen.findByRole("button", {
        name: "onion: Jumbo Yellow Onions, your pick. Choose a different product",
      }),
    );

    expect(await picker("onion")).toHaveTextContent(
      "You chose this product. The estimate uses it, and the cart review sends it.",
    );
  });

  it("tells a line left unpriced on purpose apart from a miss", async () => {
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({ ...saffron, hand_picked: true, issue: null }),
          groceryItem({ key: "bay-leaf", name: "bay leaf", issue: "no_match" }),
        ],
        pricing: { store: STORE, total: 0, saved: 0, priced: 0, total_lines: 2 },
      }),
      "GET /api/pricing/alternatives": ALTERNATIVES,
    });

    const { user } = renderApp(WEEK);

    const own = await screen.findByRole("button", {
      name: "saffron: not priced, your choice. Choose a product",
    });
    expect(own).toHaveTextContent("Not priced, by you");
    expect(within(line("bay leaf")).getByText("No match")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "bay leaf: not priced. Choose a product" }),
    ).toHaveTextContent("Choose a product");

    await user.click(own);
    expect(await picker("saffron")).toHaveTextContent(
      "You chose not to price this. It is left out of the estimate and the cart.",
    );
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
    await findLine("onion");

    await user.click(screen.getByRole("button", { name: /^flour: .*Choose a different product/ }));
    const flourPanel = await picker("flour");
    expect(
      within(flourPanel).queryByRole("button", { name: /back to the automatic pick/i }),
    ).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: /^onion: .*Choose a different product/ }));
    const onionPanel = await picker("onion");
    await user.click(
      within(onionPanel).getByRole("button", { name: /back to the automatic pick/i }),
    );

    await waitFor(() => expect(backend.requestsTo("DELETE /api/pricing/match")).toHaveLength(1));
    expect(backend.requestsTo("DELETE /api/pricing/match")[0].searchParams.get("key")).toBe(
      "onion",
    );
    // The list is asked for again, since the line now prices differently.
    await waitFor(() =>
      expect(listRequests(backend, "2026-07-29", "2026-08-02")).toHaveLength(2),
    );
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

    await findLine("sugar");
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

    const other = await screen.findByRole("button", { name: "See other products for flour" });
    expect(line("flour")).toHaveTextContent("Out of stockat this store today.");
    // Still priced: it is the right product, just not on the shelf this morning.
    expect(within(line("flour")).getAllByText("$2.59")).toHaveLength(2);
    expect(other).toBeInTheDocument();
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

  const names = () =>
    screen
      .getAllByRole("button", { name: /^Have it: / })
      .map((button) => button.getAttribute("aria-label")!.replace("Have it: ", ""));

  it("is in the order the store is walked, until asked for A to Z", async () => {
    // The edge first, then the aisles in order, and last the lines with no
    // aisle, under a heading that says so.
    withList(groceryList({ items: [meat, salt, bread, flour] }));
    const { user, unmount } = renderApp(WEEK);
    await screen.findByRole("heading", { name: "Meat" });

    expect(names()).toEqual(["chicken", "bread flour", "flour", "salt"]);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Meat",
      "Aisle 3",
      "Aisle 18",
      "Kroger gives no aisle",
    ]);
    expect(screen.getByRole("heading", { name: "Meat" }).parentElement).toHaveTextContent("1 line");

    await user.click(screen.getByRole("button", { name: "A to Z" }));
    expect(screen.queryByRole("heading", { name: "Meat" })).not.toBeInTheDocument();
    expect(names()).toEqual(["bread flour", "chicken", "flour", "salt"]);
    unmount();

    // A choice, so it is still made next time.
    renderApp(WEEK);
    expect(await screen.findByRole("button", { name: "A to Z" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("offers no ordering when no line has an aisle", async () => {
    withList(groceryList({ items: [salt] }));
    renderApp(WEEK);

    await findLine("salt");
    expect(screen.queryByRole("button", { name: "By aisle" })).not.toBeInTheDocument();
  });

  it("says why a number is doubtful, on the line", async () => {
    // Nine cups of corn against a 10 oz can cannot be sized, so the count
    // is one by default; the line says so rather than showing a figure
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

    expect(await screen.findByRole("button", { name: "Fix the product for corn" }))
      .toBeInTheDocument();
    expect(line("corn")).toHaveTextContent("9 cups against a 10 oz product, priced as 1.");
  });

  it("points at the recipe line when the recipe is what is wrong", async () => {
    // The product is not the problem: the amount ended up in the name. The
    // line says so and links to the recipe's row.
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
                plan_date: "2026-07-29",
                meal_key: "e1",
              },
            ],
          }),
        ],
        pricing: null,
      }),
    );

    renderApp(WEEK);
    const avocado = await findLine("1 avocado");
    expect(within(avocado).getByText("Check the amount")).toBeInTheDocument();

    const fix = within(avocado).getByRole("link", { name: "Fix the recipe line for 1 avocado" });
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

    expect(
      await screen.findByText(
        `1 of 3 products priced at ${STORE.name}, 1 with no match, 1 needs a look`,
        { exact: false },
      ),
    ).toBeInTheDocument();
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

    expect(await findLine("flour")).toBeInTheDocument();
    const card = await estimate();
    expect(card).toHaveTextContent("Looking up prices…");
    release();
    expect(await within(card).findByText("$2.59")).toBeInTheDocument();
  });

  it("keeps a mark on its line when the prices land and the list is put in order", async () => {
    // The list is A to Z until the aisles come with the prices, and may move
    // under the thumb of someone who has just marked a line.
    let release: () => void = () => {};
    const backend = pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [meat, bread, flour].map((item) => ({ ...item, price: null })),
      }),
      "GET /api/grocery-list/prices": () =>
        new Promise((r) => {
          release = () =>
            r({
              pricing: null,
              lines: [meat, bread, flour].map(({ key, price }) => ({
                key,
                price,
                hand_picked: false,
                issue: null,
              })),
            });
        }),
      // Never answered, so no reload can be what puts the mark right.
      "POST /api/grocery-list/mark": () => new Promise(() => {}),
    });
    const { user } = renderApp(WEEK);
    await findLine("flour");
    await waitFor(() =>
      expect(backend.requestsTo("GET /api/grocery-list/prices")).toHaveLength(1),
    );
    expect(names()).toEqual(["bread flour", "chicken", "flour"]);

    await user.click(haveIt("chicken"));
    expect(haveIt("chicken")).toHaveFocus();
    release();

    await screen.findByRole("heading", { name: "Meat" });
    expect(names()).toEqual(["chicken", "bread flour", "flour"]);
    // Nor does the keyboard lose its place in the move.
    expect(haveIt("chicken")).toHaveFocus();
    expect(
      names().filter((name) => haveIt(name).getAttribute("aria-pressed") === "true"),
    ).toEqual(["chicken"]);
    expect(backend.requestsTo("POST /api/grocery-list/mark")[0].body).toEqual({
      key: "chicken",
      status: "have",
      start: "2026-07-29",
      end: "2026-08-02",
    });
  });

  it("keeps the keyboard on the product when the one chosen is in another aisle", async () => {
    let chosen = false;
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": () =>
        groceryList({
          items: [
            chosen ? { ...flour, price: { ...flour.price!, aisle: "BAKERY" } } : flour,
            meat,
          ],
        }),
      "GET /api/pricing/alternatives": ALTERNATIVES,
      "PUT /api/pricing/match": () => {
        chosen = true;
      },
    });
    const { user } = renderApp(WEEK);
    await user.click(await screen.findByRole("button", { name: /^flour: Kroger/ }));
    await user.click(
      await within(await picker("flour")).findByRole("button", { name: /Jumbo Yellow Onions/ }),
    );

    await screen.findByRole("heading", { name: "Bakery" });
    await waitFor(() => expect(screen.getByRole("button", { name: /^flour: Kroger/ })).toHaveFocus());
  });

  it("claims no total when every line is marked Have it", async () => {
    withList(
      groceryList({
        items: [{ ...flour, status: "have" }],
        pricing: { store: STORE, total: 0, saved: 0, priced: 0, total_lines: 0 },
      }),
    );
    const { user } = renderApp(WEEK);

    // Marked before the page was opened, so folded away below.
    await user.click(await screen.findByRole("button", { name: "Have it (1)" }));
    await screen.findByRole("button", { name: /^flour: Kroger/ });
    expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
    expect(screen.queryByText(/products? priced/)).not.toBeInTheDocument();
    // Nor a price to pay on the line, only what a package costs.
    expect(within(line("flour")).getAllByText("$2.59")).toHaveLength(1);
  });

  it("carries a recipe-side reason on the row when there is no store to price at", async () => {
    pricedBackend({
      "GET /api/pricing/status": { enabled: false, store: null },
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "lettuce", name: "lettuce", amounts: [], issue: "no_amount" })],
      }),
    });

    renderApp(WEEK);

    const row = await findLine("lettuce");
    expect(within(row).getByText("No amount")).toBeInTheDocument();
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

  it("is listed with every other one, to switch from there", async () => {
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
    await user.click(await screen.findByRole("button", { name: "Find cheaper products" }));
    const dialog = await screen.findByRole("dialog", { name: "Cheaper products" });
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(1);
    expect(within(dialog).getByText("$1.69, saves $0.90")).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: "Switch flour to Gold Medal All Purpose Flour" }),
    );

    await waitFor(() => expect(backend.requestsTo("PUT /api/pricing/match")).toHaveLength(1));
    expect(backend.requestsTo("PUT /api/pricing/match")[0].body).toEqual({
      canonical_key: "all-purpose-flour",
      product_id: "0009",
    });
  });

  it("says in the dialog when the switch did not go through", async () => {
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({ items: [flour] }),
      "GET /api/grocery-list/cheaper": [cheaperFlour],
      "PUT /api/pricing/match": new HttpError(503, "Server is restarting"),
    });

    const { user } = renderApp(WEEK);
    await user.click(await screen.findByRole("button", { name: "Find cheaper products" }));
    const dialog = await screen.findByRole("dialog", { name: "Cheaper products" });
    await user.click(await within(dialog).findByRole("button", { name: /^Switch flour/ }));

    expect(await within(dialog).findByText("Server is restarting")).toBeInTheDocument();
  });

  it("does not show an earlier failure as the switch's", async () => {
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({
        items: [flour],
        in_pantry: [groceryItem({ key: "rice", name: "rice", from_pantry: true, pantry_item_id: 7 })],
      }),
      "GET /api/grocery-list/cheaper": [cheaperFlour],
      "PUT /api/pantry/7": new HttpError(503, "Server is restarting"),
    });

    const { user } = renderApp(WEEK);
    await user.click(await screen.findByRole("button", { name: "Show 1" }));
    await user.click(screen.getByRole("button", { name: "Need it: rice" }));
    await screen.findByText("Server is restarting");
    await user.click(await screen.findByRole("button", { name: "Find cheaper products" }));

    const dialog = await screen.findByRole("dialog", { name: "Cheaper products" });
    await within(dialog).findByText("flour");
    expect(screen.queryByText("Server is restarting")).not.toBeInTheDocument();
  });

  it("says when there is none", async () => {
    pricedBackend({
      "GET /api/pricing/status": { enabled: true, store: STORE },
      "GET /api/grocery-list": groceryList({ items: [flour] }),
      "GET /api/grocery-list/cheaper": [],
    });

    const { user } = renderApp(WEEK);
    await user.click(await screen.findByRole("button", { name: "Find cheaper products" }));

    expect(
      await screen.findByText("Nothing on the list is cheaper in another brand or size."),
    ).toBeInTheDocument();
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

    const { user } = renderApp(WEEK);
    await user.click(await screen.findByRole("button", { name: "Have it (1)" }));
    await findLine("flour");

    expect(screen.queryByRole("button", { name: /flour: .* cheaper/ })).not.toBeInTheDocument();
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
    await findLine("flour");

    const flourRow = line("flour");
    expect(flourRow.querySelector("img")).toHaveAttribute(
      "src",
      "https://img.test/0001",
    );
    // No picture is no frame at all, not a broken one.
    const sugarRow = line("sugar");
    expect(sugarRow.querySelector("img")).toBeNull();
  });
});
