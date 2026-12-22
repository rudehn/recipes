/**
 * The list when sends cover its meals (ADR 15): what a send covers is folded
 * below what is to buy, the week is chosen in the header, and the page opens
 * on the week that is being shopped for without showing the wrong one first.
 */

import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../App";
import type { GroceryItem } from "../api";
import { HttpError, mockBackend, type MockRequest, type Routes } from "../test/backend";
import {
  cartStatus,
  groceryItem,
  groceryList,
  sentInfo,
  sentItem,
} from "../test/fixtures";
import { findLine, haveIt, line, listRequests } from "../test/groceries";
import { renderApp } from "../test/render";
import { setViewportWidth } from "../test/viewport";

const WEDNESDAY = new Date(2026, 6, 29, 12, 0);
const FRIDAY = new Date(2026, 6, 31, 12, 0);

function today(now: Date) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
}

beforeEach(() => {
  localStorage.clear();
  today(WEDNESDAY);
});

afterEach(() => {
  vi.useRealTimers();
});

const THIS = ["2026-07-29", "2026-08-02"] as const;
const NEXT = ["2026-08-03", "2026-08-09"] as const;

const meal = (n: number) => ({
  recipe_id: n,
  recipe_title: `Recipe ${n}`,
  ingredient_id: n,
  quantity: 1,
  unit: null,
  plan_date: "2026-08-04",
  meal_key: `e${n}`,
});

/** A line a meal asks for, so it counts as part of what the week is for. */
const forMeal = (name: string, overrides: Partial<GroceryItem> = {}) =>
  groceryItem({ key: name, name, uses: [meal(1)], ...overrides });

function backend(routes: Routes = {}) {
  return mockBackend({
    "GET /api/pricing/status": { enabled: false, store: null },
    "GET /api/cart/status": cartStatus({ connected: true }),
    "POST /api/grocery-list/mark": undefined,
    ...routes,
  });
}

const byStart = (lists: Record<string, GroceryItem[]>) => (req: MockRequest) =>
  groceryList({ items: lists[req.searchParams.get("start")!] ?? [] });

describe("what a send covers", () => {
  it("folds sent lines under one button, and reads when each went", async () => {
    backend({
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({ key: "rice", name: "rice" }),
          sentItem({
            key: "chicken",
            name: "chicken thighs",
            sent: sentInfo({ sent_at: "2026-07-26T17:00:00", line_ids: [4] }),
          }),
        ],
      }),
    });
    const { user } = renderApp("/groceries?start=2026-07-29&end=2026-08-02");
    await findLine("rice");

    const fold = screen.getByRole("button", { name: "Sent to Kroger (1)" });
    expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("chicken thighs")).not.toBeVisible();
    await user.click(fold);

    expect(fold).toHaveAttribute("aria-expanded", "true");
    const row = screen.getByText("chicken thighs").closest("li")!;
    expect(within(row).getByText(/^Sent Sun Jul 26/)).toBeInTheDocument();
    // Not a thing to mark Have it: it is covered already.
    expect(within(row).queryByRole("button", { name: /Have it/ })).not.toBeInTheDocument();
  });

  it("takes a sent line back with I didn't get this, and undoes that", async () => {
    const sent = sentItem({
      key: "chicken",
      name: "chicken thighs",
      sent: sentInfo({ sent_at: "2026-07-26T17:00:00", line_ids: [4, 5] }),
    });
    const b = backend({
      "GET /api/grocery-list": groceryList({ items: [sent] }),
      "POST /api/cart/lines/received": { updated: 2 },
    });
    const { user } = renderApp("/groceries?start=2026-07-29&end=2026-08-02");
    await user.click(await screen.findByRole("button", { name: "Sent to Kroger (1)" }));

    await user.click(screen.getByRole("button", { name: "I didn't get this: chicken thighs" }));

    await waitFor(() => expect(b.requestsTo("POST /api/cart/lines/received")).toHaveLength(1));
    expect(b.requestsTo("POST /api/cart/lines/received")[0].body).toEqual({
      ids: [4, 5],
      received: false,
    });
    expect(await screen.findByText("chicken thighs is to buy again")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(b.requestsTo("POST /api/cart/lines/received")).toHaveLength(2));
    expect(b.requestsTo("POST /api/cart/lines/received")[1].body).toEqual({
      ids: [4, 5],
      received: true,
    });
  });

  it("says how much went and what is still wanted when a line is only partly covered", async () => {
    backend({
      "GET /api/grocery-list": groceryList({
        items: [
          groceryItem({
            key: "beef",
            name: "ground beef",
            sent: sentInfo({ sent_at: "2026-07-26T17:00:00", quantity: 1 }),
            still: ["½ lb"],
          }),
        ],
      }),
    });
    renderApp("/groceries?start=2026-07-29&end=2026-08-02");

    // Still to buy, so still in the aisles with its Have it.
    const row = await findLine("ground beef");
    expect(within(row).getByText(/^1 sent Sun Jul 26, still ½ lb/)).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "I didn't get this: ground beef" })).toBeInTheDocument();
  });

  it("reads Sent, not confirmed, for an uncertain send, with no button of its own", async () => {
    backend({
      "GET /api/grocery-list": groceryList({
        items: [
          sentItem({
            key: "chicken",
            name: "chicken thighs",
            sent: sentInfo({ sent_at: "2026-07-26T17:00:00", uncertain: true }),
          }),
        ],
      }),
    });
    const { user } = renderApp("/groceries?start=2026-07-29&end=2026-08-02");
    await user.click(await screen.findByRole("button", { name: "Sent to Kroger (1)" }));

    const row = screen.getByText("chicken thighs").closest("li")!;
    expect(within(row).getByText("Sent Sun Jul 26, not confirmed")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /I didn't get this/ })).not.toBeInTheDocument();
  });

  it("asks whether an uncertain send arrived, and takes the answer", async () => {
    const b = backend({
      "GET /api/grocery-list": groceryList(),
      "GET /api/cart/status": cartStatus({
        connected: true,
        uncertain: [{ id: "abc", sent_at: "2026-07-26T17:00:00", names: ["Chicken", "Rice"] }],
      }),
      "POST /api/cart/sends/:id/arrived": (req: MockRequest) => ({ id: req.params.id, state: "sent" }),
    });
    const { user } = renderApp("/groceries?start=2026-07-29&end=2026-08-02");

    expect(
      await screen.findByText(
        /Kroger did not answer when 2 items were sent Sun Jul 26\. Check your Kroger cart: did they arrive\?/,
      ),
    ).toBeInTheDocument();
    const statusRequests = b.requestsTo("GET /api/cart/status").length;
    await user.click(screen.getByRole("button", { name: "They arrived" }));

    await waitFor(() => expect(b.requestsTo("POST /api/cart/sends/:id/arrived")).toHaveLength(1));
    expect(b.requestsTo("POST /api/cart/sends/:id/arrived")[0].params.id).toBe("abc");
    expect(b.requestsTo("POST /api/cart/sends/:id/arrived")[0].body).toEqual({ arrived: true });
    await waitFor(() => expect(b.requestsTo("GET /api/cart/status").length).toBeGreaterThan(statusRequests));
  });

  it("sends They did not as arrived false", async () => {
    const b = backend({
      "GET /api/grocery-list": groceryList(),
      "GET /api/cart/status": cartStatus({
        connected: true,
        uncertain: [{ id: "abc", sent_at: "2026-07-26T17:00:00", names: ["Chicken"] }],
      }),
      "POST /api/cart/sends/:id/arrived": { id: "abc", state: "removed" },
    });
    const { user } = renderApp("/groceries?start=2026-07-29&end=2026-08-02");

    await user.click(await screen.findByRole("button", { name: "They did not" }));

    await waitFor(() => expect(b.requestsTo("POST /api/cart/sends/:id/arrived")).toHaveLength(1));
    expect(b.requestsTo("POST /api/cart/sends/:id/arrived")[0].body).toEqual({ arrived: false });
  });

  it("keeps a line marked during the visit where it is, and folds one marked before", async () => {
    let status: "to_buy" | "have" = "to_buy";
    backend({
      "GET /api/grocery-list": () =>
        groceryList({
          items: [
            groceryItem({ key: "rice", name: "rice", status }),
            groceryItem({ key: "oats", name: "oats", status: "have" }),
          ],
        }),
      "POST /api/grocery-list/mark": () => {
        status = "have";
        return undefined;
      },
    });
    const { user } = renderApp("/groceries?start=2026-07-29&end=2026-08-02");

    await user.click(await screen.findByRole("button", { name: "Have it (1)" }));
    expect(haveIt("oats")).toHaveAttribute("aria-pressed", "true");
    await user.click(haveIt("rice"));

    // The server now says Have it for it too, and still it is not moved away.
    await screen.findByText("Marked rice Have it");
    await waitFor(() => expect(screen.getByRole("button", { name: "Have it (1)" })).toBeInTheDocument());
    expect(haveIt("rice")).toHaveAttribute("aria-pressed", "true");
    expect(line("rice").closest("ul")).not.toHaveAttribute("hidden");
  });

  it("counts a sent line as done, not to buy, in the header", async () => {
    backend({
      "GET /api/grocery-list": groceryList({
        items: [groceryItem({ key: "rice", name: "rice" }), sentItem({ key: "x", name: "x" })],
      }),
    });
    renderApp("/groceries?start=2026-07-29&end=2026-08-02");
    await findLine("rice");

    expect(
      screen.getByRole("heading", { level: 1, name: "Groceries" }).nextElementSibling,
    ).toHaveTextContent(/^1 to buy, 1 sent to Kroger · for meals/);
  });

  it("says nothing is left to buy when the rest is sent or marked", async () => {
    backend({ "GET /api/grocery-list": groceryList({ items: [sentItem({ name: "x" })] }) });
    renderApp("/groceries?start=2026-07-29&end=2026-08-02");

    expect(await screen.findByText(/Nothing left to buy: the rest is sent or marked Have it\./)).toBeInTheDocument();
  });
});

describe("the week", () => {
  const lists = byStart({
    [THIS[0]]: [forMeal("a"), forMeal("b")],
    [NEXT[0]]: [forMeal("c"), forMeal("d"), forMeal("e")],
  });

  it("is switched in the header, each week with what it has to buy", async () => {
    backend({ "GET /api/grocery-list": lists });
    const { user } = renderApp(`/groceries?start=${THIS[0]}&end=${THIS[1]}`);

    const group = await screen.findByRole("group", { name: "Week" });
    const thisWeek = await within(group).findByRole("button", { name: "This week (2)" });
    const nextWeek = await within(group).findByRole("button", { name: "Next week (3)" });
    expect(thisWeek).toHaveAttribute("aria-pressed", "true");
    expect(nextWeek).toHaveAttribute("aria-pressed", "false");

    await user.click(nextWeek);

    await findLine("c");
    expect(screen.getByRole("button", { name: "Next week (3)" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Have it: a" })).not.toBeInTheDocument();
  });

  it("counts a line that is sent or marked as not to buy", async () => {
    backend({
      "GET /api/grocery-list": byStart({
        [THIS[0]]: [forMeal("a"), sentItem({ key: "s", name: "s" })],
        [NEXT[0]]: [forMeal("c", { status: "have" })],
      }),
    });
    renderApp(`/groceries?start=${THIS[0]}&end=${THIS[1]}`);

    expect(await screen.findByRole("button", { name: "This week (1)" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Next week (0)" })).toBeInTheDocument();
  });

  it("has neither pressed on days picked by hand, and counts both weeks", async () => {
    backend({ "GET /api/grocery-list": lists });
    renderApp("/groceries?start=2026-07-30&end=2026-08-01");

    const thisWeek = await screen.findByRole("button", { name: "This week (2)" });
    expect(thisWeek).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Next week (3)" })).toHaveAttribute("aria-pressed", "false");
  });

  it("leaves a count out, without a word, when the other week fails to load", async () => {
    backend({
      "GET /api/grocery-list": (req: MockRequest) =>
        req.searchParams.get("start") === NEXT[0]
          ? new HttpError(500, "Down")
          : groceryList({ items: [forMeal("a")] }),
    });
    renderApp(`/groceries?start=${THIS[0]}&end=${THIS[1]}`);

    await findLine("a");
    expect(await screen.findByRole("button", { name: "Next week" })).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't load/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "This week (1)" })).toBeInTheDocument();
  });

  it("is on the phone's header too", async () => {
    setViewportWidth(390);
    backend({ "GET /api/grocery-list": lists });
    renderApp(`/groceries?start=${THIS[0]}&end=${THIS[1]}`);

    expect(await screen.findByRole("button", { name: "This week (2)" })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByRole("button", { name: "Next week (3)" })).toBeInTheDocument();
  });
});

describe("the week it opens on", () => {
  /** Mounts the app, and says where the page's address ended up. */
  function openAt(route: string) {
    let where = "";
    let go: ReturnType<typeof useNavigate> = () => {};
    function Probe() {
      const location = useLocation();
      go = useNavigate();
      where = location.pathname + location.search;
      return null;
    }
    const user = userEvent.setup({ delay: null });
    render(
      <MemoryRouter initialEntries={["/recipes", route]} initialIndex={1}>
        <Probe />
        <App />
      </MemoryRouter>,
    );
    return { user, where: () => where, go: (to: number) => act(() => go(to)) };
  }

  it("is this week, from today, at once on a weekday, without asking for a list to decide", async () => {
    const b = backend({ "GET /api/grocery-list": byStart({ [THIS[0]]: [forMeal("a")] }) });
    const page = openAt("/groceries");

    await findLine("a");
    expect(page.where()).toBe(`/groceries?start=${THIS[0]}&end=${THIS[1]}`);
    expect(listRequests(b, THIS[0], THIS[1])).toHaveLength(1);
    // Its own list and, quietly, next week's for the header's count: no list asked for first to decide.
    expect(b.requestsTo("GET /api/grocery-list").map((r) => r.searchParams.get("start")).sort()).toEqual([
      THIS[0],
      NEXT[0],
    ]);
  });

  it("settles by replacing the address, so Back leaves the page rather than returning to it", async () => {
    backend({ "GET /api/grocery-list": byStart({ [THIS[0]]: [forMeal("a")] }) });
    const page = openAt("/groceries");
    await findLine("a");

    page.go(-1);

    expect(page.where()).toBe("/recipes");
  });

  describe("from Friday to Sunday", () => {
    const FRI_THIS = ["2026-07-31", "2026-08-02"] as const;

    beforeEach(() => today(FRIDAY));

    it("opens next week once this week has nothing left to buy and next week has meals, without showing this week", async () => {
      let release = () => {};
      const held = new Promise<void>((go) => (release = go));
      const seen: string[] = [];
      backend({
        "GET /api/grocery-list": async (req: MockRequest) => {
          const start = req.searchParams.get("start")!;
          seen.push(start);
          if (start === FRI_THIS[0]) await held;
          return groceryList({
            items:
              start === FRI_THIS[0]
                ? [sentItem({ key: "s", name: "already sent", uses: [meal(1)] })]
                : [forMeal("next thing")],
          });
        },
      });
      const page = openAt("/groceries");

      // Waiting for this week's list, not showing anything for any week.
      expect(await screen.findByText("Loading…")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Have it/ })).not.toBeInTheDocument();
      release();

      await findLine("next thing");
      expect(page.where()).toBe(`/groceries?start=${NEXT[0]}&end=${NEXT[1]}`);
      expect(screen.getByRole("button", { name: /^Next week/ })).toHaveAttribute("aria-pressed", "true");
    });

    it("stays on this week while it still has something to buy", async () => {
      backend({
        "GET /api/grocery-list": byStart({
          [FRI_THIS[0]]: [forMeal("this thing")],
          [NEXT[0]]: [forMeal("next thing")],
        }),
      });
      const page = openAt("/groceries");

      await findLine("this thing");
      expect(page.where()).toBe(`/groceries?start=${FRI_THIS[0]}&end=${FRI_THIS[1]}`);
    });

    it("stays on this week when next week has no meals", async () => {
      backend({ "GET /api/grocery-list": byStart({ [FRI_THIS[0]]: [] }) });
      const page = openAt("/groceries");

      await screen.findByRole("heading", { name: "Nothing to buy" });
      expect(page.where()).toBe(`/groceries?start=${FRI_THIS[0]}&end=${FRI_THIS[1]}`);
    });

    it("opens this week when this week's list fails to load", async () => {
      backend({
        "GET /api/grocery-list": (req: MockRequest) =>
          req.searchParams.get("start") === FRI_THIS[0]
            ? new HttpError(500, "Down")
            : groceryList({ items: [forMeal("next thing")] }),
      });
      const page = openAt("/groceries");

      await waitFor(() => expect(page.where()).toBe(`/groceries?start=${FRI_THIS[0]}&end=${FRI_THIS[1]}`));
    });

    it("obeys a link that already carries dates, and waits for nothing", async () => {
      const b = backend({
        "GET /api/grocery-list": byStart({ "2026-08-10": [forMeal("later thing")] }),
      });
      const page = openAt("/groceries?start=2026-08-10&end=2026-08-16");

      await findLine("later thing");
      expect(page.where()).toBe("/groceries?start=2026-08-10&end=2026-08-16");
      expect(listRequests(b, "2026-08-10", "2026-08-16")).toHaveLength(1);
    });
  });
});

describe("the staples", () => {
  it("is not shown a mark held for another week's list", async () => {
    // Held in memory for one week's list, never laid over the other's.
    const b = mockBackend({
      "GET /api/pricing/status": { enabled: false, store: null },
      "GET /api/cart/status": cartStatus(),
      "GET /api/grocery-list": () => groceryList({ items: [groceryItem({ key: "rice", name: "rice" })] }),
      "POST /api/grocery-list/mark": new HttpError(503, "Down"),
    });
    const { user } = renderApp(`/groceries?start=${THIS[0]}&end=${THIS[1]}`);
    await findLine("rice");
    await user.click(haveIt("rice"));
    await screen.findByText(/1 mark not saved yet/);

    await user.click(screen.getByRole("button", { name: /^Next week/ }));

    await waitFor(() => expect(listRequests(b, NEXT[0], NEXT[1]).length).toBeGreaterThan(0));
    expect(await findLine("rice")).toBeInTheDocument();
    expect(haveIt("rice")).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText(/not saved yet/)).not.toBeInTheDocument();
  });
});
