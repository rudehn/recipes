/**
 * Every Alert in the app takes its column's width.
 *
 * The design system caps an Alert at a reading measure, which suits one set
 * on its own. Here each one replaced a banner that spanned its column, above
 * content that still does; capped, it sat as a stub beside a full-width card.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { expect, it } from "vitest";

const root = resolve(process.cwd(), "src");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name) ? [path] : [];
  });
}

/** Each `<Alert ...>` opening tag, up to the `>` outside any `{...}`. */
function alertTags(code: string): string[] {
  const tags: string[] = [];
  for (const match of code.matchAll(/<Alert\b/g)) {
    let depth = 0;
    for (let i = match.index! + 6; i < code.length; i++) {
      if (code[i] === "{") depth++;
      else if (code[i] === "}") depth--;
      else if (code[i] === ">" && depth === 0) {
        tags.push(code.slice(match.index!, i + 1));
        break;
      }
    }
  }
  return tags;
}

it("gives every Alert its column's width", () => {
  const capped = sources(root).flatMap((file) =>
    alertTags(readFileSync(file, "utf8"))
      // A literal class list, or an expression such as cn(..., "max-w-none").
      // Known limit: an expression is read as text, so a conditional with one
      // uncapped branch (a ? "max-w-none" : "") still passes.
      .filter((tag) => !/className=(?:"[^"]*|\{[^}]*"[^"]*)\bmax-w-none\b/.test(tag))
      .map((tag) => `${relative(root, file)}: ${tag.split("\n")[0]}`),
  );
  expect(capped).toEqual([]);
});

it("finds the Alerts it checks", () => {
  const count = sources(root).reduce((n, file) => n + alertTags(readFileSync(file, "utf8")).length, 0);
  expect(count).toBeGreaterThan(20);
});
