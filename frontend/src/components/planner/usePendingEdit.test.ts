import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PlannedMeal } from "../../api";
import { plannedMeal } from "../../test/fixtures";
import { NOW } from "../../test/planner";
import { usePendingEdit, type Edit } from "./usePendingEdit";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

const oneOff = plannedMeal({ entry_id: 3, plan_date: "2026-07-30" });
const repeatDay = (day: string) =>
  plannedMeal({
    entry_id: null,
    key: `r1-${day}`,
    plan_date: day,
    repeat: { id: 1, weekdays: [0, 1, 2, 3, 4, 5, 6], starts_on: "2026-07-20", ends_on: null },
  });

function edit(meal: PlannedMeal, ask = "Which days?"): Edit {
  return { meal, ask, commit: vi.fn(), cancel: vi.fn() };
}

const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("usePendingEdit", () => {
  it("makes a one-off's edit at once, with nothing to ask", () => {
    const { result } = renderHook(() => usePendingEdit());
    const e = edit(oneOff);

    act(() => result.current.propose(e));

    expect(e.commit).toHaveBeenCalledExactlyOnceWith();
    expect(result.current.question).toBeNull();
  });

  it("holds a repeated meal's edit until its question is answered", () => {
    const { result } = renderHook(() => usePendingEdit());
    const e = edit(repeatDay("2026-07-30"), "Which days get ×6?");

    act(() => result.current.propose(e));

    expect(e.commit).not.toHaveBeenCalled();
    expect(result.current.question).toMatchObject({
      text: "Which days get ×6?",
      day: "2026-07-30",
      allowFrom: true,
    });

    act(() => result.current.question!.choose("from"));

    expect(e.commit).toHaveBeenCalledExactlyOnceWith("from");
    expect(e.cancel).not.toHaveBeenCalled();
    expect(result.current.question).toBeNull();
  });

  it("puts a cancelled edit back, unmade", () => {
    const { result } = renderHook(() => usePendingEdit());
    const e = edit(repeatDay("2026-07-30"));

    act(() => result.current.propose(e));
    act(() => result.current.question!.cancel());

    expect(e.cancel).toHaveBeenCalledOnce();
    expect(e.commit).not.toHaveBeenCalled();
    expect(result.current.question).toBeNull();
  });

  it("offers only Just this day on a day that has passed", () => {
    const { result } = renderHook(() => usePendingEdit());

    act(() => result.current.propose(edit(repeatDay("2026-07-28"))));
    expect(result.current.question!.allowFrom).toBe(false);

    // Today has not passed.
    act(() => result.current.propose(edit(repeatDay("2026-07-29"))));
    expect(result.current.question!.allowFrom).toBe(true);
  });

  it("lets a held edit go unasked when another is proposed, or it is withdrawn", () => {
    const { result } = renderHook(() => usePendingEdit());
    const first = edit(repeatDay("2026-07-30"), "Remove it from which days?");
    const second = edit(repeatDay("2026-07-30"), "Which days get these changes?");

    act(() => result.current.propose(first));
    act(() => result.current.propose(second));
    expect(result.current.question!.text).toBe("Which days get these changes?");

    act(() => result.current.withdraw());
    expect(result.current.question).toBeNull();
    for (const e of [first, second]) {
      expect(e.commit).not.toHaveBeenCalled();
      expect(e.cancel).not.toHaveBeenCalled();
    }
  });

  describe("settled", () => {
    it("asks once, after the proposals have rested", () => {
      const { result } = renderHook(() => usePendingEdit());
      const meal = repeatDay("2026-07-30");

      act(() => result.current.propose(edit(meal, "×5"), { settle: 800 }));
      tick(500);
      // A proposal before the last has rested starts the wait again.
      act(() => result.current.propose(edit(meal, "×6"), { settle: 800 }));
      tick(799);
      expect(result.current.question).toBeNull();

      tick(1);
      expect(result.current.question!.text).toBe("×6");
    });

    it("puts a question away while the next proposal rests", () => {
      const { result } = renderHook(() => usePendingEdit());
      const meal = repeatDay("2026-07-30");

      act(() => result.current.propose(edit(meal, "×5"), { settle: 800 }));
      tick(800);
      act(() => result.current.propose(edit(meal, "×6"), { settle: 800 }));
      expect(result.current.question).toBeNull();

      tick(800);
      expect(result.current.question!.text).toBe("×6");
    });

    it("makes a one-off's edit once it has rested", () => {
      const { result } = renderHook(() => usePendingEdit());
      const e = edit(oneOff);

      act(() => result.current.propose(e, { settle: 800 }));
      expect(e.commit).not.toHaveBeenCalled();
      tick(800);
      expect(e.commit).toHaveBeenCalledOnce();
    });

    it("drops an edit still resting when withdrawn, or when the hook goes", () => {
      const { result, unmount } = renderHook(() => usePendingEdit());
      const withdrawn = edit(oneOff);
      const unmounted = edit(oneOff);

      act(() => result.current.propose(withdrawn, { settle: 800 }));
      act(() => result.current.withdraw());
      act(() => result.current.propose(unmounted, { settle: 800 }));
      unmount();
      tick(800);

      expect(withdrawn.commit).not.toHaveBeenCalled();
      expect(unmounted.commit).not.toHaveBeenCalled();
    });
  });
});
