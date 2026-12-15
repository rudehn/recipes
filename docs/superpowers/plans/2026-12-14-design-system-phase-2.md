# Recipes design system Phase 2 (Settings) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Settings screen draws its layout with Tailwind classes built from tokens and design-system components, every `styles.css` rule only Settings used is gone, and recipes has one phone variant every later screen phase writes.

**Architecture:** First the `@rudehn/ui` 0.4.1 upgrade (sibling cards line up), then the `phone:` variant the screen phases share, then Settings one card at a time: the page frame with the Grocery pricing card, the Labels card, the Kroger cart card.
Each card task moves its markup to Tailwind, deletes the rules it no longer needs, and moves their pins to rendered tests that find elements by role, label or text.
A shared test helper finds any old class a screen still renders, with an allow-list that shrinks task by task to the page frame's `page-header`.

**Tech Stack:** React 18.3, Vite 7, react-router 6, npm, Vitest + Testing Library, Tailwind CSS 4.3.5 (no preflight), `@tailwindcss/node` (tests), `@rudehn/ui` 0.4.1 (Base UI 1.9), `@rudehn/tokens` 0.3.0, `lucide-react` 1.91, Playwright (session scratchpad only).

**Spec:** `docs/superpowers/specs/2026-12-13-design-system-migration-design.md` (sections "Phases 2 onward", "Anti-goals", "Constraints", "Density and theme", "Verification for every release").
Conventions and the standing rulings come from `docs/superpowers/plans/2026-12-14-design-system-phase-1.md` and `/Users/nathanrude/Development/recipes/.superpowers/design-system-phase-1-followups.md`.
What 0.4.1 changed: `/Users/nathanrude/Development/design-system/packages/ui/CHANGELOG.md` ("0.4.1").

**Scope:** Phase 2 only: `frontend/src/pages/SettingsPage.tsx`, its tests, and the rules only it uses.
The page frame (`.page`, `.page-header`) moves in Phase 9; classes other screens still use (`.page-note`, `.list-status`, `.section-note`) stay in `styles.css`, but Settings stops using them.

## Global Constraints

- Recipes frontend: React 18.3, Vite 7, react-router 6, npm (`package-lock.json`), Vitest + Testing Library; CI and Docker on Node 24.
- Recipes only ever installs published versions: `@rudehn/ui@0.4.1` (from Task 1), `@rudehn/tokens@0.3.0` (the latest published, from `gh api /user/packages/npm/tokens/versions -q '.[0].name'`), `@rudehn/eslint-plugin@0.1.0`, never a local link.
  `npm install` needs `export GITHUB_TOKEN=$(gh auth token)` in the same shell; never print the token.
- Preflight stays off until the last phase; the layer order in `src/app.css` stays `theme, base, legacy, components, utilities`.
- Each card task deletes every `styles.css` rule only Settings used for that card, in the same commit as the markup that replaces it.
  A test that pinned such a rule moves to assert the replacing behaviour, finding elements by role, label or text, never by class name.
- Placement rules are retargeted, never just deleted: a rule that placed or spaced something becomes the Tailwind class on that element in the same task.
- No raw values: classes come from the theme's scales (spacing `gap-3`, containers `max-w-xl`, token colours `text-muted-foreground`, `border-border`) or name a token variable (`h-(--control-height-compact)`); no arbitrary `[...]` values, no hex, no px.
- Design-system components first (`Card`, `CardHeader`, `EmptyState`, `Field`, `Input`, `Alert`, `Button`); no recipes one-off re-creating one.
- Tailwind state variants with token values are allowed (`last:`, `focus-visible:`, `has-*`).
- Preflight is off, so markup written in Tailwind sets its own box: every `p` Settings writes carries `m-0`, every `ul` carries `m-0 list-none p-0`; a button in a flex column carries `self-start` so it is not stretched.
- Phone layout is written with recipes' `phone:` variant (Task 2), which is `@media (max-width: 720px)`, the query `below(PHONE)` builds; never `sm:` or `max-sm:` (40rem is the design system's sheet breakpoint, not recipes' phone) and never `max-[720px]:`.
- A rule in the "Design-system markup beside the old element rules" section of `styles.css` keyed on a design-system class has a key pin in `src/designSystemMarkup.test.tsx` and a rule pin in the matching describe of `src/styles.test.ts`.
- Emoji and text glyphs in Settings' own controls become Lucide icons with `aria-hidden="true"`.
  The "⋯" in the Labels note names the planner's meal menu button as it is drawn today; it changes with that button in the Planner phase.
- Default density across the app; light and dark follow the operating system, with no `data-theme` anywhere.
- Every task ends with the Verification and the Browser check below, and commits only when both pass.
- Work on branch `design-system-phase-2` in the worktree `/Users/nathanrude/Development/recipes-ds` (from `main` at 527fced); merged by pull request; the owner has authorized pushing, merging and deploying for this migration.
- Markdown: one sentence per line, no em dash characters (use "-"); commit messages carry no AI co-author line.

### Verification (every task)

Run: `cd /Users/nathanrude/Development/recipes-ds/frontend && npx vitest run && npm run lint && npm run build`
Expected: every test passes, `eslint` prints nothing, `check-tokens: ok`, `tsc -b` and `vite build` succeed.
A flaky or failing test seen on the way, related or not, is fixed in the task that saw it.

### Browser check (every task)

- Start the backend from `compose.dev.yaml`, seed it with `seed.py` (Phase 1's is at `/private/tmp/claude-503/s/984218886721/scratchpad/seed.py`; copy it into this session's scratchpad if that differs), then `npm run build && npx vite preview` (preview proxies `/api` like the dev server).
- The dev backend has no Kroger credentials, so Settings' states come from `page.route` stubs of `GET /api/pricing/status`, `GET /api/pricing/stores`, `GET /api/cart/status` and `GET /api/labels`, and failures from stubs that answer 409 or 502.
- A Playwright script in the session scratchpad visits the task's screens in four contexts: 390x844 with `hasTouch: true, isMobile: true`, and 1280x800, each with `colorScheme` light and dark; it screenshots each full page and each state the task lists.
- Full-page phone shots hide the fixed tab bar first (`page.addStyleTag({ content: ".tabbar { display: none }" })`), so it does not sit over the page's middle.
- Look at every screenshot, judged for alignment, spacing and contrast built from tokens against the design system's Storybook; anything that looks off is fixed in this task, then the shots are taken again.
- Stop every preview server and compose stack the check started.
- The task's report names the screenshots looked at, the measurements the task asks for, and what was fixed.

### The Settings markup, decided

Every card keeps `<Card as="section">` with its `CardHeader`; what follows the header sits in one `flex flex-col gap-3` column, and nothing in that column carries its own margin.
The page is `max-w-xl` (the container scale's 36rem, standing in for the old 560px compact width; Ingredients and the ingredient page take the same in Phase 3).
Text inside a card is `text-sm`: notes and secondary lines `text-muted-foreground`, names `font-medium`.
Rows in a card's list are `flex items-center gap-2 border-t border-border py-2 last:pb-0` (stores use `gap-4 py-3`), so the card's own padding closes the list.
An `EmptyState` inside a Card passes `className={EMPTY_IN_CARD}` (`"py-6"`), half its own block padding, since the Card already pads it; see Design-system follow-ups.

## Review Focus

- A long store name, store address or label name (a 40-character word) on a 390px phone: it wraps inside its row, and the row's buttons stay on screen at their own width.
  Pinned by Task 3's "lets a long store name wrap inside its row" and Task 4's "lets a long label name wrap inside its row", and seeded in both Browser checks.
- Browser margins reaching Settings' own paragraphs and lists, because preflight is off: a note a line away from its card's title, a list indented 40px.
  Pinned by `expectNoBrowserMargins` in `SettingsStyles.test.tsx`, over the pricing card (Task 3), the Labels card (Task 4) and the whole page (Task 5).
- The callback address on a phone: it never widens the card or the page, a tap selects all of it so it copies in one go, and typing cannot change it.
  Pinned by Task 5's "selects the whole address when it takes focus" and "keeps the address as the server gave it"; the width is measured in Task 5's Browser check.
- A window exactly 720px wide: the `phone:` classes and `useMediaQuery(below(PHONE))` must agree on whether it is a phone.
  Pinned by Task 2's "gives screens a phone: variant at the width layout.ts names", which compiles `app.css` and compares the query to `below(PHONE)`.
- The cards' spacing in either order (Labels first while pricing is off, last while it is on) and the Labels card closing at the card's padding (Phase 1 shipped it 25px instead of 16px).
  Pinned by Task 3's "stacks its cards in one column, a gap apart, whichever comes first" and Task 4's "closes the Labels card at the card's own padding"; the 16px is measured in Task 4's Browser check.

---

### Task 1: Upgrade to `@rudehn/ui` 0.4.1, so cards side by side line up

**Files:**
- Modify: `frontend/package.json`, `frontend/package-lock.json`
- Test: `frontend/src/designSystemMarkup.test.tsx`

**Interfaces:**
- Produces: `@rudehn/ui` 0.4.1 installed; every later task builds on it.

- [ ] **Step 1: Write the failing test**

In `designSystemMarkup.test.tsx`, beside the existing Card pins:

```tsx
describe("a card's header", () => {
  // The recipe page sets Ingredients (a Stepper beside its title) next to
  // Instructions (a title alone); both headers must be one control tall.
  it("gives a lone title a control-tall header, so cards side by side line up", () => {
    render(<CardHeader title="Instructions" />);
    const header = screen.getByRole("heading", { name: "Instructions" }).parentElement?.parentElement;
    expect(header).toHaveClass("min-h-(--control-height)", "items-center");
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `cd frontend && npx vitest run src/designSystemMarkup.test.tsx`
Expected: FAIL on `min-h-(--control-height)` (0.4.0 gives a lone title without actions no minimum height).

- [ ] **Step 3: Upgrade**

Run: `cd frontend && export GITHUB_TOKEN=$(gh auth token) && npm install @rudehn/ui@0.4.1 && npm ls @rudehn/ui @rudehn/tokens`
Expected: `package.json` reads `^0.4.1`, the lock resolves `@rudehn/ui` 0.4.1 from `https://npm.pkg.github.com`, `@rudehn/tokens` stays 0.3.0, no duplicate or invalid version.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass.

- [ ] **Step 5: Browser check**

- `/recipes/:id` at 1280 light and dark: measure in the script the `getBoundingClientRect().top` of the Ingredients and Instructions card titles, and of each card's first content row; each pair equal within 0.5px (Phase 1 shipped them 3px apart); put the numbers in the report.
- The same page at 390 and at 1024x768 touch (`hasTouch: true`): the cards stack or sit side by side as before, the 44px Stepper inside its header without pushing the title down.
- Every other Card screen, for a header now one control tall: `/ingredients/:key` (suggestions, nutrition, the store, the note), `/recipes/search` with a preview, `/settings` with pricing on and off.
- A misalignment that only the design system can fix is stopped and reported, not patched in recipes.

- [ ] **Step 6: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/src/designSystemMarkup.test.tsx
git commit -m "Upgrade to @rudehn/ui 0.4.1, so a lone card title lines up with its neighbour"
```

### Task 2: A `phone:` variant at the width `layout.ts` names

Decided here for every screen phase.
Tailwind 4.3's `--breakpoint-phone: 45rem` in `@theme` does compile (`max-phone:` becomes `@media (width < 45rem)`), but it is the wrong fit: it is exclusive where `below(PHONE)` and every phone rule in `styles.css` are inclusive (`max-width: 720px`), so CSS and `useMediaQuery` disagree at exactly 720px; it is in rem where the JS query is in px, so they also disagree whenever the browser's text size is not 16px; and a px breakpoint sorts wrongly against Tailwind's rem ones.
A custom variant states the very query `layout.ts` builds, and `not-phone:` comes with it (`@media not (max-width: 720px)`); both were checked against Tailwind 4.3.5 with `@tailwindcss/node`.

**Files:**
- Modify: `frontend/src/app.css` (one `@custom-variant` line and its comment, after the imports)
- Modify: `frontend/src/layout.ts` (the module comment: the width is written in `app.css` too)
- Test: `frontend/src/layout.test.ts`

**Interfaces:**
- Produces: the `phone:` variant (`@media (max-width: 720px)`) and `not-phone:`; Tasks 3 to 5, and every later screen phase, write phone layout with them.

- [ ] **Step 1: Write the failing tests**

In `layout.test.ts`, import `compile` from `@tailwindcss/node` and read `src/app.css` beside `styles.css`, as `appCss.test.ts` does, and:

```ts
it("gives screens a phone: variant at the width layout.ts names", async () => {
  const compiler = await compile(read("src/app.css"), {
    base: resolve(process.cwd(), "src"),
    onDependency: () => {},
  });
  const out = compiler.build(["phone:flex-col"]);
  const query = below(PHONE).replace(/[()]/g, "\\$&");
  expect(out).toMatch(new RegExp(`@media ${query}\\s*\\{\\s*\\.phone\\\\:flex-col\\s*\\{`));
});
```

Extend "names every width the stylesheet changes shape at" so it also collects every `(max-width: Npx)` in `app.css` and expects each in `[PHONE, WEEK_GRID]`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/layout.test.ts`
Expected: the compile test FAILS (no `.phone\:flex-col` in the output); the extended test passes (no width in `app.css` yet).

- [ ] **Step 3: Declare the variant**

In `app.css`, after the last `@import`: `@custom-variant phone (@media (max-width: 720px));`, with a comment that it equals `below(PHONE)` (pinned by `layout.test.ts`) and why it is not a `--breakpoint-` (the paragraph above, in two sentences).
In `layout.ts`'s module comment, name `app.css` beside `styles.css` as the second place the width is written.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass.

- [ ] **Step 5: Browser check**

None: no source writes `phone:` yet, so nothing renders differently; the compile test is the proof, and Tasks 3 to 5 exercise it in the browser where they use it.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/app.css frontend/src/layout.ts frontend/src/layout.test.ts
git commit -m "Give screens a phone: variant at the width layout.ts names"
```

### Task 3: The Settings frame and the Grocery pricing card on Tailwind

**Files:**
- Modify: `frontend/src/pages/SettingsPage.tsx` (the page root, the pricing card, `StoreLines`, `EMPTY_IN_CARD`, `inlineLink`)
- Create: `frontend/src/test/screenStyles.ts`
- Create: `frontend/src/pages/SettingsStyles.test.tsx`
- Modify: `frontend/src/pages/SettingsPage.test.tsx`
- Modify: `frontend/src/styles.css` (delete `.settings-layout`, `.settings-layout .settings-card + .settings-card`, `.store-pointer`, `.store-search`, `.store-zip-field`, `.store-result`, `.store-detail`, `.store-current`, `.store-result .name, .store-current .name`, `.store-result .address, .store-current .address`, `.inline-link`)
- Modify: `frontend/src/styles.test.ts` (the "the settings page" describe)

**Interfaces:**
- Produces, in `src/test/screenStyles.ts`:
  - `oldClassesIn(root: Element): string[]` - the sorted, distinct class names on `root`'s descendants (not `root` itself, which is the shell's `main`) that a selector in `src/styles.css` names; class names are read from `styles.css` with comments stripped, as `appCss.test.ts` does.
  - `expectNoBrowserMargins(root: Element): void` - every `p` under `root` either has `m-0` or matches `p.text-muted-foreground, p.text-destructive-text` (the bridge rule zeroes those); every `ul` and `ol` has `m-0`, `p-0` and `list-none`.
- Produces, in `SettingsPage.tsx` (module-local): `EMPTY_IN_CARD = "py-6"`; `inlineLink`, the design system's prose link classes `rounded-sm text-primary-text underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`; `StoreLines({ store }: { store: Store })`.
- Consumes: the `phone:` variant (Task 2), only if the Browser check shows a phone need.

Mapping:

| Old | New |
|---|---|
| `.settings-layout` | the page root: `max-w-xl` |
| `.settings-card + .settings-card` | one `flex flex-col gap-4` column under the PageHeader holding the LoadFailure, the cards in their order, and the page's action Alert (its `mb-4` goes); `settings-card` goes |
| `.store-current`, `.store-detail`, `.name`, `.address` | `StoreLines`: `flex min-w-0 flex-1 flex-col gap-1`; name `text-sm font-medium wrap-anywhere`; address `text-sm text-muted-foreground wrap-anywhere` |
| `.store-pointer` | `m-0 border-t border-border pt-3 text-sm text-muted-foreground`; its link `inlineLink` |
| `.page-note` (the intro) | `m-0 text-sm text-muted-foreground` |
| `.store-search`, `.store-zip-field` | form `flex items-end gap-2`; Field `max-w-none flex-1` |
| `.list-status` (no stores) | `m-0 text-sm text-muted-foreground` |
| `.store-result` | `<ul aria-label="Stores" className="m-0 list-none p-0">`, each `<li className="flex items-center gap-4 border-t border-border py-3 last:pb-0">` with `StoreLines` and its button |
| the pricing-off EmptyState | `className={EMPTY_IN_CARD}` |

- [ ] **Step 1: Write the failing tests**

In `SettingsPage.test.tsx`, the ZIP search test finds the row with `result.closest("li")` instead of `.store-result`, and new tests:

```tsx
describe("the page", () => {
  it("stacks its cards in one column, a gap apart, whichever comes first", async () => {
    // Pricing off (Labels first) and on with a store and a cart (Labels last).
    // For each: the sections around the "Grocery pricing", "Labels" and
    // (when on) "Kroger cart" headings share one parent element...
    expect(pricing.parentElement).toBe(labels.parentElement);
    expect(pricing.parentElement).toHaveClass("flex", "flex-col", "gap-4");
  });
});

it("lists the stores found, each with its own button", async () => {
  // ZIP 45431, two stores found
  const rows = within(screen.getByRole("list", { name: "Stores" })).getAllByRole("listitem");
  expect(rows).toHaveLength(2);
  for (const row of rows) {
    expect(within(row).getByRole("button", { name: "Use this store" })).toBeInTheDocument();
  }
});

it("lets a long store name wrap inside its row", async () => {
  // A store named "Kroger" + "Marketplace".repeat(4), found by the search
  const name = await screen.findByText(longName);
  expect(name).toHaveClass("wrap-anywhere");
  expect(name.parentElement).toHaveClass("min-w-0");
});
```

New `SettingsStyles.test.tsx`, one test per card, with the pricing card's now:

```tsx
describe("the Grocery pricing card", () => {
  it("draws with no old class, and no browser margins", async () => {
    // For each state: pricing off; on with no store and two stores found;
    // on with no store and none found; on with a store chosen.
    const card = (await screen.findByRole("heading", { name: "Grocery pricing" })).closest("section")!;
    expect(oldClassesIn(card)).toEqual([]);
    expectNoBrowserMargins(card);
  });

  it("halves an empty state's block padding inside the card", async () => {
    // pricing off
    // The EmptyState's root holds the column its heading sits in.
    const title = screen.getByRole("heading", { name: "Pricing is switched off" });
    expect(title.parentElement?.parentElement).toHaveClass("py-6");
  });
});

describe("the Settings page", () => {
  // The allow-list shrinks as each card moves: to these after Task 3, and to
  // ["page-header"] (the page frame's, Phase 9) after Task 5.
  it("renders no old class but the ones its unmoved cards still own", async () => {
    // Pricing on with no store, cart configured and not connected, two labels.
    expect(oldClassesIn(screen.getByRole("main"))).toEqual(
      ["callback-address", "count", "label-list", "name", "page-header", "page-note", "section-note"],
    );
  });
});
```

The allow-list is whatever the Labels and Kroger cards still render after this task; correct the literal to the run's actual output only if every extra name belongs to those two cards.

In `styles.test.ts`, "keeps its panels apart" goes and the describe gains:

```ts
it("has no rule left for the page's frame or its store", () => {
  expect(css).not.toMatch(/\.(settings-layout|settings-card|store-(current|pointer|search|zip-field|result|detail)|inline-link)\b/);
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/pages/SettingsPage.test.tsx src/pages/SettingsStyles.test.tsx src/styles.test.ts`
Expected: the new tests FAIL (no "Stores" list, old classes found, rules still present); the moved ZIP test FAILS (no `li`).

- [ ] **Step 3: Move the markup, delete the rules**

Apply the mapping and the decided markup above; delete the listed rules and the comments that described them.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass.

- [ ] **Step 5: Browser check**

`/settings` with pricing off; on with no store (the search form, two stores found with one named `"Kroger" + "Marketplace".repeat(4)`, none found, a 502 on the lookup, the ZIP error); on with a store chosen (the pointer and its link, focused with the keyboard to see the ring).
Look at the search row's field and button bottoms lining up, the rows' rules, the empty state's spacing in its card, and the gap between cards in both orders.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Lay out the Settings page and its pricing card in Tailwind"
```

### Task 4: The Labels card on Tailwind, renaming in the design system's Input

**Files:**
- Modify: `frontend/src/pages/SettingsPage.tsx` (`LabelsPanel`)
- Modify: `frontend/src/pages/SettingsPage.test.tsx`, `frontend/src/pages/SettingsStyles.test.tsx`
- Modify: `frontend/src/styles.css` (delete `.label-list`, `.label-list li`, `.label-list li:last-child`, `.label-list .name`, `.label-list .count`, `.label-rename`, `.label-rename input`, and the "Labels panel in Settings" comment)
- Modify: `frontend/src/styles.test.ts`

**Interfaces:**
- Consumes: `oldClassesIn`, `expectNoBrowserMargins` (Task 3); `Input` from `@rudehn/ui`.

Mapping:

| Old | New |
|---|---|
| `.page-note`, `.list-status` ("No labels yet.") | `m-0 text-sm text-muted-foreground` |
| `.label-list` | `ul` `m-0 list-none p-0` |
| `.label-list li` and `:last-child` | the decided row classes, `last:pb-0` closing the card |
| `.name` | `min-w-0 flex-1 text-sm font-medium wrap-anywhere` |
| `.count` | `text-sm text-muted-foreground` |
| `.label-rename` | form `flex min-w-0 flex-1 items-center gap-2` |
| the native `<input>` | `Input` with its `aria-label`, `autoFocus`, `maxLength`, `onKeyDown`, and `className="h-(--control-height-compact) min-w-0 flex-1"`, as tall as the `size="sm"` Save and Cancel beside it (on touch both are 44px), so a row keeps its height when it opens |

- [ ] **Step 1: Write the failing tests**

In `SettingsPage.test.tsx`'s labels describe:

```tsx
it("closes the Labels card at the card's own padding", async () => {
  const card = (await screen.findByRole("heading", { name: "Labels" })).closest("section")!;
  const rows = within(card).getAllByRole("listitem");
  expect(rows.at(-1)).toHaveClass("last:pb-0");
});

it("renames in the design system's field, as tall as the buttons beside it", async () => {
  await user.click(await screen.findByRole("button", { name: "Rename Dad" }));
  // text-control is the Input's key class (designSystemMarkup.test.tsx); the
  // old form-control rule steps around it.
  expect(screen.getByRole("textbox", { name: "New name for Dad" })).toHaveClass(
    "text-control",
    "h-(--control-height-compact)",
  );
});

it("lets a long label name wrap inside its row", async () => {
  // a label named "Grandparents".repeat(3)
  expect(await screen.findByText(longName)).toHaveClass("min-w-0", "wrap-anywhere");
});
```

In `SettingsStyles.test.tsx`, `describe("the Labels card")` with "draws with no old class, and no browser margins" over: two labels, no labels, a rename open, a refused rename; the page test's allow-list drops `count`, `label-list` and `name`.
In `styles.test.ts`, "closes the Labels card at the card's own padding, not a row's as well" goes and the describe gains `it("has no rule left for the Labels card")`: no `.label-list` or `.label-rename` selector.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/pages/SettingsPage.test.tsx src/pages/SettingsStyles.test.tsx src/styles.test.ts`
Expected: the new tests FAIL.

- [ ] **Step 3: Move the markup, delete the rules**

Apply the mapping.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass, including the existing rename, refusal and delete tests unchanged.

- [ ] **Step 5: Browser check**

`/settings` with two labels and one named `"Grandparents".repeat(3)`, with no labels, with a rename open (keyboard focus ring on the Input), and with a refused rename (409).
Measure in the script the distance from the last row's bottom to the card's inner bottom edge: 16px (the card's padding), not Phase 1's 25px; put it in the report.
At 390: each row's 44px buttons, the long name wrapping, and the row the same height closed and open.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Lay out the Labels card in Tailwind, renaming in the design system's Input"
```

### Task 5: The Kroger cart card on Tailwind, its callback address a read-only field

The callback address was a hand-drawn inset code box that scrolled sideways with nothing to say it did, inside an EmptyState held to its width by a container query.
It becomes the design system's `Field` with a read-only `Input`: a labelled, focusable value whose clipped end reads as "more to the right" the way any field does, that a caret can move through, that selects whole on focus, and that screen readers announce as a read-only text field.
It never wraps, so a break cannot be mistaken for part of the address, which is why the old box scrolled.
The warning about the redirect URI becomes the field's hint, the full width of the card, so it no longer breaks early at the old 46ch measure (the follow-up seen at 1024).

**Files:**
- Modify: `frontend/src/pages/SettingsPage.tsx` (`CallbackAddress`, `CartPanel`)
- Modify: `frontend/src/pages/SettingsCart.test.tsx`, `frontend/src/pages/SettingsStyles.test.tsx`
- Modify: `frontend/src/styles.css` (delete `.callback-address`, `.cart-off`, `.callback-address-action`, `.callback-address .section-note`, `.callback-address code`, `.cart-connection`, `.cart-connection .connected`, `.cart-connection .page-note`, and their comments)
- Modify: `frontend/src/styles.test.ts`

**Interfaces:**
- Consumes: `EMPTY_IN_CARD`, `oldClassesIn`, `expectNoBrowserMargins` (Task 3); `Field`, `Input` from `@rudehn/ui`.
- Produces: `CallbackAddress({ uri, hint }: { uri: string; hint?: string })`, module-local: `null` for an empty `uri`; otherwise `<Field label="Callback address" hint={hint} className="max-w-none">` around `<Input readOnly value={uri} className="font-mono">` that selects its whole value on focus.

Mapping:

| Old | New |
|---|---|
| the outcome Alert's `mb-4` | goes: the Alert is the first item in the card's column |
| `.page-note` | `m-0 text-sm text-muted-foreground` |
| the Connect button | `self-start` |
| `CallbackAddress` with `lede` | `CallbackAddress` with `hint="Kroger refuses the sign-in on its own error page unless your Kroger app has this exact address registered as a redirect URI."` (the colon that pointed at the box below becomes a full stop, since the hint sits under the field) |
| `.cart-off`, `.callback-address-action` | the EmptyState takes `className={EMPTY_IN_CARD}` and no `actions`; `CallbackAddress` with the guessed address follows it in the card's column, so no container query is needed |
| `.cart-connection`, `.connected` | `flex flex-col gap-1`; "Connected..." `m-0 text-sm font-medium`; its notes `m-0 text-sm text-muted-foreground` |

Select on focus with `e.currentTarget.select()`; if the Browser check shows the focusing click's mouseup clearing the selection in Chromium or on the phone, also prevent the default of that one mouseup (a ref set on focus, cleared on mouseup), and say so in the report.

- [ ] **Step 1: Write the failing tests**

In `SettingsCart.test.tsx`, the address tests move from text to the field:

```tsx
// "shows the address Kroger has to have registered, before it is needed"
const field = await screen.findByRole("textbox", { name: "Callback address" });
expect(field).toHaveValue("https://meals.werewolf-orfe.ts.net/api/cart/callback");
expect(field).toHaveAttribute("readonly");
expect(field).toHaveAccessibleDescription(/Kroger refuses the sign-in on its own error page/);

// "shows the server's own value rather than guessing from the address bar"
expect(await screen.findByRole("textbox", { name: "Callback address" })).toHaveValue(
  "https://elsewhere.example/api/cart/callback",
);
expect(screen.queryByDisplayValue(`${window.location.origin}/api/cart/callback`)).not.toBeInTheDocument();

// "explains the missing setting rather than offering a button that cannot work" gains
expect(screen.getByRole("textbox", { name: "Callback address" })).toHaveValue(
  `${window.location.origin}/api/cart/callback`,
);
```

And new:

```tsx
it("selects the whole address when it takes focus, so it copies in one go", async () => {
  const field = await screen.findByRole("textbox", { name: "Callback address" });
  // focus() rather than a click: user-event places a caret on click, which a
  // browser's own click is checked for in the Browser check.
  act(() => field.focus());
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
});

it("keeps the address as the server gave it", async () => {
  const field = await screen.findByRole("textbox", { name: "Callback address" });
  await user.type(field, "x");
  expect(field).toHaveValue(cartStatus().redirect_uri);
});
```

In `SettingsStyles.test.tsx`, `describe("the Kroger cart card")` with "draws with no old class, and no browser margins" over: not configured, configured and not connected, connected with a last send, and the `?kroger=connected` and `?kroger=stale` outcomes; the page test's allow-list becomes `["page-header"]`, and a new test runs `expectNoBrowserMargins(screen.getByRole("main"))` over the same states as the allow-list test.
In `styles.test.ts`: `it("has no rule left for the Kroger cart card")`: no `.callback-address`, `.cart-off` or `.cart-connection` selector.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/pages/SettingsCart.test.tsx src/pages/SettingsStyles.test.tsx src/styles.test.ts`
Expected: the moved and new tests FAIL (no textbox named "Callback address", old classes found, rules present).

- [ ] **Step 3: Move the markup, delete the rules**

Apply the mapping and `CallbackAddress`.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass, including the sign-in, outcome and disconnect tests unchanged.

- [ ] **Step 5: Browser check**

`/settings` with the cart not configured, configured and not connected, connected (with and without a last send), each sign-in outcome (`?kroger=connected`, `declined`, `stale`, `failed`, `unconfigured`), and a sign-in that could not start (502 on the sign-in URL).
At 390, in the script: `document.documentElement.scrollWidth <= innerWidth` with the 52-character production address, and a tap on the field leaves the whole address selected (`selectionStart`, `selectionEnd`); put both in the report.
At 1024x768 touch: the hint runs the field's width, not breaking early.
Look at the empty state's spacing above the field, and the field's monospace against the card's sans.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Lay out the Kroger cart card in Tailwind, the callback address a read-only field"
```

### Task 6: Verify the whole Settings screen, then release

**Files:**
- No committed files beyond fixes.

- [ ] **Step 1: Nothing of the old Settings rules is left**

Run: `cd frontend && grep -nE '\.(settings-layout|settings-card|store-(current|pointer|search|zip-field|result|detail)|inline-link|label-list|label-rename|callback-address|cart-off|cart-connection)\b' src/styles.css; grep -nE 'className="[^"]*\b(page-note|list-status|section-note|name|count|connected)\b' src/pages/SettingsPage.tsx`
Expected: both print nothing; `SettingsStyles.test.tsx` passes with the allow-list `["page-header"]`.

- [ ] **Step 2: The whole screen in the browser**

The Browser check over every Settings state Tasks 3 to 5 listed, in the four contexts and in a fifth, 1024x768 with `hasTouch: true` in light (controls 44px, the page not in its phone layout).
Then the Card screens of Task 1 once more at 1280, since Settings' card column and the 0.4.1 headers meet there.
Anything off is fixed and shot again; the report lists each state with its screenshots.

- [ ] **Step 3: Final checks**

Run the Verification, then `npm run build 2>&1 | grep -E 'assets/index-[^ ]+\.js'` and put the main bundle's gzip size in the report, for the record.

- [ ] **Step 4: Release**

This step runs after the final whole-branch review and its fix wave.
- Push `design-system-phase-2` and open the pull request against `main`: the 0.4.1 upgrade, the `phone:` variant and why it is not a `--breakpoint-`, the Settings mapping, the Design-system follow-ups below, and where the screenshots are.
- Wait for CI (`test` and `frontend-image`) to pass, then merge with a merge commit (`gh pr merge --merge`), as Phase 1's #45 was.
- Watch the `build`, `merge` and `trigger-deploy` jobs on `main` to success (`gh run watch`).
  `trigger-deploy` only opens a pull request in `rudehn/home-server`; it deploys nothing by itself.
- Find it (`gh pr list -R rudehn/home-server --search "Deploy recipes <first 7 of the merge sha> in:title"`), wait for its checks (`gh pr checks <n> -R rudehn/home-server --watch`), and merge it with a squash (`gh pr merge <n> -R rudehn/home-server --squash`), as #82 was.
- Once the stack has rolled, load https://meals.werewolf-orfe.ts.net/settings at 390 and 1280, light and dark, and check it shows the new cards; open a label's Rename and Cancel it to see the Input, and change nothing.
- From `/Users/nathanrude/Development/recipes`: `git worktree remove ../recipes-ds`, `git branch -d design-system-phase-2`, `git push origin --delete design-system-phase-2` if GitHub has not deleted it, and `git pull` on `main`.

---

## Design-system follow-ups

Phase 2 uses three token-valued overrides where `@rudehn/ui` 0.4.1 has no option; each is one class at one place, and each goes when the design system offers the option.

1. **EmptyState inside a Card:** `py-6` (`EMPTY_IN_CARD`), since `py-12` plus the card's padding reads sparse; the design system could size an EmptyState for a card.
2. **A small Input:** `h-(--control-height-compact)` on the rename Input beside `size="sm"` buttons; the design system could give Input the `sm` size Button has.
3. **An inline text link:** `inlineLink` repeats `proseLinks`, which `@rudehn/ui` keeps internal; the design system could export it or a text link component.

Also noted, with no recipes workaround: a read-only Input is drawn like an editable one; the design system could give `read-only:` a quieter look.
