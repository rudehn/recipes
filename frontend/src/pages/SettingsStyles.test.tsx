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

import type { CartStatus, Store } from "../api";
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

  it("reports a failed load at the card's size, under the card's own title", async () => {
    mockBackend({ ...pricingOff, "GET /api/labels": new HttpError(502, "The server is having a moment.") });
    renderApp("/settings");

    // A level below the card's h2, and the EmptyState size="sm" classes, as
    // the pricing card's empty state: a page-sized one outshouts "Labels".
    const title = await screen.findByRole("heading", { level: 3, name: "Couldn't load your labels" });
    expect(title.parentElement?.parentElement).toHaveClass("gap-2", "px-4", "py-6");
    expect(title).toHaveClass("text-sm");
  });
});

/** The Kroger cart card, once its heading is on screen. */
async function cartCard() {
  return (await screen.findByRole("heading", { name: "Kroger cart" })).closest("section")!;
}

describe("the Kroger cart card", () => {
  const pricingOn = { "GET /api/pricing/status": { enabled: true, store: null }, "GET /api/labels": labels };

  it.each<[string, string, CartStatus, string | RegExp]>([
    ["not configured", "/settings", cartStatus({ configured: false }), "Sending to a cart is switched off"],
    ["configured and not connected", "/settings", cartStatus(), "Connect Kroger account"],
    [
      "connected with a last send",
      "/settings",
      cartStatus({
        connected: true,
        connected_at: "2026-07-01T15:00:00Z",
        last_sent_at: "2026-07-28T17:30:00Z",
      }),
      /A list was last sent/,
    ],
    [
      "the sign-in just connected",
      "/settings?kroger=connected",
      cartStatus({ connected: true, connected_at: "2026-07-29T15:42:00Z" }),
      /your kroger account is connected/i,
    ],
    ["a stale sign-in", "/settings?kroger=stale", cartStatus(), /took too long/i],
  ])("draws with no old class, and no browser margins, %s", async (_, path, cart, shown) => {
    mockBackend({ ...pricingOn, "GET /api/cart/status": cart });
    renderApp(path);
    await screen.findByText(shown);

    const card = await cartCard();
    expect(oldClassesIn(card)).toEqual([]);
    expectNoBrowserMargins(card);
  });
});

describe("the Settings page", () => {
  /** Settings with every card it can show: pricing on, a cart to connect, labels. */
  async function wholePage() {
    mockBackend({
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/cart/status": cartStatus(),
      "GET /api/labels": labels,
    });
    renderApp("/settings");

    await screen.findByRole("heading", { name: "Kroger cart" });
    await screen.findByText("Dad");
    return screen.getByRole("main");
  }

  // The allow-list is what the page frame still owns (Phase 9), now that
  // every card has moved.
  it("renders no old class but the ones its unmoved frame still owns", async () => {
    expect(oldClassesIn(await wholePage())).toEqual(["page-header"]);
  });

  it("leaves no paragraph or list with the browser's margins", async () => {
    expectNoBrowserMargins(await wholePage());
  });
});
