/**
 * Connecting a Kroger account so lists can be ordered.
 *
 * This is a second, separate permission from the API key that prices a list,
 * and the states worth pinning down are the three the status endpoint reports:
 * not set up on this server, set up but nobody signed in, and connected. Only
 * the middle one has a button that fixes it, and rendering the first as an
 * inert button is exactly the dead end the panel exists to avoid.
 *
 * The other half is the return trip. The browser comes back from Kroger with
 * a short code in the URL and no message, so the page has to turn every
 * outcome - including changing your mind - into something readable.
 */

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HttpError, mockBackend } from "../test/backend";
import { cartStatus } from "../test/fixtures";
import { renderApp } from "../test/render";

const NOW = new Date(2026, 6, 29, 12, 0);

const PRICING = { enabled: true, store: null };

const SIGN_IN_URL =
  "https://api.kroger.com/v1/connect/oauth2/authorize?scope=cart.basic%3Awrite";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("connecting a Kroger cart", () => {
  it("explains the missing setting rather than offering a button that cannot work", async () => {
    mockBackend({
      "GET /api/pricing/status": PRICING,
      "GET /api/cart/status": cartStatus({ configured: false }),
    });

    renderApp("/settings");

    expect(
      await screen.findByRole("heading", { name: "Sending to a cart is switched off" }),
    ).toBeInTheDocument();
    expect(screen.getByText("KROGER_REDIRECT_URI")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /connect kroger account/i }),
    ).not.toBeInTheDocument();
    // Guessed from the address bar, since the server has none to report.
    expect(screen.getByRole("textbox", { name: "Callback address" })).toHaveValue(
      `${window.location.origin}/api/cart/callback`,
    );
  });

  it("offers a sign-in once the server is set up for it", async () => {
    mockBackend({
      "GET /api/pricing/status": PRICING,
      "GET /api/cart/status": cartStatus(),
    });

    renderApp("/settings");

    expect(
      await screen.findByRole("button", { name: /connect kroger account/i }),
    ).toBeInTheDocument();
    // The distinction the panel is built on: the server's key reads prices, a
    // person's sign-in orders things.
    expect(screen.getByText(/a cart belongs to a person/i)).toBeInTheDocument();
  });

  it("shows the address Kroger has to have registered, before it is needed", async () => {
    mockBackend({
      "GET /api/pricing/status": PRICING,
      "GET /api/cart/status": cartStatus({
        redirect_uri: "https://meals.werewolf-orfe.ts.net/api/cart/callback",
      }),
    });

    renderApp("/settings");

    // A mismatch is refused on Kroger's own error page before the browser
    // ever comes back, so nothing here can detect it. The address can only be
    // put where it is easy to check against.
    const field = await screen.findByRole("textbox", { name: "Callback address" });
    expect(field).toHaveValue("https://meals.werewolf-orfe.ts.net/api/cart/callback");
    expect(field).toHaveAttribute("readonly");
    expect(field).toHaveAccessibleDescription(/Kroger refuses the sign-in on its own error page/);
  });

  it("shows the server's own value rather than guessing from the address bar", async () => {
    // The two disagreeing is exactly the case worth seeing: it is the
    // server's setting that Kroger is handed and checks.
    mockBackend({
      "GET /api/pricing/status": PRICING,
      "GET /api/cart/status": cartStatus({
        redirect_uri: "https://elsewhere.example/api/cart/callback",
      }),
    });

    renderApp("/settings");

    expect(await screen.findByRole("textbox", { name: "Callback address" })).toHaveValue(
      "https://elsewhere.example/api/cart/callback",
    );
    expect(
      screen.queryByDisplayValue(`${window.location.origin}/api/cart/callback`),
    ).not.toBeInTheDocument();
  });

  it("selects the whole address when it takes focus, so it copies in one go", async () => {
    mockBackend({ "GET /api/pricing/status": PRICING, "GET /api/cart/status": cartStatus() });
    renderApp("/settings");

    const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Callback address" });
    // focus() rather than a click: user-event places a caret on click, which a
    // browser's own click is checked for in the Browser check.
    act(() => field.focus());
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
  });

  it("keeps the whole address selected through the tap that focused it, and only that tap", async () => {
    mockBackend({ "GET /api/pricing/status": PRICING, "GET /api/cart/status": cartStatus() });
    renderApp("/settings");
    const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Callback address" });
    const selection = () => [field.selectionStart, field.selectionEnd];

    // The focusing tap: iOS Safari and others place a caret on its mouseup or
    // touchend, collapsing the selection focus just made.
    fireEvent.pointerDown(field);
    act(() => field.focus());
    expect(fireEvent.touchEnd(field)).toBe(false);
    expect(fireEvent.mouseUp(field)).toBe(true);
    expect(selection()).toEqual([0, field.value.length]);

    // A later tap, on the field already focused, is someone placing a caret.
    fireEvent.pointerDown(field);
    expect(fireEvent.touchEnd(field)).toBe(true);
    expect(fireEvent.mouseUp(field)).toBe(true);
  });

  it("keeps the address as the server gave it", async () => {
    mockBackend({ "GET /api/pricing/status": PRICING, "GET /api/cart/status": cartStatus() });
    const { user } = renderApp("/settings");

    const field = await screen.findByRole("textbox", { name: "Callback address" });
    await user.type(field, "x");
    expect(field).toHaveValue(cartStatus().redirect_uri);
  });

  it("hands the browser to Kroger rather than asking for a password here", async () => {
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      origin: "https://recipes.test",
      assign,
    } as unknown as Location);

    mockBackend({
      "GET /api/pricing/status": PRICING,
      "GET /api/cart/status": cartStatus(),
      "GET /api/cart/sign-in": { url: SIGN_IN_URL },
    });

    const { user } = renderApp("/settings");
    await user.click(await screen.findByRole("button", { name: /connect kroger account/i }));

    // A full navigation to Kroger's own origin, where the address bar can be
    // checked, rather than a popup or a frame.
    await waitFor(() => expect(assign).toHaveBeenCalledWith(SIGN_IN_URL));
  });

  it("reports a sign-in that could not even be started", async () => {
    mockBackend({
      "GET /api/pricing/status": PRICING,
      "GET /api/cart/status": cartStatus(),
      "GET /api/cart/sign-in": new HttpError(503, "Adding to a Kroger cart is not configured"),
    });

    const { user } = renderApp("/settings");
    await user.click(await screen.findByRole("button", { name: /connect kroger account/i }));

    expect(
      await screen.findByText("Adding to a Kroger cart is not configured"),
    ).toBeInTheDocument();
  });

  it("says what happened when the browser comes back connected", async () => {
    mockBackend({
      "GET /api/pricing/status": PRICING,
      "GET /api/cart/status": cartStatus({
        connected: true,
        connected_at: "2026-07-29T15:42:00Z",
      }),
    });

    renderApp("/settings?kroger=connected");

    expect(
      await screen.findByText(/your kroger account is connected/i),
    ).toBeInTheDocument();
  });

  it("treats changing your mind at Kroger as a decision, not a fault", async () => {
    mockBackend({
      "GET /api/pricing/status": PRICING,
      "GET /api/cart/status": cartStatus(),
    });

    renderApp("/settings?kroger=declined");

    const banner = await screen.findByText(/nothing was connected/i);
    expect(banner.closest('[role="alert"]')).toBeNull();
  });

  it("says to try again when a callback did not check out", async () => {
    mockBackend({
      "GET /api/pricing/status": PRICING,
      "GET /api/cart/status": cartStatus(),
    });

    renderApp("/settings?kroger=stale");

    expect(await screen.findByText(/took too long, or it did not start here/i))
      .toBeInTheDocument();
  });

  it("does not claim a disconnect reaches Kroger's own record", async () => {
    mockBackend({
      "GET /api/pricing/status": PRICING,
      "GET /api/cart/status": cartStatus({
        connected: true,
        connected_at: "2026-07-01T15:00:00Z",
      }),
    });

    renderApp("/settings");

    // It ends the connection at this end. Only the account holder can
    // withdraw what Kroger has on file, and implying otherwise would be the
    // more comfortable lie.
    expect(await screen.findByText(/kroger keeps its own record/i)).toBeInTheDocument();
  });

  it("forgets the connection and puts the sign-in back", async () => {
    let connected = true;
    const backend = mockBackend({
      "GET /api/pricing/status": PRICING,
      "GET /api/cart/status": () => cartStatus({ connected }),
      "DELETE /api/cart/connection": () => {
        connected = false;
      },
    });

    const { user } = renderApp("/settings");
    await user.click(await screen.findByRole("button", { name: "Disconnect" }));

    expect(
      await screen.findByRole("button", { name: /connect kroger account/i }),
    ).toBeInTheDocument();
    expect(backend.requestsTo("DELETE /api/cart/connection")).toHaveLength(1);
  });

  it("keeps the panel out of the way until pricing itself is configured", async () => {
    mockBackend({ "GET /api/pricing/status": { enabled: false, store: null } });

    renderApp("/settings");

    // Ordering needs everything pricing needs and a sign-in on top, so
    // offering it first would be a dead end.
    await screen.findByRole("heading", { name: "Pricing is switched off" });
    expect(screen.queryByText("Kroger cart")).not.toBeInTheDocument();
  });

  /** The Kroger cart card, once its heading is on screen. */
  const cartCard = async () => (await screen.findByRole("heading", { name: "Kroger cart" })).closest("section")!;

  it("reports a cart status that could not be loaded in its own card, rather than vanishing", async () => {
    let fail = true;
    mockBackend({
      "GET /api/pricing/status": PRICING,
      "GET /api/cart/status": () => (fail ? new HttpError(502, "The server is having a moment.") : cartStatus()),
    });

    const { user } = renderApp("/settings");

    // Missing, the card would read as an app with no cart feature at all.
    const card = await cartCard();
    expect(await within(card).findByRole("heading", { level: 3, name: "Couldn't load the Kroger cart" })).toBeInTheDocument();

    fail = false;
    await user.click(within(card).getByRole("button", { name: "Try again" }));
    expect(await within(card).findByRole("button", { name: /connect kroger account/i })).toBeInTheDocument();
  });

  it("keeps the cart it has when a reload fails, and says so", async () => {
    let fail = false;
    mockBackend({
      "GET /api/pricing/status": PRICING,
      "GET /api/cart/status": () =>
        fail ? new HttpError(502, "The server is having a moment.") : cartStatus({ connected: true }),
      "DELETE /api/cart/connection": () => {
        fail = true;
      },
    });

    const { user } = renderApp("/settings");
    await user.click(await screen.findByRole("button", { name: "Disconnect" }));

    const card = await cartCard();
    expect(await within(card).findByText(/Showing the last version that loaded/)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Disconnect" })).toBeInTheDocument();
  });
});
