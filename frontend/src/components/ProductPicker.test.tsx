import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { mockBackend } from "../test/backend";
import { itemPrice } from "../test/fixtures";
import { renderInRouter } from "../test/render";
import { ProductSearch } from "./ProductPicker";

describe("ProductSearch inline", () => {
  it("opens searched for the ingredient and picks a product", async () => {
    mockBackend({
      "GET /api/pricing/alternatives": [
        itemPrice({
          product_id: "0004",
          description: "Kikkoman Soy Sauce",
          size: "10 fl oz",
          regular: 2.99,
          aisle: "Aisle 16",
        }),
      ],
    });
    const onPick = vi.fn();
    const { user } = renderInRouter(
      <ProductSearch line={{ key: "dark-soy-sauce", product: null }} onPick={onPick} layout="inline" />,
    );

    expect(screen.getByRole("textbox", { name: "Search products" })).toHaveValue("dark soy sauce");
    expect(await screen.findByText("10 fl oz · $2.99 · Aisle 16")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Use Kikkoman Soy Sauce" }));
    expect(onPick).toHaveBeenCalledWith("0004");
  });

  it("leaves the aisle out when the product has none", async () => {
    mockBackend({
      "GET /api/pricing/alternatives": [itemPrice({ size: "5 lb", regular: 2.59, aisle: "" })],
    });
    renderInRouter(
      <ProductSearch line={{ key: "flour", product: null }} onPick={vi.fn()} layout="inline" />,
    );
    expect(await screen.findByText("5 lb · $2.59")).toBeInTheDocument();
  });

  it("reads an offer as Priced as does: the shelf price struck beside it", async () => {
    mockBackend({
      "GET /api/pricing/alternatives": [
        itemPrice({ product_id: "1", description: "Kroger 2% Milk", size: "1 gal", regular: 3.09, promo: 1.49, aisle: "" }),
        itemPrice({ product_id: "2", description: "Other Milk", size: "1 gal", regular: 3.29, promo: 0, aisle: "" }),
      ],
    });
    renderInRouter(<ProductSearch line={{ key: "milk", product: null }} onPick={vi.fn()} layout="inline" />);

    expect(await screen.findByText("$1.49 with offer")).toBeInTheDocument();
    expect(screen.getByText("$3.09").closest("s")).not.toBeNull();
    // A promo of nothing is no offer.
    expect(screen.getByText("1 gal · $3.29")).toBeInTheDocument();
    expect(screen.getAllByText(/with offer/)).toHaveLength(1);
  });

  it("shows the product in force as in use rather than offering it again", async () => {
    const current = itemPrice({ product_id: "0004", description: "Kikkoman Soy Sauce" });
    mockBackend({
      "GET /api/pricing/alternatives": [
        current,
        itemPrice({ product_id: "0005", description: "Other Soy Sauce" }),
      ],
    });
    renderInRouter(
      <ProductSearch line={{ key: "soy-sauce", product: current }} onPick={vi.fn()} layout="inline" />,
    );
    expect(await screen.findByText("In use")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Use Kikkoman Soy Sauce" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use Other Soy Sauce" })).toBeInTheDocument();
  });

  it("shows the first five, the product in force among them, and the rest behind Show N more", async () => {
    const eight = Array.from({ length: 8 }, (_, n) =>
      itemPrice({ product_id: String(n + 1), description: `Soy sauce ${n + 1}` }),
    );
    // The product in force, found seventh by this search.
    const current = eight[6];
    const backend = mockBackend({
      "GET /api/pricing/alternatives": (req: { searchParams: URLSearchParams }) =>
        req.searchParams.get("q") === "tamari" ? [...eight].reverse() : eight,
    });
    const { user } = renderInRouter(
      <ProductSearch line={{ key: "soy-sauce", product: current }} onPick={vi.fn()} layout="inline" />,
    );
    const rows = () => screen.getAllByRole("listitem");

    const more = await screen.findByRole("button", { name: "Show 3 more" });
    expect(rows()).toHaveLength(5);
    expect(rows()[0]).toHaveTextContent("Soy sauce 7");
    expect(rows()[0]).toHaveTextContent("In use");

    await user.click(more);
    expect(rows()).toHaveLength(8);
    expect(screen.queryByRole("button", { name: /^Show \d+ more$/ })).not.toBeInTheDocument();
    // Focus goes on to the first row the press brought in.
    expect(within(rows()[5]).getByRole("button")).toHaveFocus();

    // Another search starts at its first five again.
    const box = screen.getByRole("textbox", { name: "Search products" });
    await user.clear(box);
    await user.type(box, "tamari");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(backend.requests.some((r) => r.searchParams.get("q") === "tamari")).toBe(true));
    await screen.findByRole("button", { name: "Show 3 more" });
    expect(rows()).toHaveLength(5);
  });

  it("searches the typed words at once when Search is pressed", async () => {
    const backend = mockBackend({ "GET /api/pricing/alternatives": [itemPrice()] });
    const { user } = renderInRouter(
      <ProductSearch line={{ key: "soy-sauce", product: null }} onPick={vi.fn()} layout="inline" />,
    );
    await screen.findByText(/Kroger/);
    const box = screen.getByRole("textbox", { name: "Search products" });
    await user.clear(box);
    await user.type(box, "tamari");
    await user.click(screen.getByRole("button", { name: "Search" }));
    // Well inside the 250ms debounce, which a plain typed search would still be waiting out.
    await waitFor(
      () => expect(backend.requests.some((r) => r.searchParams.get("q") === "tamari")).toBe(true),
      { timeout: 150 },
    );
  });
});

describe("ProductSearch in the dialog", () => {
  it("prices a promo of nothing at the shelf price, and an offer at the offer", async () => {
    mockBackend({
      "GET /api/pricing/alternatives": [
        itemPrice({ product_id: "1", description: "Kroger 2% Milk", regular: 3.09, promo: 1.49 }),
        itemPrice({ product_id: "2", description: "Other Milk", regular: 3.29, promo: 0 }),
      ],
    });
    renderInRouter(<ProductSearch line={{ key: "milk", product: null }} onPick={vi.fn()} layout="dialog" />);

    expect(await screen.findByRole("button", { name: /Other Milk/ })).toHaveTextContent("$3.29");
    expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Kroger 2% Milk/ })).toHaveTextContent("$1.49");
  });
});
