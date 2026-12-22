/**
 * What the page does with each way a send can end (ADR 15).
 *
 * The cart can be written and not read, so the page must never say "nothing
 * was sent" about an answer it did not get: only the server's own no is
 * definite. A send is stored under an id made once for each review, so asking
 * again after a lost answer orders nothing twice.
 */

import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HttpError, type MockRequest, type Routes } from "../test/backend";
import {
  cartLine,
  cartPlan,
  cartResult,
  cartStatus,
  groceryItem,
  groceryList,
  pricedBackend,
} from "../test/fixtures";
import { findLine } from "../test/groceries";
import { renderApp } from "../test/render";

const NOW = new Date(2026, 6, 29, 12, 0);
const WEEK = "/groceries?start=2026-07-29&end=2026-08-02";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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
  vi.unstubAllGlobals();
});

const connected = cartStatus({ connected: true, connected_at: "2026-07-01T15:00:00Z" });

function withCart(routes: Routes = {}) {
  return pricedBackend({
    "GET /api/pricing/status": { enabled: true, store: STORE },
    "GET /api/grocery-list": groceryList({ items: [groceryItem({ key: "flour", name: "flour" })] }),
    "GET /api/cart/status": connected,
    "GET /api/cart/preview": cartPlan({ lines: [cartLine({ key: "flour", name: "flour" })] }),
    ...routes,
  });
}

async function openReview(user: ReturnType<typeof renderApp>["user"]) {
  await user.click(await screen.findByRole("button", { name: "Review and send to cart" }));
  return screen.findByRole("dialog", { name: "Review and send to cart" });
}

const send = (dialog: HTMLElement) => within(dialog).findByRole("button", { name: "Send 1 item to Kroger" });

const body = (req: MockRequest) => req.body as { send_id: string };

describe("the id a send is stored under", () => {
  it("is made once for each opened review, and reused when the same send is tried again", async () => {
    let failing = true;
    const backend = withCart({
      "POST /api/cart/add": () => {
        if (failing) throw new TypeError("Failed to fetch");
        return cartResult();
      },
    });
    const { user } = renderApp(WEEK);
    const dialog = await openReview(user);

    await user.click(await send(dialog));
    await within(dialog).findByText(/could not be confirmed/i);
    failing = false;
    await user.click(await send(dialog));
    await waitFor(() => expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(2));

    const [first, second] = backend.requestsTo("POST /api/cart/add").map((r) => body(r).send_id);
    expect(first).toMatch(UUID);
    expect(second).toBe(first);
  });

  it("is a new one for the next review that is opened", async () => {
    const backend = withCart({ "POST /api/cart/add": cartResult() });
    const { user } = renderApp(WEEK);
    await user.click(await send(await openReview(user)));
    await screen.findByText(/item added to your Kroger cart/);
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(await send(await openReview(user)));
    await waitFor(() => expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(2));

    const ids = backend.requestsTo("POST /api/cart/add").map((r) => body(r).send_id);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it("is still made over plain http, where the browser has no randomUUID", async () => {
    const real = globalThis.crypto;
    vi.stubGlobal("crypto", { getRandomValues: (b: Uint8Array) => real.getRandomValues(b) });
    const backend = withCart({ "POST /api/cart/add": cartResult() });
    const { user } = renderApp(WEEK);

    await user.click(await send(await openReview(user)));

    await waitFor(() => expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(1));
    expect(body(backend.requestsTo("POST /api/cart/add")[0]).send_id).toMatch(UUID);
  });
});

describe("a send whose answer was lost", () => {
  const FLOUR_SENT = {
    key: "flour",
    name: "flour",
    description: "Flour",
    quantity: 1,
    sent_at: "2026-07-29T16:05:00Z",
  };

  it("is a new send, with a new id, once the reload shows the first was stored", async () => {
    let stored = false;
    const backend = withCart({
      "GET /api/cart/preview": () =>
        stored
          ? cartPlan({
              lines: [cartLine({ key: "sugar", name: "sugar" })],
              sent: [FLOUR_SENT],
            })
          : cartPlan({ lines: [cartLine({ key: "flour", name: "flour" })] }),
      "POST /api/cart/add": () => {
        if (!stored) {
          stored = true;
          throw new TypeError("Failed to fetch");
        }
        return cartResult();
      },
    });
    const { user } = renderApp(WEEK);
    const dialog = await openReview(user);

    await user.click(await send(dialog));
    await within(dialog).findByText("sugar");
    await user.click(await send(dialog));

    await waitFor(() => expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(2));
    const [first, second] = backend.requestsTo("POST /api/cart/add").map((r) => body(r).send_id);
    expect(second).not.toBe(first);
    expect(second).toMatch(UUID);
  });

  it("leaves no resend tick and no hand-set count behind once the reload shows it was stored", async () => {
    let stored = false;
    const sentLine = (key: string) => ({ ...FLOUR_SENT, key, name: key, description: key });
    const backend = withCart({
      "GET /api/cart/preview": () =>
        stored
          ? cartPlan({
              lines: [cartLine({ key: "sugar", name: "sugar" })],
              sent: [sentLine("flour"), sentLine("eggs")],
            })
          : cartPlan({
              lines: [cartLine({ key: "flour", name: "flour" })],
              sent: [sentLine("eggs")],
            }),
      "POST /api/cart/add": () => {
        if (!stored) {
          stored = true;
          throw new TypeError("Failed to fetch");
        }
        return cartResult();
      },
    });
    const { user } = renderApp(WEEK);
    const dialog = await openReview(user);

    await within(dialog).findByRole("button", { name: "Send 1 item to Kroger" });
    for (const open of within(dialog).queryAllByRole("button", { name: /already sent/i })) {
      await user.click(open);
    }
    await user.click(within(dialog).getAllByRole("checkbox")[0]);
    await user.click(await within(dialog).findByRole("button", { name: "Send 2 items to Kroger" }));
    await within(dialog).findByText(/did go through/);
    await user.click(within(dialog).getByRole("button", { name: /^Send/ }));

    await waitFor(() => expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(2));
    const [, second] = backend.requestsTo("POST /api/cart/add");
    expect((second.body as { resend?: string[] }).resend ?? []).toEqual([]);
  });

  it("keeps its id while the reload still cannot say whether it was stored", async () => {
    let failing = true;
    const backend = withCart({
      "GET /api/cart/preview": () => {
        if (failing && backend.requestsTo("GET /api/cart/preview").length > 1) {
          throw new TypeError("Failed to fetch");
        }
        return cartPlan({ lines: [cartLine({ key: "flour", name: "flour" })] });
      },
      "POST /api/cart/add": () => {
        if (failing) throw new TypeError("Failed to fetch");
        return cartResult();
      },
    });
    const { user } = renderApp(WEEK);
    const dialog = await openReview(user);

    await user.click(await send(dialog));
    await within(dialog).findByText(/could not be confirmed/i);
    failing = false;
    await user.click(await within(dialog).findByRole("button", { name: /^Send/ }));

    await waitFor(() => expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(2));
    const [first, second] = backend.requestsTo("POST /api/cart/add").map((r) => body(r).send_id);
    expect(second).toBe(first);
  });
});

describe("a send that fails", () => {
  it.each([
    ["409", new HttpError(409, "No Kroger account is connected")],
    ["502", new HttpError(502, "Could not reach Kroger")],
  ])("on a %s says nothing was sent, because the server said so", async (_, failure) => {
    withCart({ "POST /api/cart/add": failure });
    const { user } = renderApp(WEEK);
    const dialog = await openReview(user);

    await user.click(await send(dialog));

    expect(await within(dialog).findByText(/Nothing was sent to your Kroger cart\./)).toBeInTheDocument();
  });

  it("when the answer never came back does not say nothing was sent, and looks again", async () => {
    const backend = withCart({
      "POST /api/cart/add": () => {
        throw new TypeError("Failed to fetch");
      },
    });
    const { user } = renderApp(WEEK);
    const dialog = await openReview(user);
    const asked = {
      list: backend.requestsTo("GET /api/grocery-list").length,
      prices: backend.requestsTo("GET /api/grocery-list/prices").length,
      cart: backend.requestsTo("GET /api/cart/status").length,
      preview: backend.requestsTo("GET /api/cart/preview").length,
    };

    await user.click(await send(dialog));

    const failure = await within(dialog).findByText(/could not be confirmed/i);
    expect(failure).not.toHaveTextContent(/nothing was sent/i);
    expect(failure).toHaveTextContent("Pressing Send again will not order anything twice");
    // What is sent now reads as it is: the list, its prices, the cart and the review.
    await waitFor(() => {
      expect(backend.requestsTo("GET /api/grocery-list").length).toBeGreaterThan(asked.list);
      expect(backend.requestsTo("GET /api/grocery-list/prices").length).toBeGreaterThan(asked.prices);
      expect(backend.requestsTo("GET /api/cart/status").length).toBeGreaterThan(asked.cart);
      expect(backend.requestsTo("GET /api/cart/preview").length).toBeGreaterThan(asked.preview);
    });
    // And the shopper can still try again.
    expect(within(dialog).getByRole("button", { name: /^Send/ })).toBeEnabled();
  });

  it("on a 502 that is a proxy's own, with none of the API's words, does not say nothing was sent", async () => {
    withCart({ "POST /api/cart/add": new HttpError(502) });
    const { user } = renderApp(WEEK);
    const dialog = await openReview(user);

    await user.click(await send(dialog));

    expect(await within(dialog).findByText(/could not be confirmed/i)).not.toHaveTextContent(
      /nothing was sent/i,
    );
  });

  it("on an answer that does not say what happened does not say nothing was sent either", async () => {
    withCart({ "POST /api/cart/add": new HttpError(500, "Internal Server Error") });
    const { user } = renderApp(WEEK);
    const dialog = await openReview(user);

    await user.click(await send(dialog));

    expect(await within(dialog).findByText(/could not be confirmed/i)).not.toHaveTextContent(
      /nothing was sent/i,
    );
  });
});

describe("what a send says it did", () => {
  it("reloads the list, its prices and the cart status after a send, so what went leaves to-buy at once", async () => {
    let sent = false;
    const backend = withCart({
      "GET /api/grocery-list": () =>
        groceryList({
          items: [
            sent
              ? groceryItem({
                  key: "flour",
                  name: "flour",
                  status: "sent",
                  sent: {
                    line_ids: [1],
                    description: "Flour",
                    quantity: 1,
                    sent_at: "2026-07-29T16:05:00Z",
                    uncertain: false,
                  },
                })
              : groceryItem({ key: "flour", name: "flour" }),
          ],
          sent_at: sent ? "2026-07-29T16:05:00Z" : null,
        }),
      "POST /api/cart/add": () => {
        sent = true;
        return cartResult();
      },
    });
    const { user } = renderApp(WEEK);
    await findLine("flour");
    const before = backend.requestsTo("GET /api/grocery-list/prices").length;

    await user.click(await send(await openReview(user)));

    await screen.findByText(/item added to your Kroger cart/);
    expect(await screen.findByRole("button", { name: "Sent to Kroger (1)" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Have it: flour" })).not.toBeInTheDocument();
    expect(backend.requestsTo("GET /api/grocery-list/prices").length).toBeGreaterThan(before);
  });

  describe("a send Kroger did not answer", () => {
    function uncertainBackend() {
      let asked = false;
      return withCart({
        "POST /api/cart/add": () => {
          asked = true;
          return cartResult({ outcome: "uncertain", send_id: "abc" });
        },
        "GET /api/cart/status": () =>
          cartStatus({
            connected: true,
            connected_at: "2026-07-01T15:00:00Z",
            uncertain: asked
              ? [{ id: "abc", sent_at: "2026-07-29T17:00:00", names: ["Flour"] }]
              : [],
          }),
        "POST /api/cart/sends/:id/arrived": () => {
          asked = false;
          return { id: "abc", state: "sent" };
        },
      });
    }

    it("is asked about once, in an alert that has the way to the cart and the focus", async () => {
      uncertainBackend();
      const { user } = renderApp(WEEK);

      await user.click(await send(await openReview(user)));

      const question = await screen.findByText(/Kroger did not answer when 1 item was sent/);
      const region = question.closest('[role="alert"]') as HTMLElement;
      expect(region).not.toBeNull();
      expect(within(region).getByRole("link", { name: "Open your cart" })).toBeInTheDocument();
      await waitFor(() => expect(region).toHaveFocus());
      // Not said a second time by an outcome of its own.
      expect(screen.queryByText(/may or may not be in your cart/)).not.toBeInTheDocument();
      expect(screen.queryAllByRole("button", { name: "Done" })).toHaveLength(0);
    });

    it("leaves nothing of it once the shopper has answered", async () => {
      uncertainBackend();
      const { user } = renderApp(WEEK);
      await user.click(await send(await openReview(user)));

      await user.click(await screen.findByRole("button", { name: "They arrived" }));

      await waitFor(() =>
        expect(screen.queryByText(/Kroger did not answer/)).not.toBeInTheDocument(),
      );
      expect(screen.queryByRole("link", { name: "Open your cart" })).not.toBeInTheDocument();
    });
  });

  it("names what earlier sends already cover, in one line, when nothing went", async () => {
    withCart({
      "POST /api/cart/add": cartResult({
        outcome: "nothing",
        added: 0,
        sent_at: null,
        sent: [
          { key: "flour", name: "flour", description: "Flour", quantity: 1, sent_at: "2026-07-28T10:00:00Z" },
          { key: "eggs", name: "eggs", description: "Eggs", quantity: 1, sent_at: "2026-07-28T10:00:00Z" },
        ],
      }),
    });
    const { user } = renderApp(WEEK);

    await user.click(await send(await openReview(user)));

    expect(await screen.findByText("Already sent, so not added again: flour, eggs.")).toBeInTheDocument();
    // Not an error: nothing was lost, it was all covered.
    expect(screen.getByText("Nothing new was added to your Kroger cart.").closest('[role="alert"]')).toBeNull();
  });

  it("still reads as a failure when nothing went and nothing was covered", async () => {
    withCart({ "POST /api/cart/add": cartResult({ outcome: "nothing", added: 0, sent_at: null }) });
    const { user } = renderApp(WEEK);

    await user.click(await send(await openReview(user)));

    expect((await screen.findByText("Nothing was added to your Kroger cart.")).closest('[role="alert"]')).not.toBeNull();
  });
});

describe("the review's lines", () => {
  it("leaves a line out and puts it back, sending the ones left out as skip", async () => {
    const backend = withCart({
      "GET /api/cart/preview": cartPlan({
        lines: [cartLine({ key: "flour", name: "flour" }), cartLine({ key: "sugar", name: "sugar" })],
      }),
      "POST /api/cart/add": cartResult(),
    });
    const { user } = renderApp(WEEK);
    const dialog = await openReview(user);

    await user.click(await within(dialog).findByRole("button", { name: "Leave out sugar" }));
    expect(within(dialog).getByRole("button", { name: "Put back sugar" })).toBeInTheDocument();
    // It stays where it was, struck through, rather than vanishing.
    expect(within(dialog).queryByRole("textbox", { name: "How many sugar" })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Send 1 item to Kroger" }));

    await waitFor(() => expect(backend.requestsTo("POST /api/cart/add")).toHaveLength(1));
    expect(backend.requestsTo("POST /api/cart/add")[0].body).toMatchObject({ skip: ["sugar"] });
  });

  it("has nothing to send once every line is left out, and gets it back by putting one back", async () => {
    withCart();
    const { user } = renderApp(WEEK);
    const dialog = await openReview(user);

    await user.click(await within(dialog).findByRole("button", { name: "Leave out flour" }));
    expect(within(dialog).getByRole("button", { name: "Nothing new to send" })).toBeDisabled();
    await user.click(within(dialog).getByRole("button", { name: "Put back flour" }));
    expect(within(dialog).getByRole("button", { name: "Send 1 item to Kroger" })).toBeEnabled();
  });

  it("warns, for the way chosen only, that Kroger may not offer a product that way", async () => {
    withCart({
      "GET /api/cart/preview": cartPlan({
        lines: [cartLine({ key: "flour", name: "flour", unavailable: ["DELIVERY"] })],
      }),
    });
    const { user } = renderApp(WEEK);
    const dialog = await openReview(user);

    // Delivery is the household's default.
    expect(await within(dialog).findByText(/Kroger may not offer this for delivery/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Pickup" }));
    expect(within(dialog).queryByText(/Kroger may not offer this/)).not.toBeInTheDocument();
    // A warning only: it can still be sent.
    expect(within(dialog).getByRole("button", { name: "Send 1 item to Kroger" })).toBeEnabled();
  });
});
