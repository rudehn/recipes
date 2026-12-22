import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compile } from "@tailwindcss/node";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("app.css", () => {
  it("stands the app on Tailwind with its preflight and the design system, and nothing older", () => {
    const app = read("src/app.css");
    expect(app).toMatch(/^@layer theme, base, components, utilities;/m);
    expect(app).toContain('@import "tailwindcss/theme.css" layer(theme);');
    expect(app).toContain('@import "tailwindcss/preflight.css" layer(base);');
    expect(app).toContain('@import "tailwindcss/utilities.css" layer(utilities);');
    expect(app).toContain('@import "@rudehn/tokens/theme.css";');
    expect(app).toContain('@import "@rudehn/ui/styles.css";');
    expect(app).not.toMatch(/legacy/);
    expect(existsSync(resolve(process.cwd(), "src/styles.css"))).toBe(false);
  });

  it("names the page's measures as container sizes, the planner's the wider", async () => {
    const compiler = await compile(read("src/app.css"), {
      base: resolve(process.cwd(), "src"),
      onDependency: () => {},
    });
    const out = compiler.build(["max-w-page", "max-w-planner"]);
    expect(out).toMatch(/\.max-w-page\s*\{\s*max-width: var\(--container-page\)/);
    expect(out).toMatch(/\.max-w-planner\s*\{\s*max-width: var\(--container-planner\)/);
  });
});
