import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useToday } from "./useToday";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 18, 23, 0));
});
afterEach(() => vi.useRealTimers());

describe("useToday", () => {
  it("is today's local date", () => {
    expect(renderHook(() => useToday()).result.current).toBe("2026-12-18");
  });

  it("reads again when the page becomes visible", () => {
    const { result } = renderHook(() => useToday());
    vi.setSystemTime(new Date(2026, 11, 19, 7, 0));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe("2026-12-19");
  });

  it("reads again when the window gets focus", () => {
    const { result } = renderHook(() => useToday());
    vi.setSystemTime(new Date(2026, 11, 19, 7, 0));
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(result.current).toBe("2026-12-19");
  });

  it("rolls over at midnight and again the next midnight", () => {
    const { result } = renderHook(() => useToday());
    act(() => {
      vi.advanceTimersByTime(60 * 60 * 1000 + 1000);
    });
    expect(result.current).toBe("2026-12-19");
    act(() => {
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    });
    expect(result.current).toBe("2026-12-20");
  });

  it("does not render again when the date is unchanged", () => {
    let renders = 0;
    renderHook(() => {
      renders++;
      return useToday();
    });
    const before = renders;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    expect(renders).toBe(before);
  });

  it("removes its listeners and timer on unmount", () => {
    const removeDoc = vi.spyOn(document, "removeEventListener");
    const removeWin = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderHook(() => useToday());
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(removeDoc).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
    expect(removeWin).toHaveBeenCalledWith("focus", expect.any(Function));
  });
});
