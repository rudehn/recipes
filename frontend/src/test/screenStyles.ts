/**
 * Checks for a screen moving off the old stylesheet onto Tailwind.
 *
 * A screen is moved when nothing it renders is still drawn by `styles.css`,
 * and, with preflight off, when no paragraph or list it writes is left with
 * the browser's own margins.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect } from "vitest";

/**
 * The distinct class names `css`'s selectors name, in order, comments
 * stripped. An escaped character is part of its name
 * (`.active\:translate-y-px` names `active:translate-y-px`, not `active`).
 * A class named only inside `:not(...)` is left out: the rule excludes it
 * rather than drawing it.
 */
export function classNamesIn(css: string): string[] {
  const named = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/:not\([^()]*\)/g, "");
  const names = [...named.matchAll(/\.(-?(?:[_a-zA-Z]|\\.)(?:[\w-]|\\.)*)/g)];
  return [...new Set(names.map((m) => m[1].replace(/\\(.)/g, "$1")))];
}

/**
 * Every class a selector in `styles.css` names, comments stripped, as in
 * `appCss.test.ts`. The section keyed on design-system markup is left out:
 * its keys are classes the design system's components render on purpose.
 */
function oldClassNames(): Set<string> {
  const sheet = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
  const header = "/* ---------- Design-system markup beside the old element rules ---------- */";
  const start = sheet.indexOf(header);
  const end = sheet.indexOf("/* ---------- ", start + header.length);
  if (start < 0 || end < 0) throw new Error("styles.css has lost its design-system markup section");
  return new Set(classNamesIn(sheet.slice(0, start) + sheet.slice(end)));
}

const OLD = oldClassNames();

/**
 * The sorted, distinct classes on `root`'s descendants that the old
 * stylesheet still draws. `root` itself is left out: it is the shell's
 * `main`, or a card whose own frame is the design system's.
 */
export function oldClassesIn(root: Element): string[] {
  const found = new Set<string>();
  for (const el of root.querySelectorAll("[class]")) {
    for (const name of el.classList) if (OLD.has(name)) found.add(name);
  }
  return [...found].sort();
}

/**
 * Every paragraph and list under `root` sets its own box, since preflight is
 * not there to take the browser's margins and list padding off. A paragraph
 * the bridge rule in `styles.css` already zeroes (a design-system
 * description, hint or error) passes as it is.
 */
export function expectNoBrowserMargins(root: Element): void {
  for (const p of root.querySelectorAll("p")) {
    if (p.matches("p.text-muted-foreground, p.text-destructive-text")) continue;
    expect(p, `<p> "${p.textContent}"`).toHaveClass("m-0");
  }
  for (const list of root.querySelectorAll("ul, ol")) {
    expect(list, `<${list.localName}> "${list.getAttribute("aria-label") ?? ""}"`).toHaveClass("m-0", "p-0", "list-none");
  }
}
