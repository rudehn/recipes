import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useLoadFor } from "./useLoadFor";

/** A load whose answers the test gives, by key. */
function controlled() {
  const asked = new Map<string, { answer: (v: string) => void; fail: (e: Error) => void }>();
  const load = (key: string) =>
    new Promise<string>((answer, fail) => void asked.set(key, { answer, fail }));
  return { asked, load };
}

describe("useLoadFor", () => {
  it("gives neither the last key's answer nor calls the new one settled", async () => {
    const { asked, load } = controlled();
    const seen: { key: string; data: string | null; loading: boolean }[] = [];
    const { result, rerender } = renderHook(
      ({ key }) => {
        const answer = useLoadFor(key, load);
        seen.push({ key, data: answer.data, loading: answer.loading });
        return answer;
      },
      { initialProps: { key: "a" } },
    );
    act(() => asked.get("a")!.answer("A"));
    await waitFor(() => expect(result.current).toMatchObject({ data: "A", loading: false }));

    rerender({ key: "b" });
    // From the very first render with it, before any effect has run.
    const withB = seen.filter((s) => s.key === "b");
    expect(withB.length).toBeGreaterThan(0);
    for (const s of withB) expect(s).toEqual({ key: "b", data: null, loading: true });

    act(() => asked.get("b")!.answer("B"));
    await waitFor(() => expect(result.current).toMatchObject({ data: "B", loading: false }));
  });

  it("does not give the last key's failure, and gives the new key's own", async () => {
    const { asked, load } = controlled();
    const { result, rerender } = renderHook(({ key }) => useLoadFor(key, load), {
      initialProps: { key: "a" },
    });
    act(() => asked.get("a")!.fail(new Error("A is down")));
    await waitFor(() => expect(result.current.error).toBe("A is down"));

    rerender({ key: "b" });
    expect(result.current).toMatchObject({ error: null, loading: true });

    act(() => asked.get("b")!.fail(new Error("B is down")));
    await waitFor(() =>
      expect(result.current).toMatchObject({ error: "B is down", loading: false }),
    );
  });

  it("takes an answer set by hand for its own key, and not from a key left behind", async () => {
    const { asked, load } = controlled();
    const { result, rerender } = renderHook(({ key }) => useLoadFor(key, load), {
      initialProps: { key: "a" },
    });
    act(() => asked.get("a")!.answer("A"));
    await waitFor(() => expect(result.current.data).toBe("A"));
    act(() => result.current.setData((held) => `${held} changed`));
    expect(result.current.data).toBe("A changed");

    const late = result.current.setData;
    rerender({ key: "b" });
    act(() => late("A again"));
    expect(result.current.data).toBeNull();
    act(() => asked.get("b")!.answer("B"));
    await waitFor(() => expect(result.current.data).toBe("B"));
    act(() => late("A again"));
    expect(result.current.data).toBe("B");
  });
});
