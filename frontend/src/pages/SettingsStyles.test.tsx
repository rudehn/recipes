/**
 * The Settings page drawn in Tailwind and the design system, card by card.
 *
 * Each card that moves off the old stylesheet renders no class it still
 * draws, and sets its own box on every paragraph and list, since preflight
 * is off. The page-wide test's allow-list is what the unmoved cards still
 * own, and shrinks as each one moves.
 */

import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Store } from "../api";
import { HttpError, mockBackend, type Routes } from "../test/backend";
import { cartStatus } from "../test/fixtures";
import { renderApp } from "../test/render";
import { expectNoBrowserMargins, oldClassesIn } from "../test/screenStyles";

const riverside: Store = {
  location_id: "01400765",
  name: "Kroger - Kroger Riverside",
  address: "601 Woodman Dr, Dayton, OH 45431",
  chain: "KROGER",
};

const beavercreek: Store = {
  location_id: "01400811",
  name: "Kroger Marketplace - Beavercreek",
  address: "3165 Dayton Xenia Rd, Beavercreek, OH 45434",
  chain: "KROGER",
};

const labels = [
  { id: 1, name: "Dad", meals: 12 },
  { id: 2, name: "Kids", meals: 1 },
];

/** The Grocery pricing card, once its heading is on screen. */
async function pricingCard() {
  return (await screen.findByRole("heading", { name: "Grocery pricing" })).closest("section")!;
}

/** Settings with pricing on and no store, after a search for 45431. */
async function searched(stores: Store[]) {
  mockBackend({
    "GET /api/cart/status": cartStatus({ configured: false }),
    "GET /api/pricing/status": { enabled: true, store: null },
    "GET /api/pricing/stores": stores,
    "GET /api/labels": labels,
  });
  const { user } = renderApp("/settings");
  await user.type(await screen.findByLabelText("ZIP code"), "45431");
  await user.click(screen.getByRole("button", { name: "Find stores" }));
}

describe("the Grocery pricing card", () => {
  it.each<[string, Routes]>([
    ["pricing off", { "GET /api/pricing/status": { enabled: false, store: null } }],
    [
      "a store chosen",
      {
        "GET /api/pricing/status": { enabled: true, store: riverside },
        "GET /api/cart/status": cartStatus({ configured: false }),
      },
    ],
  ])("draws with no old class, and no browser margins, with %s", async (_, routes) => {
    mockBackend({ "GET /api/labels": labels, ...routes });
    renderApp("/settings");

    const card = await pricingCard();
    expect(oldClassesIn(card)).toEqual([]);
    expectNoBrowserMargins(card);
  });

  it("draws with no old class, and no browser margins, with two stores found", async () => {
    await searched([riverside, beavercreek]);
    await screen.findByText(beavercreek.name);

    const card = await pricingCard();
    expect(oldClassesIn(card)).toEqual([]);
    expectNoBrowserMargins(card);
  });

  it("draws with no old class, and no browser margins, with no store found", async () => {
    await searched([]);
    await screen.findByText("No stores found near that ZIP code.");

    const card = await pricingCard();
    expect(oldClassesIn(card)).toEqual([]);
    expectNoBrowserMargins(card);
  });

  it("halves an empty state's block padding inside the card", async () => {
    mockBackend({ "GET /api/pricing/status": { enabled: false, store: null }, "GET /api/labels": labels });
    renderApp("/settings");

    // The EmptyState's root holds the column its heading sits in. These are
    // the classes the design system's EmptyState size="sm" renders there.
    const title = await screen.findByRole("heading", { name: "Pricing is switched off" });
    expect(title.parentElement?.parentElement).toHaveClass("gap-2", "px-4", "py-6");
    expect(title).toHaveClass("text-sm");
  });
});

/** The Labels card, once its heading is on screen. */
async function labelsCard() {
  return (await screen.findByRole("heading", { name: "Labels" })).closest("section")!;
}

describe("the Labels card", () => {
  const pricingOff = { "GET /api/pricing/status": { enabled: false, store: null } };

  it.each<[string, unknown[], string]>([
    ["two labels", labels, "Kids"],
    ["no labels", [], "No labels yet."],
  ])("draws with no old class, and no browser margins, with %s", async (_, list, shown) => {
    mockBackend({ ...pricingOff, "GET /api/labels": list });
    renderApp("/settings");
    await screen.findByText(shown);

    const card = await labelsCard();
    expect(oldClassesIn(card)).toEqual([]);
    expectNoBrowserMargins(card);
  });

  it("draws with no old class, and no browser margins, with a rename open", async () => {
    mockBackend({ ...pricingOff, "GET /api/labels": labels });
    const { user } = renderApp("/settings");
    await user.click(await screen.findByRole("button", { name: "Rename Dad" }));

    const card = await labelsCard();
    expect(oldClassesIn(card)).toEqual([]);
    expectNoBrowserMargins(card);
  });

  it("draws with no old class, and no browser margins, with a rename refused", async () => {
    mockBackend({
      ...pricingOff,
      "GET /api/labels": labels,
      "PATCH /api/labels/:id": new HttpError(409, 'There is already a label called "Kids".'),
    });
    const { user } = renderApp("/settings");
    await user.click(await screen.findByRole("button", { name: "Rename Dad" }));
    const field = screen.getByRole("textbox", { name: "New name for Dad" });
    await user.clear(field);
    await user.type(field, "Kids{Enter}");
    await screen.findByText(/There is already a label/);

    const card = await labelsCard();
    expect(oldClassesIn(card)).toEqual([]);
    expectNoBrowserMargins(card);
  });
});

describe("the Settings page", () => {
  // The allow-list shrinks as each card moves: to these after Task 4, and to
  // ["page-header"] (the page frame's, Phase 9) after Task 5.
  it("renders no old class but the ones its unmoved cards still own", async () => {
    mockBackend({
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/cart/status": cartStatus(),
      "GET /api/labels": labels,
    });
    renderApp("/settings");

    await screen.findByRole("heading", { name: "Kroger cart" });
    await screen.findByText("Dad");
    expect(oldClassesIn(screen.getByRole("main"))).toEqual(
      ["callback-address", "page-header", "page-note", "section-note"],
    );
  });
});
