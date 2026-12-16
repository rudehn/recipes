import { screen } from "@testing-library/react";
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
});
