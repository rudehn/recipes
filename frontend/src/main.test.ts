/**
 * main.tsx writes the icon stroke width as a literal rather than importing
 * ICON_STROKE: that import pulls all of @rudehn/ui into the bundle until the
 * package tree-shakes. This pins the literal to the design system's value.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ICON_STROKE } from "@rudehn/ui";
import { describe, expect, it } from "vitest";

describe("icon stroke width", () => {
  it("is the design system's, written as a literal in main.tsx to keep the package out of the bundle", () => {
    const main = readFileSync(resolve(process.cwd(), "src/main.tsx"), "utf8");
    const match = /<LucideProvider strokeWidth=\{([\d.]+)\}>/.exec(main);
    expect(match, "main.tsx passes a literal strokeWidth to LucideProvider").not.toBeNull();
    expect(Number(match![1])).toBe(ICON_STROKE);
  });
});
