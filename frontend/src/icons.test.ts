/**
 * The icons' URLs carry a fingerprint of the file behind them.
 *
 * Browsers key their icon caches by URL and keep a tab icon long after the
 * drawing has changed, so a new icon under the old URL went on showing the
 * old one. These pin down that the URL moves with the file and only with it.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ICON_STROKE } from "@rudehn/ui";
import { describe, expect, it } from "vitest";

import { versionIconLinks, versionedIcon as versioned } from "../iconUrls";

const PUBLIC_DIR = resolve(process.cwd(), "public");
const versionedIcon = (path: string) => versioned(PUBLIC_DIR, path);

describe("icon URLs", () => {
  it("fingerprints an icon with a hash of its contents", () => {
    expect(versionedIcon("/icons/icon.svg")).toMatch(/^\/icons\/icon\.svg\?v=[0-9a-f]{10}$/);
  });

  it("gives different drawings different URLs", () => {
    expect(versionedIcon("/icons/icon-192.png").split("?")[1]).not.toBe(
      versionedIcon("/icons/icon-512.png").split("?")[1],
    );
  });

  it("fingerprints every icon link in the page and nothing else", () => {
    const page = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    const out = versionIconLinks(PUBLIC_DIR, page);

    const links = [...out.matchAll(/href="(\/icons\/[^"]+)"/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link).toMatch(/\?v=[0-9a-f]{10}$/);
    expect(out).toContain('src="/src/main.tsx"');
  });

  it("fails loudly for an icon that does not exist", () => {
    expect(() => versionedIcon("/icons/missing.png")).toThrow();
  });
});

describe("icon stroke width", () => {
  it("is the design system's, written as a literal in main.tsx to keep the package out of the bundle", () => {
    const main = readFileSync(resolve(process.cwd(), "src/main.tsx"), "utf8");
    const match = /<LucideProvider strokeWidth=\{([\d.]+)\}>/.exec(main);
    expect(match, "main.tsx passes a literal strokeWidth to LucideProvider").not.toBeNull();
    expect(Number(match![1])).toBe(ICON_STROKE);
  });
});
