/**
 * Sending the grocery list to a Kroger cart.
 *
 * What is worth proving here follows from the one thing this page cannot do:
 * read the cart back. Nothing can be checked afterwards and nothing can be
 * removed, so every test is about what reaches Kroger and whether the shopper
 * saw it first. Nothing may be sent without the review on screen, the review
 * may never describe a trip other than the one about to go, and the app must
 * not claim to know what ended up in a cart it cannot see.
 */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../App";
import { HttpError, type MockRequest, type Routes } from "../test/backend";
import {
  cartLine,
  cartPlan,
  cartResult,
  cartStatus,
  groceryItem,
  groceryList,
  leftOut,
  pricedBackend,
  sentItem,
} from "../test/fixtures";
import { findLine, haveIt } from "../test/groceries";
import { renderApp } from "../test/render";
import { setViewportWidth } from "../test/viewport";

const NOW = new Date(2026, 6, 29, 12, 0);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const WEEK = "/groceries?start=2026-07-29&end=2026-08-02";

const STORE = {
  location_id: "01400765",
  name: "Kroger - Kroger Riverside",
  address: "601 Woodman Dr, Dayton, OH 45431",
  chain: "KROGER",
};

const flour = groceryItem({ key: "all-purpose-flour", name: "flour" });
const sugar = groceryItem({ key: "granulated-sugar", name: "sugar" });

const CONNECTED = cartStatus({ connected: true, connected_at: "2026-07-01T15:00:00Z" });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

function withCart(routes: Routes = {}) {
  return pricedBackend({
    "GET /api/pricing/status": { enabled: true, store: STORE },
    "GET /api/grocery-list": groceryList({ items: [flour, sugar] }),
    "GET /api/cart/status": CONNECTED,
    ...routes,
  });
}

/** Open the review, which is the only way to reach the send button. */
async function openReview(user: ReturnType<typeof renderApp>["user"]) {
  await user.click(await screen.findByRole("button", { name: "Review and send to cart" }));
  return screen.findByRole("dialog", { name: "Review and send to cart" });
}

describe("sending the grocery list to a Kroger cart", () => {
  it("says nothing at all when the server is not set up for it", async () => {
    withCart({ "GET /api/cart/status": cartStatus({ configured: false }) });

    renderApp(WEEK);

    expect(await findLine("flour")).toBeInTheDocument();
    // A control that can never work is not information. The settings page is
    // where the setup is explained.
    expect(screen.queryByRole("button", { name: "Review and send to cart" })).not.toBeInTheDocument();
    expect(screen.queryByText(/order this list from kroger/i)).not.toBeInTheDocument();
  });

  it("offers to connect an account when nobody has signed in", async () => {
    withCart({ "GET /api/cart/status": cartStatus() });

    renderApp(WEEK);

    expect(await screen.findByText(/order this list from kroger/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /connect your account/i })).toHaveAttribute(
      "href",
      "/settings",
    );
    expect(screen.queryByRole("button", { name: "Review and send to cart" })).not.toBeInTheDocument();
  });

  it("sends nothing until the review has been seen", async () => {
    const backend = withCart({ "GET /api/cart/preview": cartPlan({ lines: [cartLine()] }) });

    const { user } = renderApp(WEEK);
    await openReview(user);

    expect(await screen.findByText(/Kroger® All Purpose Flour/)).toBeInTheDocument();
    // Opening it costs a look and nothing more.
    expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(0);
  });

  it("shows the quantity beside each product, since it is not always one", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({
        lines: [
          cartLine({ name: "flour", quantity: 3, amounts: ["12 lb"] }),
          cartLine({
            name: "sugar",
            description: "Kroger® Granulated Sugar",
            size: "4 lb",
            quantity: 1,
          }),
        ],
      }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);

    const lines = await screen.findAllByRole("listitem");
    const flourLine = lines.find((li) => within(li).queryByText("flour"))!;
    expect(within(flourLine).getByRole("textbox", { name: "How many flour" })).toHaveValue("3");
    expect(within(flourLine).getByText(/5 lb/)).toBeInTheDocument();
    // And the amount the three are meant to cover, so the number can be
    // checked rather than trusted.
    expect(within(flourLine).getByText("for 12 lb")).toBeInTheDocument();
  });

  it("lets the shopper change a quantity, and sends only the ones changed", async () => {
    // The arithmetic behind the count is bounded by what the app knows about
    // an ingredient. A person reading "1 × 12 ct, for 24 eggs" can do the
    // sum it could not.
    const backend = withCart({
      "GET /api/cart/preview": cartPlan({
        lines: [
          cartLine({ key: "egg", name: "eggs", quantity: 1, amounts: ["24"] }),
          cartLine({ key: "flour", name: "flour", quantity: 1 }),
        ],
      }),
      "POST /api/cart/add": cartResult({ added: 2, left_out: [], sent_at: "2026-07-29T16:05:00Z" }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);
    await screen.findByText("eggs");
    await user.click(screen.getByRole("button", { name: "More eggs" }));
    await user.click(screen.getByRole("button", { name: "More eggs" }));
    await user.click(screen.getByRole("button", { name: "Fewer eggs" }));

    const eggLine = screen.getAllByRole("listitem").find((li) => within(li).queryByText("eggs"))!;
    expect(within(eggLine).getByRole("textbox", { name: "How many eggs" })).toHaveValue("2");

    await user.click(screen.getByRole("button", { name: /send 2 items to kroger/i }));

    await waitFor(() => expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(1));
    expect(backend.requestsTo("POST /api/cart/add")[0].body).toEqual({
      start: "2026-07-29",
      end: "2026-08-02",
      modality: "DELIVERY",
      send_id: expect.stringMatching(UUID),
      quantities: { egg: 2 },
    });
  });

  it("shows each product's picture, so the review can be checked at a glance", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({
        lines: [cartLine({ name: "flour", image: "https://img.test/flour" })],
      }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);

    const line = (await screen.findByText("for 2 cups")).closest("li")!;
    expect(line.querySelector("img")).toHaveAttribute(
      "src",
      "https://img.test/flour",
    );
  });

  it("does not let a quantity drop below one", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine({ name: "flour", quantity: 1 })] }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);

    // Zero of something is what unticking the line is for.
    expect(await screen.findByRole("button", { name: "Fewer flour" })).toBeDisabled();
  });

  it("names the lines it cannot order rather than counting them", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({
        lines: [cartLine()],
        left_out: [leftOut({ name: "saffron" }), leftOut({ key: "bay-leaf", name: "bay leaf" })],
      }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);

    // A count is not something a shopper can shop from.
    expect(await screen.findByText(/saffron, bay leaf/)).toBeInTheDocument();
  });

  it("sends the range and how it is to be collected", async () => {
    const backend = withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine(), cartLine({ name: "sugar" })] }),
      "POST /api/cart/add": cartResult({ added: 2, left_out: [], sent_at: "2026-07-29T16:05:00Z" }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);
    await user.click(await screen.findByRole("button", { name: /send 2 items to kroger/i }));

    await waitFor(() => expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(1));
    expect(backend.requestsTo("POST /api/cart/add")[0].body).toEqual({
      start: "2026-07-29",
      end: "2026-08-02",
      modality: "DELIVERY",
      send_id: expect.stringMatching(UUID),
    });
  });

  it("can ask for pickup instead", async () => {
    const backend = withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine()] }),
      "POST /api/cart/add": cartResult({ added: 1, left_out: [], sent_at: "2026-07-29T16:05:00Z" }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);
    // Delivery is the default; pickup is the one asked for.
    const collect = await screen.findByRole("group", { name: "Collect by" });
    expect(within(collect).getByRole("button", { name: "Delivery" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(within(collect).getByRole("button", { name: "Pickup" }));
    await user.click(screen.getByRole("button", { name: /send 1 item to kroger/i }));

    await waitFor(() => expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(1));
    expect(backend.requestsTo("POST /api/cart/add")[0].body).toMatchObject({
      modality: "PICKUP",
    });
  });

  it("reports what the server says went, not what was on screen", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine(), cartLine({ name: "sugar" })] }),
      // The server re-plans as it sends, and one line no longer resolved.
      "POST /api/cart/add": cartResult({
        added: 1,
        left_out: [leftOut({ key: "sugar", name: "sugar" })],
        sent_at: "2026-07-29T16:05:00Z",
      }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);
    await user.click(await screen.findByRole("button", { name: /send 2 items to kroger/i }));

    expect(await screen.findByText(/1 item added to your kroger cart/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "1 still to add yourself" })).toBeInTheDocument();
  });

  it("lists what did not go, with the amount and why, to add on kroger.com", async () => {
    // The shopper finishes the order on kroger.com by hand, so this is their
    // shopping list for it: each thing, how much of it, and a way to find it.
    withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine()] }),
      "POST /api/cart/add": cartResult({
        added: 1,
        left_out: [
          leftOut({ key: "fish-sauce", name: "fish sauce", amounts: ["2 tbsp"] }),
          leftOut({
            key: "butter",
            name: "butter",
            amounts: ["1 cup", "2"],
            problem: "out_of_stock",
          }),
        ],
        sent_at: "2026-07-29T16:05:00Z",
      }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);
    await user.click(await screen.findByRole("button", { name: /send 1 item to kroger/i }));

    const card = (await screen.findByRole("heading", { name: "2 still to add yourself" }))
      .closest("section")!;
    const [fishSauce, butter] = within(card).getAllByRole("listitem");

    expect(within(fishSauce).getByText("fish sauce")).toBeInTheDocument();
    expect(within(fishSauce).getByText("2 tbsp")).toBeInTheDocument();
    expect(within(fishSauce).getByText("no match")).toBeInTheDocument();
    expect(within(fishSauce).getByRole("link", { name: /search kroger for fish sauce/i }))
      .toHaveAttribute("href", "https://www.kroger.com/search?query=fish%20sauce");

    expect(within(butter).getByText("1 cup + 2")).toBeInTheDocument();
    expect(within(butter).getByText("out of stock today")).toBeInTheDocument();
    expect(within(butter).getByRole("link", { name: /search kroger for butter/i }))
      .toHaveAttribute("href", "https://www.kroger.com/search?query=butter");
  });

  it("has nothing to add by hand when everything went", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine()] }),
      "POST /api/cart/add": cartResult({ added: 1, left_out: [], sent_at: "2026-07-29T16:05:00Z" }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);
    await user.click(await screen.findByRole("button", { name: /send 1 item to kroger/i }));

    expect(await screen.findByText(/1 item added to your kroger cart/i)).toBeInTheDocument();
    expect(screen.queryByText(/still to add yourself/i)).not.toBeInTheDocument();
  });

  it("keeps the list to add by hand until the shopper is done with it", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine()] }),
      "POST /api/cart/add": cartResult({
        added: 1,
        left_out: [leftOut({ name: "saffron" })],
        sent_at: "2026-07-29T16:05:00Z",
      }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);
    await user.click(await screen.findByRole("button", { name: /send 1 item to kroger/i }));
    await screen.findByRole("heading", { name: "1 still to add yourself" });

    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(screen.queryByText(/still to add yourself/i)).not.toBeInTheDocument();
  });

  it("points at Kroger rather than claiming to know what is in the cart", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine()] }),
      "POST /api/cart/add": cartResult({ added: 1, left_out: [], sent_at: "2026-07-29T16:05:00Z" }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);
    await user.click(await screen.findByRole("button", { name: /send 1 item to kroger/i }));

    const link = await screen.findByRole("link", { name: /open your cart/i });
    expect(link).toHaveAttribute("href", "https://www.kroger.com/cart");
  });

  it("warns that a second send adds to the first", async () => {
    withCart({
      "GET /api/cart/status": cartStatus({
        connected: true,
        last_sent_at: "2026-07-29T15:42:00Z",
      }),
      "GET /api/cart/preview": cartPlan({ lines: [cartLine()] }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);

    // Nothing can be removed from a Kroger cart, so this is the only warning
    // there can be, and it is beside the button that does it.
    expect(await screen.findByText(/adds to that cart rather than replacing it/i))
      .toBeInTheDocument();
  });

  it("says beside the list when it was last sent", async () => {
    withCart({
      "GET /api/grocery-list": groceryList({
        items: [sentItem({ name: "flour", key: "flour" })],
        sent_at: "2026-07-28T12:00:00",
      }),
      "GET /api/cart/status": cartStatus({
        connected: true,
        last_sent_at: "2026-07-28T12:00:00",
      }),
    });

    renderApp(WEEK);

    expect(await screen.findByText(/^Last sent Tue Jul 28\. Kroger’s cart can’t be read back/))
      .toBeInTheDocument();
  });

  it("keeps how it is collected from the page to the review", async () => {
    const backend = withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine()] }),
      "POST /api/cart/add": cartResult({ added: 1, left_out: [], sent_at: "2026-07-29T16:05:00Z" }),
    });

    const { user } = renderApp(WEEK);
    await user.click(await screen.findByRole("button", { name: "Pickup" }));
    await openReview(user);
    await user.click(await screen.findByRole("button", { name: /send 1 item to kroger/i }));

    await waitFor(() => expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(1));
    expect(backend.requestsTo("POST /api/cart/add")[0].body).toMatchObject({ modality: "PICKUP" });
  });

  it("is reached from the list's tools too where the card is below the list", async () => {
    setViewportWidth(1140);
    withCart({ "GET /api/cart/preview": cartPlan({ lines: [cartLine()] }) });

    const { user } = renderApp(WEEK);
    await findLine("flour");
    await screen.findByRole("button", { name: "Review and send to cart" });
    await user.click(screen.getByRole("button", { name: "List tools" }));
    await user.click(await screen.findByRole("menuitem", { name: "Review and send to cart" }));

    expect(await screen.findByRole("dialog", { name: "Review and send to cart" }))
      .toBeInTheDocument();
  });

  it("keeps the list when a send fails, and says so", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine()] }),
      "POST /api/cart/add": new HttpError(502, "Could not reach Kroger"),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);
    await user.click(await screen.findByRole("button", { name: /send 1 item to kroger/i }));

    // The server said no, so nothing went and the page may say so.
    expect(
      await screen.findByText("Could not reach Kroger. Nothing was sent to your Kroger cart."),
    ).toBeInTheDocument();
    // The review is still on screen with the line in it, rather than having
    // been cleared by a send that did not happen.
    expect(within(screen.getByRole("list", { name: "To send" })).getByText("flour")).toBeInTheDocument();
    // Still offered, since nothing went.
    expect(screen.getByRole("button", { name: /send 1 item to kroger/i })).toBeEnabled();
  });

  it("waits for a mark just made before working out what to order", async () => {
    // The server plans from the marks it has. A review asked for while one is
    // still on its way would offer to order what the shopper just said they have.
    let land: () => void = () => {};
    const backend = withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine({ key: "sugar", name: "sugar" })] }),
      "POST /api/grocery-list/mark": () =>
        new Promise<undefined>((r) => (land = () => r(undefined))),
    });

    const { user } = renderApp(WEEK);
    await findLine("flour");
    await user.click(haveIt("flour"));
    await openReview(user);
    expect(screen.getByText("Working out what to order…")).toBeInTheDocument();
    expect(backend.requestsTo("GET /api/cart/preview")).toHaveLength(0);

    land();

    expect(await screen.findByRole("button", { name: /send 1 item to kroger/i })).toBeEnabled();
    expect(backend.requestsTo("GET /api/cart/preview")).toHaveLength(1);
  });

  it("works the order out afresh each time it is opened", async () => {
    const backend = withCart({ "GET /api/cart/preview": cartPlan({ lines: [cartLine()] }) });

    const { user } = renderApp(WEEK);
    const dialog = await openReview(user);
    await within(dialog).findByText(/Kroger® All Purpose Flour/);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await openReview(user);

    // A review built from the old marks describes a trip that is no
    // longer the one about to be ordered.
    await waitFor(() => expect(backend.requestsTo("GET /api/cart/preview")).toHaveLength(2));
  });

  it("puts the focus on what the send did, since its button has gone", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine()] }),
      "POST /api/cart/add": cartResult({ added: 1, left_out: [], sent_at: "2026-07-29T16:05:00Z" }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);
    await user.click(await screen.findByRole("button", { name: /send 1 item to kroger/i }));

    const outcome = (await screen.findByText(/1 item added to your kroger cart/i)).closest(
      '[role="status"]',
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(outcome).toHaveFocus();
  });

  it("does not read as a success when the send added nothing", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine()] }),
      // The line went out of stock between the review and the send.
      "POST /api/cart/add": cartResult({
        outcome: "nothing",
        added: 0,
        left_out: [leftOut({ key: "flour", name: "flour", problem: "out_of_stock" })],
        sent_at: null,
      }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);
    await user.click(await screen.findByRole("button", { name: /send 1 item to kroger/i }));

    // "0 items added" would leave a shopper waiting at a collection point for
    // an empty order.
    const banner = await screen.findByText(/nothing was added to your kroger cart/i);
    expect(banner.closest('[role="alert"]')).not.toBeNull();
    expect(screen.queryByRole("link", { name: /open your cart/i })).not.toBeInTheDocument();
    // And what to buy instead is still spelled out.
    const card = screen.getByRole("heading", { name: "1 still to add yourself" }).closest("section")!;
    expect(within(card).getByText("out of stock today")).toBeInTheDocument();
    // One live region, said at once, holding both.
    const live = '[role="status"], [role="alert"]';
    const region = banner.closest(live)!;
    expect(region).toHaveAttribute("role", "alert");
    expect(region.parentElement!.closest(live)).toBeNull();
    expect(region.querySelector(live)).toBeNull();
    expect(region).toContainElement(card);
  });

  it("announces what a send did in one live region, with what was left out", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine(), cartLine({ key: "sugar", name: "sugar" })] }),
      "POST /api/cart/add": cartResult({
        added: 1,
        left_out: [leftOut({ key: "sugar", name: "sugar", problem: "out_of_stock" })],
        sent_at: "2026-07-29T16:05:00Z",
      }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);
    await user.click(await screen.findByRole("button", { name: /send 2 items to kroger/i }));

    // A live region inside another is announced twice by some screen readers,
    // or not at all; the outcome and what is left to buy are one message.
    const live = '[role="status"], [role="alert"]';
    const region = (await screen.findByText(/added to your kroger cart/i)).closest(live)!;
    expect(region).toHaveAttribute("role", "status");
    expect(region.parentElement!.closest(live)).toBeNull();
    expect(region.querySelector(live)).toBeNull();
    expect(region).toContainElement(screen.getByRole("heading", { name: "1 still to add yourself" }));
  });

  it("says so plainly when nothing on the list can be ordered", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({
        lines: [],
        left_out: [leftOut({ key: "flour", name: "flour" }), leftOut({ key: "sugar", name: "sugar" })],
      }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);

    expect(await screen.findByText(/nothing here can be ordered from kroger yet/i))
      .toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /send .* to kroger/i })).not.toBeInTheDocument();
  });

  it("holds back what an earlier send put in the cart, unless asked", async () => {
    // "Sent", never "in your cart": the cart cannot be read. Leaving these
    // out is the only guard against ordering the first send twice, so a
    // second bag is asked for by name.
    const backend = withCart({
      "GET /api/cart/preview": cartPlan({
        lines: [cartLine({ key: "sugar", name: "sugar" })],
        sent: [
          {
            key: "flour",
            name: "flour",
            description: "Kroger® All Purpose Flour",
            quantity: 2,
            sent_at: "2026-07-28T15:42:00Z",
          },
        ],
      }),
      "POST /api/cart/add": cartResult({ added: 2, left_out: [], sent_at: "2026-07-29T16:05:00Z" }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);

    // Folded away: the lines it left out are named, not in the way.
    const fold = await screen.findByRole("button", { name: "Already sent for these meals (1)" });
    expect(fold).toHaveAttribute("aria-expanded", "false");
    await user.click(fold);
    expect(fold).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/2× Kroger® All Purpose Flour · sent/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send 1 item to kroger/i })).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "flour" }));
    await user.click(screen.getByRole("button", { name: /send 2 items to kroger/i }));

    await waitFor(() => expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(1));
    expect(backend.requestsTo("POST /api/cart/add")[0].body).toEqual({
      start: "2026-07-29",
      end: "2026-08-02",
      modality: "DELIVERY",
      send_id: expect.stringMatching(UUID),
      resend: ["flour"],
    });
  });

  it("names what the store is out of, apart from what nothing matched", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({
        lines: [cartLine()],
        left_out: [
          leftOut({ name: "saffron" }),
          leftOut({ key: "butter", name: "butter", problem: "out_of_stock" }),
        ],
      }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);

    expect(await screen.findByText(/out of stock at your store today: butter/i)).toBeInTheDocument();
    expect(screen.getByText(/nothing at your store is matched to them: saffron/i)).toBeInTheDocument();
  });

  it("says when a count is one by default rather than worked out", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({
        lines: [
          cartLine({
            name: "corn",
            description: "Whole Kernel Corn",
            size: "10 oz",
            quantity: 1,
            amounts: ["9 cups"],
            issue: "unsized",
          }),
        ],
      }),
    });

    const { user } = renderApp(WEEK);
    await openReview(user);

    expect(await screen.findByText(/can't size 9 cups against 10 oz/)).toBeInTheDocument();
  });

  it("stays with the dates it was opened for, and one send, when Back is pressed under it", async () => {
    let answer: () => void = () => {};
    const backend = withCart({
      "GET /api/cart/preview": (req: MockRequest) =>
        cartPlan({ lines: [cartLine({ name: req.searchParams.get("start")! })] }),
      "POST /api/cart/add": () =>
        new Promise((go) => (answer = () => go(new HttpError(502, "Could not reach Kroger")))),
    });
    let goBack = () => {};
    function Back() {
      const navigate = useNavigate();
      goBack = () => navigate(-1);
      return null;
    }
    const user = userEvent.setup({ delay: null });
    render(
      <MemoryRouter initialEntries={[WEEK]}>
        <Back />
        <App />
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole("button", { name: "Change dates" }));
    const dates = await screen.findByRole("dialog", { name: "Change dates" });
    fireEvent.change(within(dates).getByLabelText("From"), { target: { value: "2026-07-30" } });
    await user.click(within(dates).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const dialog = await openReview(user);
    await within(dialog).findByText("2026-07-30");

    expect(dialog).toHaveTextContent("For meals Jul 30 - Aug 2.");
    const lists = () => backend.requestsTo("GET /api/grocery-list");
    const asked = lists().length;

    await user.click(within(dialog).getByRole("button", { name: "Send 1 item to Kroger" }));
    act(() => goBack());
    await waitFor(() => expect(lists().length).toBeGreaterThan(asked));

    // The same review, still sending: no second order, and nothing of another week.
    expect(within(dialog).getByRole("button", { name: "Sending…" })).toBeDisabled();
    expect(within(dialog).getByText("2026-07-30")).toBeInTheDocument();
    expect(backend.requestsTo("GET /api/cart/preview")).toHaveLength(1);
    expect(backend.requestsTo("POST /api/cart/add")[0].body).toMatchObject({ start: "2026-07-30" });

    // And a failure is said where it was asked for.
    answer();
    expect(await within(dialog).findByText(/^Could not reach Kroger\./)).toBeInTheDocument();
    expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(1);
  });

  it("orders nothing while a mark the server refused is still not saved", async () => {
    let up = false;
    const backend = withCart({
      "GET /api/cart/preview": cartPlan({ lines: [cartLine({ key: "sugar", name: "sugar" })] }),
      "POST /api/grocery-list/mark": () => (up ? undefined : new HttpError(503, "Down")),
    });
    const { user } = renderApp(WEEK);
    await findLine("flour");
    await user.click(haveIt("flour"));
    await screen.findByText(/1 mark not saved yet/);

    const dialog = await openReview(user);
    expect(await within(dialog).findByText(/A Have it mark has not been saved/)).toBeInTheDocument();
    expect(backend.requestsTo("GET /api/cart/preview")).toHaveLength(0);
    expect(within(dialog).queryByRole("button", { name: /^Send/ })).not.toBeInTheDocument();

    up = true;
    await user.click(within(dialog).getByRole("button", { name: /try again/i }));
    expect(await within(dialog).findByRole("button", { name: "Send 1 item to Kroger" })).toBeEnabled();
  });
});
