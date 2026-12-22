/**
 * Groceries drawn in Tailwind and the design system, part by part.
 *
 * jsdom lays nothing out, so the classes that give the board's sizes stand in
 * for a browser's measurements here; the page was checked by eye in one too.
 */

import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WEEK_GRID } from "../layout";
import { HttpError, type Routes } from "../test/backend";
import {
  cartLine,
  cartPlan,
  cartResult,
  cartStatus,
  groceryItem,
  groceryList,
  itemPrice,
  leftOut,
  pastedLine,
  pastePlan,
  pricedBackend,
  riverside,
  sentItem,
} from "../test/fixtures";
import { findLine, haveIt, line } from "../test/groceries";
import { renderApp } from "../test/render";
import { oldClassesIn } from "../test/screenStyles";
import { setViewportWidth } from "../test/viewport";

const WEEK = "/groceries?start=2026-12-14&end=2026-12-20";

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 15, 17, 0) });
});
afterEach(() => {
  vi.useRealTimers();
});

const lines = [
  groceryItem({
    key: "carrots",
    name: "carrots",
    note: "The big bag.",
    price: itemPrice({ aisle: "PRODUCE", regular: 2, promo: 1, image: "https://img.test/1" }),
  }),
  groceryItem({
    key: "corn",
    name: "corn",
    issue: "unsized",
    price: itemPrice({ aisle: "AISLE 4" }),
  }),
  groceryItem({ key: "saffron", name: "saffron", issue: "no_match" }),
  groceryItem({ key: "eggs", name: "eggs", status: "have", price: itemPrice({ aisle: "DAIRY" }) }),
];

const backend = (routes: Routes = {}) =>
  pricedBackend({
    "GET /api/pricing/status": { enabled: true, store: riverside },
    "GET /api/grocery-list": groceryList({
      items: lines,
      in_pantry: [groceryItem({ key: "rice", name: "rice", from_pantry: true, pantry_item_id: 7 })],
      pricing: { store: riverside, total: 12.5, saved: 1, priced: 2, total_lines: 3 },
    }),
    "GET /api/grocery-list/cheaper": [
      { key: "carrots", saves: 0.5, product: itemPrice({ product_id: "9" }) },
    ],
    "GET /api/cart/status": cartStatus({
      connected: true,
      last_sent_at: "2026-12-13T17:00:00",
    }),
    "GET /api/cart/preview": cartPlan({
      lines: [cartLine({ issue: "unsized" })],
      left_out: [leftOut()],
      sent: [
        {
          key: "eggs",
          name: "eggs",
          description: "Eggs",
          quantity: 1,
          sent_at: "2026-12-13T17:00:00Z",
        },
      ],
    }),
    "POST /api/cart/add": cartResult({ added: 1, left_out: [leftOut()], sent_at: "2026-12-15T17:00:00Z" }),
    "POST /api/cart/paste/preview": pastePlan({ lines: [pastedLine()], ticked: ["bread"] }),
    ...routes,
  });

describe("the Groceries page", () => {
  it.each<[string, number, Routes, string | RegExp]>([
    ["the list", 1280, {}, "Produce"],
    ["the list on a phone", 390, {}, "Produce"],
    [
      "an empty list",
      1280,
      { "GET /api/grocery-list": groceryList(), "GET /api/grocery-list/prices": { pricing: null, lines: [] } },
      "Nothing to buy",
    ],
    [
      "a list that failed",
      390,
      { "GET /api/grocery-list": new HttpError(500, "Down"), "GET /api/grocery-list/prices": { pricing: null, lines: [] } },
      /Couldn't load your grocery list/,
    ],
  ])("draws %s with no old class", async (_, width, routes, heading) => {
    setViewportWidth(width);
    backend(routes);
    renderApp(WEEK);
    await screen.findByRole("heading", { name: heading });

    const main = screen.getByRole("main");
    expect(oldClassesIn(main)).toEqual([]);
  });

  it.each(["Review and send to cart", "Find cheaper products", "Change dates"])(
    "draws the dialog behind %s the same way",
    async (button) => {
      backend();
      const { user } = renderApp(WEEK);
      await screen.findByRole("heading", { name: "Produce" });
      await user.click(await screen.findByRole("button", { name: button }));
      const dialog = await screen.findByRole("dialog");
      await waitFor(() => expect(dialog).not.toHaveTextContent("Working out"));

      expect(oldClassesIn(dialog)).toEqual([]);
    },
  );

  it("draws a pasted list and what a send did the same way", async () => {
    backend();
    const { user } = renderApp(WEEK);
    await user.click(await screen.findByRole("button", { name: "Paste a list for the cart" }));
    await user.type(await screen.findByLabelText("Your shopping list"), "milk");
    await user.click(screen.getByRole("button", { name: "Find at Kroger" }));
    await screen.findByRole("list", { name: "Pasted lines" });
    const pasted = screen.getByRole("dialog");
    expect(oldClassesIn(pasted)).toEqual([]);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Review and send to cart" }));
    await user.click(await screen.findByRole("button", { name: "Send 1 item to Kroger" }));
    const left = (await screen.findByRole("heading", { name: "1 still to add yourself" })).closest(
      "section",
    )!;
    expect(oldClassesIn(left)).toEqual([]);
  });

  it.each([
    [WEEK_GRID + 1, false],
    [WEEK_GRID, true],
  ])("at %ipx sets the estimate beside the list, or under it: %s", async (width, stacked) => {
    setViewportWidth(width);
    backend();
    renderApp(WEEK);
    await screen.findByRole("heading", { name: "Produce" });

    const grid = screen.getByRole("complementary", { name: "About this shop" }).parentElement!;
    expect(grid).toHaveClass(stacked ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_--spacing(75)]");
    // The tools have one place: beside the list, or the header's menu.
    expect(Boolean(screen.queryByRole("list", { name: "List tools" }))).toBe(!stacked);
    expect(Boolean(screen.queryByRole("button", { name: "List tools" }))).toBe(stacked);
  });

  it("dims a marked line but not its button, and says so in colour too", async () => {
    backend();
    const { user } = renderApp(WEEK);
    // Marked before the page was opened, so folded away below.
    await user.click(await screen.findByRole("button", { name: "Have it (1)" }));
    const eggs = await findLine("eggs");

    expect(within(eggs).getByText("eggs").parentElement).toHaveClass("opacity-56");
    expect(haveIt("eggs")).toHaveClass("bg-accent");
    expect(haveIt("eggs").closest(".opacity-56")).toBeNull();
    expect(within(line("carrots")).getByText("carrots").parentElement).not.toHaveClass("opacity-56");
  });

  it("draws what a send covers, folded, and the question about an uncertain one, with no old class", async () => {
    backend({
      "GET /api/grocery-list": groceryList({
        items: [
          ...lines,
          sentItem({ key: "rice", name: "rice", price: itemPrice({ aisle: "AISLE 4" }) }),
        ],
      }),
      "GET /api/cart/status": cartStatus({
        connected: true,
        uncertain: [{ id: "u", sent_at: "2026-12-13T17:00:00", names: ["Rice"] }],
      }),
    });
    const { user } = renderApp(WEEK);
    await user.click(await screen.findByRole("button", { name: "Sent to Kroger (1)" }));
    const sent = screen.getByText("rice").closest("li")!;

    expect(within(sent).getByText("rice").parentElement).toHaveClass("opacity-56");
    expect(oldClassesIn(screen.getByRole("main"))).toEqual([]);
    // A real button, a full touch target tall, that says whether it is open.
    const fold = screen.getByRole("button", { name: "Sent to Kroger (1)" });
    expect(fold).toHaveClass("min-h-(--control-height-comfortable)");
  });

  it("draws the phone's review button with the same care", async () => {
    setViewportWidth(390);
    backend();
    renderApp(WEEK);
    const button = await screen.findByRole("button", { name: /^Review and send \d+$/ });

    expect(button).toHaveClass("h-12");
    expect(oldClassesIn(button.closest("[data-slot=review-bar]")!)).toEqual([]);
  });

  it("cuts a phone's product short and never the price after it", async () => {
    setViewportWidth(390);
    backend();
    renderApp(WEEK);
    const product = await screen.findByRole("button", { name: /^carrots: .*Choose/ });

    const [words, price] = [...product.children];
    expect(words).toHaveClass("truncate");
    expect(price).toHaveTextContent("· $1.00");
    expect(price).toHaveClass("shrink-0");
    // A fingertip's room on a line of small type.
    expect(product).toHaveClass("after:-inset-y-3.5");
  });

  it("on a phone leaves the review to the fixed bar and keeps the way of collecting", async () => {
    setViewportWidth(390);
    backend();
    renderApp(WEEK);
    await screen.findByRole("button", { name: /^Review and send \d+$/ });

    const card = screen.getByRole("complementary", { name: "About this shop" });
    expect(within(card).queryByRole("button", { name: "Review and send to cart" })).toBeNull();
    expect(within(card).getByRole("button", { name: "Pickup" })).toBeInTheDocument();
  });

  it("separates the folded bands with a hairline that shows against their fill", async () => {
    backend({
      "GET /api/grocery-list": groceryList({
        items: [...lines, sentItem({ key: "rice", name: "rice", price: itemPrice({ aisle: "AISLE 4" }) })],
      }),
    });
    renderApp(WEEK);

    const sent = (await screen.findByRole("button", { name: "Sent to Kroger (1)" })).closest("section")!;
    const haveItBand = screen.getByRole("button", { name: "Have it (1)" }).closest("section")!;

    expect(sent.nextElementSibling).toBe(haveItBand);
    expect(haveItBand).toHaveClass("border-t", "border-border");
  });

  describe("the review's rows", () => {
    async function review(width: number) {
      setViewportWidth(width);
      backend({
        "GET /api/cart/preview": cartPlan({ lines: [cartLine({ key: "flour", name: "flour" })] }),
      });
      const { user } = renderApp(WEEK);
      await user.click(await screen.findByRole("button", { name: "Review and send to cart" }));
      const dialog = await screen.findByRole("dialog");
      return { user, dialog, row: (await within(dialog).findByText("flour")).closest("li")! };
    }

    it("puts the name and its amount first on a phone, Leave out beside it, then the product, then the stepper", async () => {
      const { row } = await review(1280);
      const name = within(row).getByText("flour").parentElement!;
      const out = within(row).getByRole("button", { name: "Leave out flour" });
      const product = within(row).getByText(/All Purpose Flour/).closest("span.flex")!;
      const stepper = row.firstElementChild!;

      expect(row).toHaveClass("phone:grid-cols-[minmax(0,1fr)_auto]");
      expect(name).toHaveClass("phone:order-1");
      expect(out).toHaveClass("phone:order-2");
      expect(product).toHaveClass("phone:order-3", "phone:col-span-2");
      expect(stepper).toHaveClass("phone:order-4", "phone:col-span-2");
    });

    it("leaves no empty stepper gap in a left-out row on a phone, and keeps the columns on a wide screen", async () => {
      const { user, row } = await review(1280);
      await user.click(within(row).getByRole("button", { name: "Leave out flour" }));

      const stepperCell = row.firstElementChild!;
      expect(stepperCell).toBeEmptyDOMElement();
      expect(stepperCell).toHaveClass("phone:hidden");
      // Still a cell of the grid on a wide screen, so the name does not move.
      expect(stepperCell).not.toHaveClass("hidden");
      expect(row).toHaveClass("grid-cols-[--spacing(32)_minmax(0,1fr)_minmax(0,1.2fr)_auto]");
    });
  });

  it("has one primary button", async () => {
    backend();
    renderApp(WEEK);
    await screen.findByRole("heading", { name: "Produce" });
    const primary = within(screen.getByRole("main"))
      .getAllByRole("button")
      .filter((b) => b.className.includes("[--button-fill:var(--primary)]"));
    expect(primary.map((b) => b.textContent)).toEqual(["Review and send to cart"]);
  });
});
