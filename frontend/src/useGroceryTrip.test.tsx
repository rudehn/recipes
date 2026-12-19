/**
 * The trip on its own: which week the list is, what is marked on it, and what
 * the server has not been told yet.
 */

import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { GroceryStatus } from "./api";
import { HttpError, mockBackend, type MockRequest } from "./test/backend";
import { groceryItem, groceryList, itemPrice, riverside } from "./test/fixtures";
import { useGroceryTrip } from "./useGroceryTrip";

const flour = groceryItem({ key: "flour", name: "flour" });
const salt = groceryItem({ key: "salt", name: "salt", from_pantry: true, pantry_item_id: 7 });

const A = ["2026-07-27", "2026-08-02"] as const;
const B = ["2026-08-03", "2026-08-09"] as const;

const start = (req: MockRequest) => req.searchParams.get("start");

const BASE = {
  "GET /api/pricing/status": { enabled: true, store: riverside },
  "GET /api/grocery-list": groceryList({ items: [flour], in_pantry: [salt] }),
  "GET /api/grocery-list/prices": { pricing: null, lines: [] },
  "GET /api/grocery-list/cheaper": [],
};

const trip = (range: readonly [string, string] = A) =>
  renderHook(([from, to]) => useGroceryTrip(from, to), { initialProps: range });

describe("useGroceryTrip", () => {
  it("never shows one week's list for another, whichever answers last", async () => {
    let answerA = () => {};
    const held = new Promise<void>((go) => (answerA = go));
    mockBackend({
      ...BASE,
      "GET /api/grocery-list": async (req: MockRequest) => {
        if (start(req) === A[0]) await held;
        return groceryList({ items: [groceryItem({ name: start(req)! })] });
      },
    });
    const { result, rerender } = trip(A);
    rerender(B);
    await waitFor(() => expect(result.current.list?.items[0].name).toBe(B[0]));
    await act(async () => answerA());
    expect(result.current.list?.items[0].name).toBe(B[0]);

    rerender(A);
    expect(result.current.list).toBeNull();
  });

  it("does not lay one week's prices over another's list", async () => {
    mockBackend({
      ...BASE,
      "GET /api/grocery-list/prices": async (req: MockRequest) => {
        if (start(req) === B[0]) await new Promise(() => {});
        return { pricing: null, lines: [{ key: "flour", price: itemPrice(), hand_picked: false, issue: null }] };
      },
    });
    const { result, rerender } = trip(A);
    await waitFor(() => expect(result.current.list?.items[0].price).not.toBeNull());
    rerender(B);
    await waitFor(() => expect(result.current.list).not.toBeNull());
    expect(result.current.list?.items[0].price).toBeNull();
    expect(result.current.pricesPending).toBe(true);
  });

  it("keeps a mark the server refused through a reload, and sends it again", async () => {
    let up = false;
    const backend = mockBackend({
      ...BASE,
      "POST /api/grocery-list/mark": () => (up ? null : new HttpError(500, "Database is down")),
    });
    const { result } = trip();
    await waitFor(() => expect(result.current.list).not.toBeNull());

    await act(() => result.current.mark(flour, "have"));
    expect(result.current.unsaved).toBe(1);
    act(() => result.current.reload());
    await waitFor(() => expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(2));
    expect(result.current.list?.items[0].status).toBe("have");

    up = true;
    await act(() => result.current.saveUnsaved());
    expect(result.current.unsaved).toBe(0);
    expect(backend.requestsTo("POST /api/grocery-list/mark").at(-1)!.body).toEqual({
      key: "flour",
      status: "have" satisfies GroceryStatus,
    });
  });

  it("keeps the last of two quick marks, whichever the server answers last", async () => {
    const answers: (() => void)[] = [];
    mockBackend({
      ...BASE,
      "POST /api/grocery-list/mark": () => new Promise((go) => answers.push(() => go(null))),
    });
    const { result } = trip();
    await waitFor(() => expect(result.current.list).not.toBeNull());
    act(() => void result.current.mark(flour, "have"));
    act(() => void result.current.mark(flour, "to_buy"));
    expect(result.current.list?.items[0].status).toBe("to_buy");
    // One at a time, so the server ends on the mark the shopper ended on.
    await waitFor(() => expect(answers).toHaveLength(1));
    await act(async () => answers[0]());
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(result.current.list?.items[0].status).toBe("to_buy");
    await act(async () => answers[1]());
    expect(result.current.list?.items[0].status).toBe("to_buy");
  });

  it("believes a later list over a mark it already knew of, as from another phone", async () => {
    let onServer: GroceryStatus = "to_buy";
    const backend = mockBackend({
      ...BASE,
      "GET /api/grocery-list": () =>
        groceryList({ items: [{ ...flour, status: onServer }] }),
      "POST /api/grocery-list/mark": (req: MockRequest) => {
        onServer = (req.body as { status: GroceryStatus }).status;
        return null;
      },
    });
    const { result } = trip();
    await waitFor(() => expect(result.current.list).not.toBeNull());
    await act(() => result.current.mark(flour, "have"));
    await waitFor(() => expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(2));
    expect(result.current.list?.items[0].status).toBe("have");

    onServer = "to_buy";
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.list?.items[0].status).toBe("to_buy"));
  });

  it("puts a staple out of stock to have it on the list", async () => {
    const backend = mockBackend({ ...BASE, "PUT /api/pantry/7": { id: 7, name: "salt", in_stock: false } });
    const { result } = trip();
    await waitFor(() => expect(result.current.list).not.toBeNull());
    await act(() => result.current.needIt(salt));
    expect(backend.requestsTo("PUT /api/pantry/7")[0].body).toEqual({ in_stock: false });
    await waitFor(() => expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(2));
  });

  it("shows the new week when a mark made on the old one lands late", async () => {
    let land = () => {};
    const backend = mockBackend({
      ...BASE,
      "GET /api/grocery-list": (req: MockRequest) =>
        groceryList({ items: [groceryItem({ key: "flour", name: start(req)! })] }),
      "POST /api/grocery-list/mark": () => new Promise((go) => (land = () => go(null))),
    });
    const { result, rerender } = trip(A);
    await waitFor(() => expect(result.current.list).not.toBeNull());
    act(() => void result.current.mark(flour, "have"));
    await waitFor(() => expect(backend.requestsTo("POST /api/grocery-list/mark")).toHaveLength(1));
    rerender(B);
    await waitFor(() => expect(result.current.list?.items[0].name).toBe(B[0]));

    await act(async () => land());

    await waitFor(() => expect(backend.requestsTo("GET /api/grocery-list")).toHaveLength(3));
    // Asked again for the week on screen, not the one the mark was made on.
    expect(start(backend.requestsTo("GET /api/grocery-list")[2])).toBe(B[0]);
    await waitFor(() => expect(result.current.list?.items[0].name).toBe(B[0]));
  });

  it("sends refused marks again before saying the marks are settled", async () => {
    let up = false;
    mockBackend({
      ...BASE,
      "POST /api/grocery-list/mark": () => (up ? null : new HttpError(500, "Down")),
    });
    const { result } = trip();
    await waitFor(() => expect(result.current.list).not.toBeNull());
    await act(() => result.current.mark(flour, "have"));

    expect(await act(() => result.current.settled())).toBe(false);
    expect(result.current.unsaved).toBe(1);

    up = true;
    expect(await act(() => result.current.settled())).toBe(true);
    expect(result.current.unsaved).toBe(0);
  });

  it("does not save an old mark over one made since, while saving the rest", async () => {
    const oats = groceryItem({ key: "oats", name: "oats" });
    let up = false;
    const held: (() => void)[] = [];
    const backend = mockBackend({
      ...BASE,
      "GET /api/grocery-list": groceryList({ items: [flour, oats] }),
      "POST /api/grocery-list/mark": () =>
        up ? new Promise((go) => held.push(() => go(null))) : new HttpError(500, "Down"),
    });
    const { result } = trip();
    await waitFor(() => expect(result.current.list).not.toBeNull());
    await act(() => result.current.mark(flour, "have"));
    await act(() => result.current.mark(oats, "have"));

    up = true;
    act(() => void result.current.saveUnsaved());
    await waitFor(() => expect(held).toHaveLength(1));
    act(() => void result.current.mark(oats, "to_buy"));
    await act(async () => held[0]());
    await waitFor(() => expect(held).toHaveLength(2));
    await act(async () => held[1]());

    await waitFor(() => expect(result.current.unsaved).toBe(0));
    expect(held).toHaveLength(2);
    expect(backend.requestsTo("POST /api/grocery-list/mark").at(-1)!.body).toEqual({
      key: "oats",
      status: "to_buy",
    });
  });
});
