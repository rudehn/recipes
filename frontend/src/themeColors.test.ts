/**
 * The colours a browser and an operating system draw around the app.
 *
 * Neither reads the stylesheet, so each is handed a literal, written at build
 * time from the design system's background token.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInThisContext } from "node:vm";
import { resolveColor, type Tokens } from "@rudehn/tokens";
import tokens from "@rudehn/tokens/tokens.json" with { type: "json" };
import { THEME_STORAGE_KEY, themeScript } from "@rudehn/ui/theme-script";
import { afterEach, describe, expect, it } from "vitest";

import { themeColorScript, themeManifest, themePage } from "../themeColors";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const background = (theme: "light" | "dark") =>
  resolveColor(tokens as unknown as Tokens, "background", theme);

describe("the colours around the app", () => {
  it("are literals, which is all a manifest or a meta tag can hold", () => {
    expect(background("light")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(background("dark")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(background("light")).not.toBe(background("dark"));
  });

  it("give the manifest the light background, beside what it already said", () => {
    const manifest = themeManifest(JSON.parse(read("manifest.source.json")));
    expect(manifest).toMatchObject({
      short_name: "Rude Food",
      theme_color: background("light"),
      background_color: background("light"),
    });
  });

  it("give the page both, the dark one first: a browser takes the first that matches", () => {
    const page = new DOMParser().parseFromString(themePage(read("index.html")), "text/html");
    const metas = [...page.querySelectorAll<HTMLMetaElement>("meta[name='theme-color']")];
    expect(metas.map((meta) => [meta.getAttribute("media"), meta.content])).toEqual([
      ["(prefers-color-scheme: dark)", background("dark")],
      [null, background("light")],
    ]);
  });

  it("fail the build when the page has lost a tag to write one into", () => {
    expect(() => themePage("<head></head>")).toThrow(/theme-color/);
  });
});

describe("the theme picked in Settings", () => {
  const root = document.documentElement;
  const run = (script: string) => runInThisContext(script);

  afterEach(() => {
    root.removeAttribute("data-theme");
    document.head.innerHTML = "";
  });

  it("is on the page before the app, and before any stylesheet", () => {
    const page = new DOMParser().parseFromString(themePage(read("index.html")), "text/html");
    const script = page.head.querySelector("script");
    expect(script?.textContent).toBe(themeScript + themeColorScript);
    expect(script?.getAttribute("type")).toBeNull();
    expect(script?.previousElementSibling?.getAttribute("name")).toBe("theme-color");
  });

  it("takes the colours around the app with it, and System gives them back", async () => {
    const page = new DOMParser().parseFromString(themePage(read("index.html")), "text/html");
    const metas = [...page.querySelectorAll<HTMLMetaElement>("meta[name='theme-color']")].map(
      (meta) => document.head.appendChild(document.adoptNode(meta)),
    );
    const colours = () => metas.map((meta) => meta.content);
    const [dark, light] = [background("dark"), background("light")];

    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    run(themeScript + themeColorScript);
    expect(root.dataset.theme).toBe("dark");
    expect(colours()).toEqual([dark, dark]);

    root.dataset.theme = "light";
    await Promise.resolve();
    expect(colours()).toEqual([light, light]);

    delete root.dataset.theme;
    await Promise.resolve();
    expect(colours()).toEqual([dark, light]);
  });
});
