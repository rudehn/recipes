import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vitest/config";

import { versionIconLinks, versionedIcon } from "./iconUrls";
import { themeManifest, themePage } from "./themeColors";

const resolve = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url));

const PUBLIC_DIR = resolve("./public");
const MANIFEST_SOURCE = resolve("./manifest.source.json");
const MANIFEST_PATH = "manifest.webmanifest";

/**
 * Writes the theme colours into index.html and emits the web manifest, with
 * the icons in both fingerprinted.
 *
 * The manifest deliberately does not live in public/, which Vite copies
 * verbatim: a copied file could not pick the colours up.
 */
function brandMetadata(): Plugin {
  const manifest = () => {
    const source = JSON.parse(readFileSync(MANIFEST_SOURCE, "utf8"));
    return JSON.stringify(
      themeManifest({
        ...source,
        icons: source.icons.map((icon: { src: string }) => ({
          ...icon,
          src: versionedIcon(PUBLIC_DIR, icon.src),
        })),
      }),
      null,
      2,
    );
  };

  return {
    name: "brand-metadata",

    transformIndexHtml(html) {
      return themePage(versionIconLinks(PUBLIC_DIR, html));
    },

    // Dev has no bundle to emit into, so the manifest is served on request.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split("?")[0] !== `/${MANIFEST_PATH}`) return next();
        res.setHeader("Content-Type", "application/manifest+json");
        res.end(manifest());
      });
    },

    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: MANIFEST_PATH,
        source: manifest(),
      });
    },
  };
}

/**
 * The packages each vendor chunk holds, by the name they are installed under.
 *
 * Everything still loads at start - there are no lazy routes - but the app's
 * own code changes far more often than its libraries, so keeping them apart
 * lets a browser keep the libraries cached across a deploy. It also keeps
 * every chunk under Vite's 500 kB warning, which one bundle of everything
 * passed when the design system's components arrived.
 */
const VENDOR_CHUNKS: Record<string, readonly string[]> = {
  react: ["react", "react-dom", "scheduler", "react-router", "react-router-dom", "@remix-run/router"],
  "design-system": [
    "@rudehn/ui",
    "@base-ui/react",
    "@base-ui/utils",
    "@floating-ui",
    "tailwind-merge",
    "clsx",
    "class-variance-authority",
    "lucide-react",
  ],
};

/**
 * The installed package a module belongs to: "react-dom", "@floating-ui/dom".
 * Rollup hands over ids with forward slashes on every platform.
 */
function packageOf(id: string): string | undefined {
  return /\/node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(id)?.[1];
}

function vendorChunk(id: string): string | undefined {
  const name = packageOf(id);
  if (!name) return undefined;
  for (const [chunk, packages] of Object.entries(VENDOR_CHUNKS)) {
    if (packages.some((p) => name === p || name.startsWith(`${p}/`))) return chunk;
  }
  return undefined;
}

export default defineConfig({
  plugins: [react(), tailwindcss(), brandMetadata()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: vendorChunk,
      },
    },
  },
  server: {
    proxy: {
      // In dev the backend runs separately on :8000.
      "/api": "http://localhost:8000",
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    // Spies and stubbed globals (notably fetch) are per-test, so one test
    // cannot leave a mocked backend behind for the next.
    restoreMocks: true,
    unstubGlobals: true,
    // Rendering a page and driving it takes far longer under jsdom than the
    // code being tested ever will, and slower on a shared CI runner than here.
    // A generous ceiling keeps that from reading as a failure; a genuinely
    // hung test still fails, just later.
    testTimeout: 20_000,
    // Node 25 ships a localStorage of its own and warns, in every worker, that
    // it was given no file to keep it in. The tests use jsdom's, so Node's is
    // switched off rather than configured. Accepted by Node 22 and later.
    execArgv: ["--no-experimental-webstorage"],
  },
});
