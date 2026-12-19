// @vitest-environment node
/**
 * The build's own plugin, taken from vite.config.ts, writes the theme colours.
 *
 * themeColors.test.ts covers the helpers; this fails if the config stops
 * calling them, so index.html or the manifest would ship without the colours.
 * A file of its own, in the node environment: importing the config loads
 * esbuild, which jsdom's TextEncoder breaks.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolveColor, type Tokens } from "@rudehn/tokens";
import tokens from "@rudehn/tokens/tokens.json" with { type: "json" };
import { describe, expect, it } from "vitest";

import config from "../vite.config";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const background = (theme: "light" | "dark") =>
  resolveColor(tokens as unknown as Tokens, "background", theme);

type Hooks = {
  name: string;
  transformIndexHtml: (html: string) => string;
  generateBundle: (this: { emitFile: (file: unknown) => void }) => void;
};

const found = (config.plugins ?? [])
  .flat()
  .find((p) => !!p && typeof p === "object" && "name" in p && p.name === "brand-metadata");
const plugin = found as unknown as Hooks | undefined;

describe("the Vite config's brand-metadata plugin", () => {
  it("is in the config", () => {
    expect(plugin).toBeDefined();
  });

  it("fills both theme-color tags of index.html, the dark one first", () => {
    const html = plugin!.transformIndexHtml(read("index.html"));
    const tags = [...html.matchAll(/<meta name="theme-color"([^>]*) content="([^"]*)"/g)];
    expect(tags.map((tag) => [tag[1].trim(), tag[2]])).toEqual([
      ['media="(prefers-color-scheme: dark)"', background("dark")],
      ["", background("light")],
    ]);
  });

  it("emits the manifest with the light colours", () => {
    const emitted: { fileName: string; source: string }[] = [];
    plugin!.generateBundle.call({ emitFile: (file) => emitted.push(file as never) });
    expect(emitted.map((file) => file.fileName)).toEqual(["manifest.webmanifest"]);
    expect(JSON.parse(emitted[0].source)).toMatchObject({
      short_name: "Rude Food",
      theme_color: background("light"),
      background_color: background("light"),
    });
  });
});
