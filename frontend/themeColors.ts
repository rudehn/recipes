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
import { themeScript } from "@rudehn/ui/theme-script";

// TypeScript reads the JSON's theme ids as any string, not as the two there are.
const background = (theme: ThemeId) =>
  resolveColor(tokens as unknown as Tokens, "background", theme);

/** The web manifest with its colours. It has no way to say a dark one, so it gets the light. */
export function themeManifest<T extends object>(source: T) {
  return { ...source, theme_color: background("light"), background_color: background("light") };
}

/**
 * Keeps the theme-color tags on the theme picked in Settings. They follow the
 * device by their media, which a pick has to overrule: under Dark both say the
 * dark colour, under Light both the light, and under System each its own again.
 * It watches `data-theme`, so a pick made here, in another tab or on an earlier
 * visit all reach it. Plain ES5, like the design system's script before it.
 */
export const themeColorScript =
  `(function(){var r=document.documentElement,m=document.querySelectorAll('meta[name="theme-color"]'),` +
  `d=m[0].content,l=m[1].content;` +
  `function a(){var t=r.getAttribute("data-theme");m[0].content=t==="light"?l:d;m[1].content=t==="dark"?d:l;}` +
  `a();new MutationObserver(a).observe(r,{attributes:true,attributeFilter:["data-theme"]});})();`;

/**
 * The page with both theme-color tags filled in, and after them the scripts
 * that put the picked theme on it before anything is painted. A missing tag
 * fails the build.
 */
export function themePage(html: string): string {
  const fill = (page: string, tag: string, colour: string) => {
    const open = `<meta name="theme-color"${tag} content="`;
    const start = page.indexOf(open);
    if (start < 0) throw new Error(`index.html has no ${open}..."> for the theme-color to go in.`);
    const from = start + open.length;
    return page.slice(0, from) + colour + page.slice(page.indexOf('"', from));
  };
  const page = fill(
    fill(html, "", background("light")),
    ' media="(prefers-color-scheme: dark)"',
    background("dark"),
  );
  const last = page.lastIndexOf('<meta name="theme-color"');
  const after = page.indexOf(">", last) + 1;
  const scripts = `\n    <script>${themeScript}${themeColorScript}</script>`;
  return page.slice(0, after) + scripts + page.slice(after);
}
