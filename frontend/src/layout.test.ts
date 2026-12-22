/**
 * The guard on the one duplication the token layer cannot absorb.
 *
 * A media query cannot read a custom property, so the widths in layout.ts are
 * written out in app.css as well. Nothing makes them agree; these tests make
 * them disagree loudly, which is the same bargain vite.config.ts already
 * strikes for the theme colour.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compile } from "@tailwindcss/node";
import { describe, expect, it } from "vitest";

import { PHONE, WEEK_GRID, below } from "./layout";

// From the project root: vitest runs there, and import.meta.url is not a file
// URL under the jsdom environment these tests share with the page tests.
const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const appCss = read("src/app.css");

/** A container size app.css's theme declares, in px at the root's 16px. */
function container(name: string): number {
  const match = new RegExp(`--container-${name}:\\s*([\\d.]+)rem`).exec(appCss);
  if (!match) throw new Error(`app.css declares no --container-${name}`);
  return Number(match[1]) * 16;
}

describe("layout", () => {
  it("names every width the stylesheet changes shape at", () => {
    const inAppCss = [...appCss.matchAll(/\(max-width:\s*(\d+)px\)/g)].map((m) => Number(m[1]));
    expect(inAppCss.length).toBeGreaterThan(0);
    for (const width of inAppCss) {
      expect([PHONE, WEEK_GRID]).toContain(width);
    }
  });

  it("gives screens a phone: variant at the width layout.ts names", async () => {
    const compiler = await compile(appCss, {
      base: resolve(process.cwd(), "src"),
      onDependency: () => {},
    });
    const out = compiler.build(["phone:flex-col"]);
    const query = below(PHONE).replace(/[()]/g, "\\$&");
    expect(out).toMatch(new RegExp(`@media ${query}\\s*\\{\\s*\\.phone\\\\:flex-col\\s*\\{`));
  });

  it("names the recipe header's wide shape once, as a container size", async () => {
    // Where the column beside the photo holds the actions in one row and the
    // cards in two readable halves: measured on the header, not the window.
    const compiler = await compile(appCss, {
      base: resolve(process.cwd(), "src"),
      onDependency: () => {},
    });
    const out = compiler.build(["@wide-header:flex"]);
    expect(out).toMatch(/@container \(width >= 54rem\)\s*\{\s*\.\\@wide-header\\:flex\s*\{/);
  });

  it("builds the query the stylesheet is written in", () => {
    expect(appCss).toContain(`@media ${below(PHONE)}`);
  });

  it("gives the planner the width of its week, and more room than any other page", () => {
    expect(container("planner")).toBeGreaterThan(container("page"));
    expect(container("planner")).toBeGreaterThan(WEEK_GRID);
  });

  it("gives a page the board's 1120px of content between its 24px gutters", () => {
    expect(appCss).toMatch(/--page-gutter-left:\s*--spacing\(6\);/);
    expect(container("page") - 2 * 24).toBe(1120);
  });

  it("puts the phone below the width the week grid needs", () => {
    expect(PHONE).toBeLessThan(WEEK_GRID);
  });
});
