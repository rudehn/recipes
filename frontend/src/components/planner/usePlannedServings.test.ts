import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PlannedMeal } from "../../api";
import { plannedMeal, recipeSummary } from "../../test/fixtures";
import { NOW } from "../../test/planner";
import { SETTLE_MS, useServingsStepper } from "./usePlannedServings";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

const recipe = recipeSummary({ servings: 4 });
const oneOff = plannedMeal({ entry_id: 3, plan_date: "2026-07-30", recipe });
const repeatDay = (overrides: Partial<PlannedMeal> = {}) =>
  plannedMeal({
    entry_id: null,
    key: "r1-2026-07-30",
    plan_date: "2026-07-30",
    recipe,
    repeat: { id: 1, weekdays: [0, 1, 2, 3, 4, 5, 6], starts_on: "2026-07-20", ends_on: null },
    ...overrides,
  });

function stepper(meal: PlannedMeal, change = vi.fn(async () => true)) {
  const stepOneOff = vi.fn();
  const hook = renderHook(({ meal }) => useServingsStepper(meal, stepOneOff, change), {
    initialProps: { meal },
  });
  const step = (delta: number) => act(() => hook.result.current.step(delta));
  return { ...hook, step, stepOneOff, change };
}

const settle = (ms = SETTLE_MS) => act(() => void vi.advanceTimersByTime(ms));

describe("useServingsStepper", () => {
  it("hands a one-off's taps on to be saved as they come", () => {
    const { result, step, stepOneOff } = stepper(oneOff);

    step(1);

    expect(stepOneOff).toHaveBeenCalledExactlyOnceWith(oneOff, 1);
    expect(result.current.question).toBeNull();
  });

  it("shows a repeated meal's taps at once and asks once they rest", async () => {
    const { result, step, change } = stepper(repeatDay());

    step(1);
    step(1);
    step(1);
    expect(result.current).toMatchObject({ count: 7, overridden: true, question: null });

    settle();
    expect(result.current.question).toMatchObject({ text: "Which days get ×7?", allowFrom: true });
    expect(change).not.toHaveBeenCalled();

    await act(async () => result.current.question!.choose("day"));
    expect(change).toHaveBeenCalledExactlyOnceWith(repeatDay(), { servings: 7 }, "day");
    expect(result.current.question).toBeNull();
    // Still shown, until the week comes back with the meal.
    expect(result.current.count).toBe(7);
  });

  it("gives a saved count way to the meal as it comes back", async () => {
    const { result, step, rerender } = stepper(repeatDay());

    step(1);
    settle();
    await act(async () => result.current.question!.choose("from"));
    expect(result.current.count).toBe(5);

    rerender({ meal: repeatDay({ servings: 5 }) });
    expect(result.current).toMatchObject({ count: 5, overridden: true });
    rerender({ meal: repeatDay({ servings: null }) });
    expect(result.current).toMatchObject({ count: 4, overridden: false });
  });

  it("puts the count back when the save is refused", async () => {
    const { result, step } = stepper(repeatDay(), vi.fn(async () => false));

    step(1);
    settle();
    await act(async () => result.current.question!.choose("day"));

    expect(result.current.count).toBe(4);
  });

  it("puts the count back when the question is cancelled", () => {
    const { result, step, change } = stepper(repeatDay());

    step(1);
    settle();
    act(() => result.current.question!.cancel());

    expect(result.current).toMatchObject({ count: 4, overridden: false, question: null });
    expect(change).not.toHaveBeenCalled();
  });

  it("asks nothing when the taps end where they began", () => {
    const { result, step } = stepper(repeatDay());

    step(1);
    step(-1);
    settle();

    expect(result.current).toMatchObject({ count: 4, question: null });
  });

  it("never steps below one serving", () => {
    const { result, step } = stepper(repeatDay({ servings: 2 }));

    step(-1);
    step(-1);

    expect(result.current.count).toBe(1);
  });

  it("offers only Just this day on a day that has passed", () => {
    const { result, step } = stepper(repeatDay({ plan_date: "2026-07-27" }));

    step(1);
    settle();

    expect(result.current.question!.allowFrom).toBe(false);
  });
});
