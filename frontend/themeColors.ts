/**
 * The colours drawn around the app by a browser and an operating system, for
 * the build: vite.config.ts writes them into index.html and the web manifest.
 * A module of its own so tests can reach it without loading Vite.
 *
 * Neither reader knows the stylesheet, so each needs a literal. It is resolved
 * from the design system's background token, the ground every page stands on,
 * rather than written out where it could drift.
 */
import { resolveColor, type ThemeId, type Tokens } from "@rudehn/tokens";
import tokens from "@rudehn/tokens/tokens.json" with { type: "json" };

// TypeScript reads the JSON's theme ids as any string, not as the two there are.
const background = (theme: ThemeId) =>
  resolveColor(tokens as unknown as Tokens, "background", theme);

/** The web manifest with its colours. It has no way to say a dark one, so it gets the light. */
export function themeManifest<T extends object>(source: T) {
  return { ...source, theme_color: background("light"), background_color: background("light") };
}

/** The page with both theme-color tags filled in; a missing one fails the build. */
export function themePage(html: string): string {
  const fill = (page: string, tag: string, colour: string) => {
    const open = `<meta name="theme-color"${tag} content="`;
    const start = page.indexOf(open);
    if (start < 0) throw new Error(`index.html has no ${open}..."> for the theme-color to go in.`);
    const from = start + open.length;
    return page.slice(0, from) + colour + page.slice(page.indexOf('"', from));
  };
  return fill(
    fill(html, "", background("light")),
    ' media="(prefers-color-scheme: dark)"',
    background("dark"),
  );
}
