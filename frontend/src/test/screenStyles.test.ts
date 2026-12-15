import { describe, expect, it } from "vitest";

import { classNamesIn } from "./screenStyles";

describe("the class names a stylesheet's selectors name", () => {
  it("reads an escaped class name whole, not as the part before its escape", () => {
    expect(classNamesIn(".active\\:translate-y-px {}")).toEqual(["active:translate-y-px"]);
  });

  it("leaves out a class named only to exclude it, which the rule does not draw", () => {
    expect(classNamesIn(".preview-banner a:not(.active\\:translate-y-px) {}")).toEqual(["preview-banner"]);
  });

  it("reads every class in a compound selector, and none from a comment", () => {
    expect(classNamesIn("/* .gone */ .nav a.active, .store-row > .name { margin: 0.5rem; }")).toEqual([
      "nav",
      "active",
      "store-row",
      "name",
    ]);
  });
});
