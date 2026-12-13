/**
 * Fingerprinted icon URLs, for the build: vite.config.ts writes them into
 * index.html and the web manifest. A module of its own so tests can reach it
 * without loading Vite.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * An icon's URL with a fingerprint of its contents, e.g.
 * `/icons/icon.svg?v=3f2a9c01d4`, for a path under the public directory.
 *
 * The icons live in public/, under fixed names, because the manifest and the
 * home screen need stable paths - but browsers key their icon caches by URL,
 * and keep a tab icon long after the file behind it has changed. Chrome holds
 * favicons in a store of their own that an ordinary reload does not refresh.
 * A fingerprint gives every new drawing a new URL, so it is fetched at once,
 * and leaves the URL alone for as long as the drawing does.
 */
export function versionedIcon(publicDir: string, path: string): string {
  const hash = createHash("sha256")
    .update(readFileSync(join(publicDir, path)))
    .digest("hex");
  return `${path}?v=${hash.slice(0, 10)}`;
}

/** Every `href="/icons/..."` in the page, fingerprinted. */
export function versionIconLinks(publicDir: string, html: string): string {
  return html.replace(
    /(href=")(\/icons\/[^"?]+)(")/g,
    (_, open: string, path: string, close: string) => `${open}${versionedIcon(publicDir, path)}${close}`,
  );
}
