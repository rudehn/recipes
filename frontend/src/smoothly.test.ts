import { describe, expect, it, vi } from "vitest";

import { smoothly } from "./smoothly";

const device = (reduced: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduced && query === "(prefers-reduced-motion: reduce)",
  }));

describe("smoothly", () => {
  it("scrolls smoothly where motion is fine", () => {
    device(false);
    expect(smoothly()).toBe("smooth");
  });

  it("goes straight there on a device set to reduce motion", () => {
    device(true);
    expect(smoothly()).toBe("auto");
  });
});
