import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compile } from "@tailwindcss/node";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("app.css", () => {
  it("puts the old stylesheet in a layer under the utilities, with no preflight", () => {
    const app = read("src/app.css");
    expect(app).toMatch(/^@layer theme, base, legacy, components, utilities;/m);
    expect(app).toContain('@import "tailwindcss/theme.css" layer(theme);');
    expect(app).toContain('@import "tailwindcss/utilities.css" layer(utilities);');
    expect(app).toContain('@import "@rudehn/tokens/theme.css";');
    expect(app).toContain('@import "@rudehn/ui/styles.css";');
    expect(app).toContain('@import "./styles.css" layer(legacy);');
    expect(app).not.toMatch(/@import "tailwindcss";|preflight/);
  });
});

describe("the old stylesheet beside Tailwind", () => {
  it("paints the page's canvas itself, since the design system sets a background on html", () => {
    expect(read("src/styles.css")).toMatch(/\nhtml\s*\{\s*background:\s*var\(--legacy-bg\);\s*\}/);
  });

  it("uses no class name that Tailwind would also generate a utility for", async () => {
    // Comments are stripped from both sides: prose such as "tailwindcss.com" is not a class.
    const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
    // Except in the section that keys on design-system markup, whose keys are
    // the design system's own utility classes on purpose (tracking-tight).
    const header = "/* ---------- Design-system markup beside the old element rules ---------- */";
    const sheet = read("src/styles.css");
    const start = sheet.indexOf(header);
    const end = sheet.indexOf("/* ---------- ", start + header.length);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const ours = sheet.slice(0, start) + sheet.slice(end);
    const names = [...new Set([...stripComments(ours).matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]))];
    const compiler = await compile(
      '@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/utilities.css" layer(utilities);\n@import "@rudehn/tokens/theme.css";',
      { base: process.cwd(), onDependency: () => {} },
    );
    const out = stripComments(compiler.build(names));
    const escape = (name: string) => name.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");
    expect(names.filter((name) => new RegExp(`\\.${escape(name)}(?![\\w-])`).test(out))).toEqual([]);
  });
});
