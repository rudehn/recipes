import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useKeepFresh } from "./useKeepFresh";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const TODAY = "2026-12-18";

/** The page shown or hidden, without the event a browser sends with it. */
const setVisible = (visible: boolean) =>
  Object.defineProperty(document, "visibilityState", {
    value: visible ? "visible" : "hidden",
    configurable: true,
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 18, 12, 0));
});
afterEach(() => {
  setVisible(true);
  vi.useRealTimers();
});

const shown = () => act(() => void document.dispatchEvent(new Event("visibilitychange")));
const focused = () => act(() => void window.dispatchEvent(new Event("focus")));
const online = () => act(() => void window.dispatchEvent(new Event("online")));
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

const answered = () => ({ data: "an answer" as string | null, error: null, reload: vi.fn() });
const failed = () => ({ data: null, error: "Down", reload: vi.fn() });
const failedRefresh = () => ({ data: "the last answer", error: "Down", reload: vi.fn() });

type Loads = Parameters<typeof useKeepFresh>[1];
const keepFresh = (loads: Loads, today = TODAY) =>
  renderHook((props) => useKeepFresh(props.today, props.loads), {
    initialProps: { today, loads },
  });

describe("useKeepFresh", () => {
  it.each([
    ["shown", "focused", shown, focused],
    ["focused", "shown", focused, shown],
  ])("asks for everything once when %s then %s, over a minute on", (_a, _b, first, second) => {
    const loads = [answered(), failed(), failedRefresh()];
    keepFresh(loads);
    pass(MINUTE + SECOND);
    first();
    second();
    for (const load of loads) expect(load.reload).toHaveBeenCalledTimes(1);
  });

  it("asks nothing again within a minute of the last ask", () => {
    const load = answered();
    keepFresh([load]);
    pass(59 * SECOND);
    shown();
    focused();
    expect(load.reload).not.toHaveBeenCalled();

    pass(2 * SECOND);
    focused();
    pass(59 * SECOND);
    focused();
    expect(load.reload).toHaveBeenCalledTimes(1);
  });

  it("asks every five minutes while the page is visible, and not while it is hidden", () => {
    const load = answered();
    keepFresh([load]);
    pass(5 * MINUTE);
    expect(load.reload).toHaveBeenCalledTimes(1);
    pass(5 * MINUTE);
    expect(load.reload).toHaveBeenCalledTimes(2);

    setVisible(false);
    shown();
    pass(20 * MINUTE);
    expect(load.reload).toHaveBeenCalledTimes(2);

    setVisible(true);
    shown();
    expect(load.reload).toHaveBeenCalledTimes(3);
    pass(5 * MINUTE);
    expect(load.reload).toHaveBeenCalledTimes(4);
  });

  it("counts the five minutes from the last ask", () => {
    const load = answered();
    keepFresh([load]);
    pass(4 * MINUTE);
    focused();
    pass(4 * MINUTE);
    expect(load.reload).toHaveBeenCalledTimes(1);
    pass(MINUTE);
    expect(load.reload).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["shown", shown],
    ["back online", online],
  ])("tries what failed again as soon as the page is %s", (_, back) => {
    const [good, bad, stale] = [answered(), failed(), failedRefresh()];
    keepFresh([good, bad, stale]);
    pass(10 * SECOND);
    back();
    expect(bad.reload).toHaveBeenCalledTimes(1);
    // A wake can beat the network by more than the retries cover, and what is up is hours old.
    expect(stale.reload).toHaveBeenCalledTimes(1);
    expect(good.reload).not.toHaveBeenCalled();
  });

  it("still asks after the device's clock is set back", () => {
    const load = answered();
    keepFresh([load]);
    vi.setSystemTime(new Date(2026, 11, 18, 9, 0));
    focused();
    expect(load.reload).toHaveBeenCalledTimes(1);
  });

  it("leaves a new day to the loads, which ask for it themselves", () => {
    const load = answered();
    const { rerender } = keepFresh([load, failed()]);
    vi.setSystemTime(new Date(2026, 11, 19, 7, 0));
    const bad = failed();
    rerender({ today: TODAY, loads: [load, bad] });
    shown();
    focused();
    rerender({ today: "2026-12-19", loads: [load, bad] });
    focused();
    expect(load.reload).not.toHaveBeenCalled();
    expect(bad.reload).not.toHaveBeenCalled();

    // The new day's loads were an ask, so the next is five minutes after them.
    pass(5 * MINUTE);
    expect(load.reload).toHaveBeenCalledTimes(1);
  });

  it("asks through the loads of the latest render", () => {
    const [old, now] = [answered(), answered()];
    const { rerender } = keepFresh([old]);
    rerender({ today: TODAY, loads: [now] });
    pass(5 * MINUTE);
    expect(old.reload).not.toHaveBeenCalled();
    expect(now.reload).toHaveBeenCalledTimes(1);
  });

  it("leaves no timer or listener behind", () => {
    const load = answered();
    const { unmount } = keepFresh([load, failed()]);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    vi.setSystemTime(new Date(2026, 11, 18, 13, 0));
    shown();
    focused();
    online();
    expect(load.reload).not.toHaveBeenCalled();
  });
});
