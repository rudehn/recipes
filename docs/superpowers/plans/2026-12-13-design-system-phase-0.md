# Recipes design system Phase 0 (groundwork) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recipes loads the published design system (tokens, Tailwind v4, `@rudehn/ui`, the lint rule) alongside its old stylesheet, with every screen looking exactly as it does today.

**Architecture:** The old stylesheet's variables are renamed to `--legacy-*` so no name can collide with the design system's.
A new `src/app.css` declares the cascade layers `theme, base, legacy, components, utilities`, loads Tailwind's theme and utilities (no preflight), the fonts, `@rudehn/tokens/theme.css` and `@rudehn/ui/styles.css`, and imports the old stylesheet into the `legacy` layer, so the design system's utility classes win over old element rules from Phase 1 on while old screens keep their exact look.
The private packages install through a project `.npmrc` that reads `GITHUB_TOKEN`, supplied locally from the shell, in CI from the workflow token, and in Docker as a BuildKit secret.

**Tech Stack:** React 18.3, Vite 7, npm, Vitest, Tailwind CSS 4.3 via `@tailwindcss/vite`, `@rudehn/tokens` 0.2.0, `@rudehn/ui` 0.2.0, `@rudehn/eslint-plugin` 0.1.0, GitHub Actions, Docker BuildKit.

**Spec:** `docs/superpowers/specs/2026-12-13-design-system-migration-design.md` (section "Phase 0: groundwork").
Facts gathered for this plan (file:line references into both repos): `.superpowers/design-system-inventory.md` in this worktree (git-ignored).

**Scope:** Phase 0 only.
Phase 1 (shared controls) gets its own plan once the design-system gaps listed under "After this plan" are released.

## Global Constraints

- Recipes frontend: React 18.3, Vite 7, react-router 6, npm (`package-lock.json`), Vitest + Testing Library; CI and Docker on Node 24.
- Moves to Tailwind v4 via `@tailwindcss/vite`, set up as the design-system README says, except that preflight stays off until the last phase.
- Recipes only ever installs published versions (`@rudehn/tokens@0.2.0`, `@rudehn/ui@0.2.0`, `@rudehn/eslint-plugin@0.1.0`), never a local link.
- Packages are private on GitHub Packages: the token comes from the environment as `GITHUB_TOKEN`; in Docker it comes in as a BuildKit secret mount, never as a build arg or layer content.
- Done when: the app looks identical, all tests pass, lint (`eslint` and `check-tokens.mjs`) passes, the typecheck and build pass, and the Docker image builds in CI.
- Every old stylesheet variable is renamed with a `--legacy-` prefix, mechanically.
- Phone behaviour pinned by `src/styles.test.ts` and `src/layout.test.ts` survives; those tests change only where a variable's name changed.
- Work on branch `design-system-migration`, merged by pull request; pushing and opening the pull request wait for the owner's go-ahead.
- Markdown: one sentence per line, no em dash characters; commit messages carry no AI co-author line.

## Review Focus

- A short page or a phone's overscroll shows the canvas, not the body: it must stay the old cream (light) and the old dark ground, not the design system's background, which `@rudehn/tokens` sets on `html`.
  Pinned by Task 3's html background test and checked in Task 5.
- Dark mode on every route must match today, including native form controls and scrollbars (`color-scheme`), since the rename touches the dark block too.
  Checked in Task 5's dark screenshots.
- An old class name that is also a Tailwind utility name (for example `hidden`, `truncate`, `container`) would get Tailwind's rule on top of the old one, because `@rudehn/ui/styles.css` scans the package's built components and Tailwind scans the app's own sources.
  Pinned by Task 3's collision test.
- The token must never land in an image: not in any layer, not in `docker history`, not in the copied `.npmrc` (which holds only the `${GITHUB_TOKEN}` placeholder).
  Checked in Task 2's Docker verification.
- Touch screens still get 16px form-control text (iOS zoom), now from both the old rule and the design system's touch rule.
  Pinned by the existing `src/styles.test.ts` "form controls on a touch screen" tests, which must still pass after the rename.

## Owner prerequisites (before Task 2)

Task 2 cannot finish without these; the controller asks the owner for them when Task 2 starts.

1. Give the recipes repo's Actions read access to the three packages: on GitHub, for each of `@rudehn/tokens`, `@rudehn/ui` and `@rudehn/eslint-plugin`, open Package settings, "Manage Actions access", add repository `rudehn/recipes` with role Read.
2. A local token with `read:packages`: run `gh auth refresh -s read:packages`, then `export GITHUB_TOKEN=$(gh auth token)` in the shell that runs npm (or keep a classic token with `repo` and `read:packages` in the shell profile).

---

### Task 1: Rename the old stylesheet's variables to `--legacy-`

**Files:**
- Modify: `frontend/src/styles.css` (every custom property declaration and `var()` reference)
- Modify: `frontend/vite.config.ts:29-57` (the `--bg` regexes in `themeColor()` and `darkThemeColor()`)
- Modify: `frontend/index.html:10-12` (the comment naming `--bg`)
- Modify: `frontend/src/styles.test.ts`, `frontend/src/layout.test.ts`, `frontend/src/pages/StyleguidePage.test.tsx:14-16` (name references only)
- Test: `frontend/src/styles.test.ts`

**Interfaces:**
- Produces: every old variable is `--legacy-<old name>` (for example `--legacy-bg`, `--legacy-space-16`, `--legacy-tabbar`); Task 3 uses `--legacy-bg`.

- [ ] **Step 1: Write the failing test** in `frontend/src/styles.test.ts`, using the file's existing `css` string:

```ts
describe("the old stylesheet's custom properties", () => {
  it("are all named --legacy-, so none can collide with the design system's", () => {
    const declared = [...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);
    const used = [...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);
    expect([...declared, ...used].filter((name) => !name.startsWith("--legacy-"))).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `cd frontend && npx vitest run src/styles.test.ts -t "legacy"`
Expected: FAIL, listing the current names (`--bg`, `--surface`, ...).

- [ ] **Step 3: Record the built CSS before the rename**

Run: `cd frontend && npm run build && cp dist/assets/*.css /private/tmp/legacy-before.css` (use the session scratchpad path in place of `/private/tmp`).

- [ ] **Step 4: Rename mechanically**

With a one-off script (not committed), rewrite in `styles.css` every `--name` in a declaration (`--name:`) and in a `var(--name` reference to `--legacy-name`, for all 92 names.
Update the name strings the tests, `vite.config.ts` and the `index.html` comment use.
The Styleguide page builds `var(name)` from parsed names, so it needs no change; its test expects `--legacy-accent`, `--legacy-space-16`, `--legacy-danger-soft`.

- [ ] **Step 5: Run the tests and the checks**

Run: `cd frontend && npx vitest run && npm run lint && npm run build`
Expected: every test passes (974 before this task, plus the new one), `check-tokens: ok`, build succeeds.

- [ ] **Step 6: Prove the rename changed no value**

Run: `sed 's/--legacy-/--/g' dist/assets/*.css | diff - /private/tmp/legacy-before.css` (scratchpad paths).
Expected: no output.
Put the command and its empty output in the report.

- [ ] **Step 7: Commit**

```bash
git add frontend
git commit -m "Rename the old stylesheet's variables to --legacy-"
```

### Task 2: Install the design system from GitHub Packages, locally, in CI and in Docker

**Files:**
- Create: `frontend/.npmrc`
- Modify: `frontend/package.json`, `frontend/package-lock.json`
- Modify: `frontend/Dockerfile`
- Modify: `compose.dev.yaml` (service `frontend`, top-level `secrets`)
- Modify: `.github/workflows/build-images.yml` (jobs `test` and `build`, a new job `frontend-image`)
- Modify: `README.md` ("Local development")

**Interfaces:**
- Produces: the packages below are installed; later tasks import them.

- [ ] **Step 1: Create `frontend/.npmrc`**

```ini
@rudehn:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

npm reads the token only to install; `npm run` works without it (verified with npm 11), so the Docker build needs it for `npm ci` only.

- [ ] **Step 2: Check access**

With both owner prerequisites done, run `npm view @rudehn/ui@0.2.0 version` in `frontend`.
Expected: `0.2.0` (a 401 means the local token lacks `read:packages`).

- [ ] **Step 3: Install**

Run, in `frontend`:
`npm install @rudehn/ui@0.2.0 @rudehn/tokens@0.2.0 lucide-react @fontsource-variable/ibm-plex-sans @fontsource/ibm-plex-mono`
`npm install -D @rudehn/eslint-plugin@0.1.0 tailwindcss@~4.3.5 @tailwindcss/vite@~4.3.5 @tailwindcss/node@~4.3.5`
Expected: `package-lock.json` resolves `@rudehn/*` from `https://npm.pkg.github.com`; `npx vitest run` still passes.

- [ ] **Step 4: Docker build with a secret mount**

In `frontend/Dockerfile`: add `# syntax=docker/dockerfile:1` as the first line, copy `.npmrc` with the package files, and install with the secret exposed as an environment variable for that one step:

```dockerfile
COPY package.json package-lock.json .npmrc ./
RUN --mount=type=secret,id=github_token,env=GITHUB_TOKEN npm ci
```

In `compose.dev.yaml`, give service `frontend` `build: { context: ./frontend, secrets: [github_token] }` and a top-level `secrets: { github_token: { environment: GITHUB_TOKEN } }`.

- [ ] **Step 5: Verify the Docker build keeps the token out of the image**

Run: `docker build --secret id=github_token,env=GITHUB_TOKEN -t recipes-frontend-check frontend` and expect success.
Run: `docker build --secret id=github_token,env=GITHUB_TOKEN --target build -t recipes-frontend-build frontend`, then:
`docker history --no-trunc recipes-frontend-build | grep -c "$GITHUB_TOKEN"` expects `0`;
`docker run --rm recipes-frontend-build cat /app/.npmrc` shows the literal `${GITHUB_TOKEN}` placeholder;
`docker run --rm recipes-frontend-build sh -c 'grep -rl "$0" / 2>/dev/null | head -1' "$GITHUB_TOKEN"` prints nothing.
Run `docker compose -f compose.dev.yaml build frontend` with `GITHUB_TOKEN` exported and expect success.
Remove both check images afterwards.

- [ ] **Step 6: CI**

In `.github/workflows/build-images.yml`:
- job `test`: `permissions: { contents: read, packages: read }`, and `env: GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}` on the "Install frontend dependencies" step.
- job `build`: its `packages: write` permission already allows reading the packages; pass the token to `docker/build-push-action` with `secrets: github_token=${{ secrets.GITHUB_TOKEN }}`.
- new job `frontend-image`, `if: github.event_name == 'pull_request'`, `permissions: { contents: read, packages: read }`: checkout, `docker/setup-buildx-action`, then `docker/build-push-action` with `context: frontend`, `push: false`, the same `secrets:` line and the GHA cache, so a pull request proves the image builds.
Keep the actions at the versions the file already uses.

- [ ] **Step 7: README**

Under "Local development", before the `npm install` line, add that the frontend installs private `@rudehn/*` packages from GitHub Packages and needs `GITHUB_TOKEN` with `read:packages` in the shell (`gh auth refresh -s read:packages` then `export GITHUB_TOKEN=$(gh auth token)`), and that `docker compose -f compose.dev.yaml build` reads the same variable.
One sentence per line.

- [ ] **Step 8: Verify and commit**

Run: `cd frontend && npx vitest run && npm run lint && npm run build`
Expected: all pass, unchanged counts.

```bash
git add frontend/.npmrc frontend/package.json frontend/package-lock.json frontend/Dockerfile compose.dev.yaml .github/workflows/build-images.yml README.md
git commit -m "Install the design system packages from GitHub Packages"
```

### Task 3: Load Tailwind, the theme and the components, with the old stylesheet in a lower layer

**Files:**
- Create: `frontend/src/app.css`
- Modify: `frontend/src/main.tsx` (import `./app.css` instead of `./styles.css`; wrap the app in `LucideProvider`)
- Modify: `frontend/vite.config.ts` (add `tailwindcss()` to `plugins`)
- Modify: `frontend/src/styles.css` (one `html` background rule; renames of any colliding classes)
- Modify: TSX and test files that use a renamed class
- Test: `frontend/src/appCss.test.ts`

**Interfaces:**
- Consumes: `--legacy-bg` (Task 1); the packages (Task 2).
- Produces: the layer order `theme, base, legacy, components, utilities`; Phase 1 adds design-system components and Tailwind classes on top of it.

- [ ] **Step 1: Write the failing tests** in `frontend/src/appCss.test.ts`

```ts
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
    const names = [...new Set([...read("src/styles.css").matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]))];
    const compiler = await compile(
      '@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/utilities.css" layer(utilities);\n@import "@rudehn/tokens/theme.css";',
      { base: process.cwd(), onDependency: () => {} },
    );
    const out = compiler.build(names);
    const escape = (name: string) => name.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");
    expect(names.filter((name) => new RegExp(`\\.${escape(name)}(?![\\w-])`).test(out))).toEqual([]);
  });
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/appCss.test.ts`
Expected: the first two fail (no `app.css`, no `html` rule); the third fails listing every colliding old class, or passes if there are none (record which).

- [ ] **Step 3: Write `frontend/src/app.css`**

```css
@layer theme, base, legacy, components, utilities;
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities);
@import "@fontsource-variable/ibm-plex-sans";
@import "@fontsource/ibm-plex-mono/400.css";
@import "@rudehn/tokens/theme.css";
@import "@rudehn/ui/styles.css";
@import "./styles.css" layer(legacy);
```

`@rudehn/tokens/theme.css` stays unlayered (its variables must beat Tailwind's layered defaults).
`legacy` sits after `base`, so the old rules beat the design system's `html` defaults, and before `utilities`, so from Phase 1 the components' utility classes beat old element rules such as `button { border: none }`.

- [ ] **Step 4: Wire it up**

Add `tailwindcss()` (from `@tailwindcss/vite`) to the `plugins` array in `vite.config.ts`, before `brandMetadata()`.
In `main.tsx`, import `./app.css` in place of `./styles.css`, and wrap `<BrowserRouter>` in `<LucideProvider strokeWidth={ICON_STROKE}>` (`LucideProvider` from `lucide-react`, `ICON_STROKE` from `@rudehn/ui`).
Add `html { background: var(--legacy-bg); }` to `styles.css` beside the `body` rule, with a comment: the design system sets a background on `html`, which stops the body's background reaching the canvas, so the old sheet paints it until the app shell moves.

- [ ] **Step 5: Rename colliding classes**

For each name the collision test lists, rename the class in `styles.css` and everywhere it is used (TSX `className`, tests) to a name that says what it is and is not a utility; re-run the test until it passes.

- [ ] **Step 6: Run everything**

Run: `cd frontend && npx vitest run && npm run lint && npm run build`
Expected: all pass; the build's CSS contains `@layer theme, base, legacy, components, utilities` and no `*, ::after, ::before` reset.

- [ ] **Step 7: Commit**

```bash
git add frontend
git commit -m "Load Tailwind and the design system theme, old stylesheet in a lower layer"
```

### Task 4: Add the design system's lint rule

**Files:**
- Modify: `frontend/eslint.config.js`
- Test: `frontend/src/eslintConfig.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { ESLint } from "eslint";

it("reports raw colours in the app's sources", async () => {
  const config = await new ESLint({ cwd: process.cwd() }).calculateConfigForFile("src/App.tsx");
  expect(config.rules?.["@rudehn/no-raw-colors"]).toEqual([2]);
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `cd frontend && npx vitest run src/eslintConfig.test.ts`
Expected: FAIL, received `undefined`.

- [ ] **Step 3: Add the block** to the `tseslint.config(...)` list in `eslint.config.js`: `{ files: ["src/**/*.{ts,tsx}"], ...rudehn.configs.recommended }` with `import rudehn from "@rudehn/eslint-plugin"`.
`check-tokens.mjs` stays in `npm run lint`; both run until the stylesheet is gone.

- [ ] **Step 4: Run lint and the test**

Run: `cd frontend && npx vitest run src/eslintConfig.test.ts && npm run lint`
Expected: PASS, lint clean (fix any raw colour it finds in class names).

- [ ] **Step 5: Commit**

```bash
git add frontend/eslint.config.js frontend/src/eslintConfig.test.ts
git commit -m "Lint for raw colours with the design system's rule"
```

### Task 5: Prove the app looks identical, then hand over for release

**Files:**
- No committed files beyond fixes; the comparison script lives in the session scratchpad.

- [ ] **Step 1: Screenshot every route before and after**

Build `main` (`git worktree add` a temporary checkout of `origin/main` in the scratchpad, `npm ci`, `npm run build`) and this branch, and serve each with `vite preview` against one backend started from `compose.dev.yaml` with the same data.
With Playwright, screenshot every route in `src/App.tsx` (with a real recipe, ingredient and planner week where a route needs an id), plus one open dialog and one focused text input, at 390x844 (`hasTouch`, `isMobile`) and 1280x800, in light and dark (`colorScheme`), full page.

- [ ] **Step 2: Compare**

Diff each pair with pixelmatch (threshold 0).
Expected: zero differing pixels on every pair.
Any difference is investigated and fixed in the branch (not accepted), then the comparison is re-run; the report lists each pair with its differing-pixel count.

- [ ] **Step 3: Check no font downloads**

On the branch build, record the network requests of the home route: no IBM Plex font file is fetched, since no element uses the design system's fonts yet.

- [ ] **Step 4: Final checks**

Run: `cd frontend && npx vitest run && npm run lint && npm run build` and the Task 2 Docker build.
Expected: all pass.

- [ ] **Step 5: Hand over**

Report to the controller; the controller asks the owner before pushing `design-system-migration` and opening the pull request, whose CI must show the `test` and `frontend-image` jobs passing.
Remove the temporary `main` worktree.

---

## After this plan: what Phase 1 needs from the design system

The inventory found these gaps between recipes' shared components and `@rudehn/ui` 0.2.0; each loses behaviour the spec says must survive, or blocks a one-for-one swap.
They become a design-system 0.3.0 plan, released before the Phase 1 plan runs.

- Dialog on a phone is a centred box; recipes' Modal is a sheet against the bottom edge with the home-indicator inset (`styles.test.ts` "a dialog's own words").
- Controls are 36px tall at default density on a phone; recipes' buttons are at least 44px there (`--tap`).
- Alert needs a string `title` and has no place for an action; recipes' banners are a message plus an optional small button.
- EmptyState takes a plain-string description; recipes' empty states hold links and code.
- Button styles only `:disabled`; recipes relies on a faded `aria-disabled="true"` button that stays focusable (the meal sheet while waiting).
