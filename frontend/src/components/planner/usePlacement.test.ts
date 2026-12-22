/** The life of a placement, from what is chosen to the cell it is put on. */

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { plannedMeal, recipeSummary } from "../../test/fixtures";
import { DRAG_QUIET_MS, type CellRef, type Placing } from "./placing";
import { usePlacement } from "./usePlacement";

const curry: Placing = { kind: "recipe", recipe: recipeSummary({ id: 1, title: "Curry" }) };
const suggested: Placing = { ...curry, suggestion: true };
const MONDAY: CellRef = { date: "2026-07-20", meal: "dinner" };
const TUESDAY: CellRef = { date: "2026-07-21", meal: "dinner" };
const planned: Placing = {
  kind: "meal",
  meal: plannedMeal({ plan_date: MONDAY.date, meal: MONDAY.meal }),
  copy: false,
};

function placement() {
  const put = vi.fn();
  const { result } = renderHook(() => usePlacement(put));
  return { put, now: () => result.current };
}

describe("usePlacement", () => {
  it("makes no cell a target until something is chosen", () => {
    const { now } = placement();
    expect(now().targetFor(MONDAY)).toBeNull();
    expect(now().dropFor(MONDAY)).toBeNull();
  });

  it("puts what was chosen on the cell pressed, once", () => {
    const { put, now } = placement();
    act(() => now().start(curry));
    expect(now().targetFor(MONDAY)?.name).toBe("Place Curry on Mon dinner");
    act(() => now().targetFor(MONDAY)!.onPlace());
    expect(put.mock.calls).toEqual([[MONDAY, curry, false]]);
    expect(now().placing).toBeNull();
  });

  it("says when it is a suggestion that is being placed", () => {
    const { now } = placement();
    act(() => now().start(curry));
    expect(now().suggesting).toBe(false);
    act(() => now().start(suggested));
    expect(now().suggesting).toBe(true);
  });

  it("lets go at Escape, unless something else answered it", () => {
    const { now } = placement();
    const escape = () => new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    act(() => now().start(curry));
    const answered = escape();
    answered.preventDefault();
    act(() => void window.dispatchEvent(answered));
    expect(now().placing).toBe(curry);
    act(() => void window.dispatchEvent(escape()));
    expect(now().placing).toBeNull();
  });

  it("does not offer a meal its own cell", () => {
    const { now } = placement();
    act(() => now().start(planned));
    expect(now().targetFor(MONDAY)).toBeNull();
    expect(now().targetFor(TUESDAY)).not.toBeNull();
    act(() => now().drag(planned));
    expect(now().dropFor(MONDAY)).toBeNull();
    expect(now().dropFor(TUESDAY)).not.toBeNull();
  });

  it("lets go of what was chosen when a drag starts, and passes Alt on at its drop", () => {
    const { put, now } = placement();
    act(() => now().start(curry));
    act(() => now().drag(planned));
    expect(now().placing).toBeNull();
    const drop = now().dropFor(TUESDAY)!;
    expect([drop.effect(false), drop.effect(true)]).toEqual(["move", "copy"]);
    act(() => drop.onDrop(true));
    expect(put.mock.calls).toEqual([[TUESDAY, planned, true]]);
    expect(now().dropFor(TUESDAY)).toBeNull();
  });

  describe("a drag whose end was never heard", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it("ends at the pointer's next move once its own events have stopped", () => {
      const { now } = placement();
      const move = () => act(() => void window.dispatchEvent(new Event("pointermove")));
      act(() => now().drag(curry));
      move();
      expect(now().dropFor(MONDAY)).not.toBeNull();
      vi.advanceTimersByTime(DRAG_QUIET_MS + 1);
      move();
      expect(now().dropFor(MONDAY)).toBeNull();
    });
  });
});
