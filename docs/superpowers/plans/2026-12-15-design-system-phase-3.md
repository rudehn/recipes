# Recipes design system Phase 3 (Ingredients and ingredient detail) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Ingredients list (`/ingredients`, all three views) and an ingredient's page (`/ingredients/:key`, with its read-again, unmerge and merge dialogs) draw their layout with Tailwind classes built from tokens and design-system components, every `styles.css` rule only they used is gone, and no action on either screen drops keyboard focus to the page or leaves its error far from what failed.

**Architecture:** First the `@rudehn/ui` 0.6.0 upgrade (three general pieces these screens need), then one shared hook that puts keyboard focus back where an action left it (Settings moves onto it too), then the list page view by view (frame and Staples, All and Needs a look by ingredient, Needs a look by recipe), then the ingredient page card by card (frame, Note, Pantry and store; Nutrition and Used in; merging and unmerging).
Each screen task moves its markup to Tailwind, deletes the rules it no longer needs, and moves their pins to rendered tests that find elements by role, label or text.
`oldClassesIn` and `expectNoBrowserMargins` (Phase 2's `src/test/screenStyles.ts`) prove each part is off the old sheet, with an allow-list that shrinks to the page frame's `page-header` and the classes other screens still own.

**Tech Stack:** React 18.3, Vite 7, react-router 6, npm, Vitest + Testing Library, Tailwind CSS 4.3.5 (no preflight), `@tailwindcss/node` (tests), `@rudehn/ui` 0.6.0 (Base UI 1.9), `@rudehn/tokens` 0.3.1 or what 0.6.0 peers on, `lucide-react` 1.91, Playwright (session scratchpad only).

**Spec:** `docs/superpowers/specs/2026-12-13-design-system-migration-design.md` (sections "Phases 2 onward", "Anti-goals", "Constraints", "Density and theme", "Verification for every release").
Conventions come from `docs/superpowers/plans/2026-12-14-design-system-phase-2.md` and what it landed on `main` (e8dc23b): `src/pages/SettingsPage.tsx`, `src/test/screenStyles.ts`, `src/pages/SettingsStyles.test.tsx`, `LoadFailure` in `src/components/LoadError.tsx`, the `phone:` variant in `src/app.css`.
Standing rulings and open items: `/Users/nathanrude/Development/recipes/.superpowers/design-system-phase-2-followups.md`.

**Scope:** Phase 3 only: `frontend/src/pages/IngredientsPage.tsx`, `frontend/src/pages/IngredientPage.tsx`, the components only they render (`SuggestionRow`, `RecipeAttentionList`, `LineFixer`, `MergeDialog`'s preview), their tests, and the rules only they use.
The page frame (`.page`, `.page-header`) moves in Phase 9.
Classes other screens still use stay in `styles.css`, but these screens stop using them, except where the shared component itself has not moved yet:
- `.note-mark` (the (!) of `NoteBadge`, drawn by the same rules as `NoteMark` on the recipe, cook and grocery screens) stays until `NoteMark` moves with Recipe detail.
- The picker list (`.modal-search`, `.modal-list`, `.modal-food`, `.modal-note`, `.description`) stays in `MergeDialog`'s first step, as in `ProductPickerModal` and `FoodPickerModal`, until Recipe detail moves the pickers; the three must keep looking alike.
- `.issue-tag`, `.empty-note`, `.list-status` keep their rules for the grocery, recipe, cook and search screens; these screens stop using them.

## Global Constraints

- Recipes frontend: React 18.3, Vite 7, react-router 6, npm (`package-lock.json`), Vitest + Testing Library; CI and Docker on Node 24.
- Recipes only ever installs published versions: `@rudehn/ui@0.6.0` (from Task 1), `@rudehn/tokens` at the version 0.6.0 asks for (0.3.1 today), `@rudehn/eslint-plugin@0.1.0`, never a local link.
  `npm install` needs `export GITHUB_TOKEN=$(gh auth token)` in the same shell; never print the token.
- Preflight stays off until the last phase; the layer order in `src/app.css` stays `theme, base, legacy, components, utilities`.
- Each task deletes every `styles.css` rule only these screens used for the part it moves, in the same commit as the markup that replaces it.
  A test that pinned such a rule moves to assert the replacing behaviour, finding elements by role, label or text, never by class name.
- Placement rules are retargeted, never just deleted: a rule that placed or spaced something becomes the Tailwind class on that element in the same task.
- No raw values: classes come from the theme's scales (spacing `gap-3`, containers `max-w-xl`, grid `grid-cols-5`, token colours `text-muted-foreground`, `divide-border`, `text-success-text`) or name a token variable (`h-(--control-height)`); no arbitrary `[...]` values or variants, no hex, no px.
- Design-system components and options first (`Card`, `CardHeader`, `EmptyState size="sm"`, `Field`, `Input size="sm"`, `Textarea`, `TextLink`, `Badge`, `Alert`, `Button`, `Switch`, `ToggleGroup`, `Dialog`); no recipes one-off re-creating one.
  A general piece the design system lacks is proposed for the design system (as 0.6.0 is, Task 1), not built in recipes.
- Tests assert recipes' own classes where layout is the point, and never a class a design-system component renders on its own (Phase 2 stopped pinning EmptyState internals); the design system's own tests cover those.
- Tailwind state variants with token values are allowed (`first:`, `last:`, `hover:`, `focus-visible:`, `*:`).
- Preflight is off, so markup written in Tailwind sets its own box: every `p` these screens write carries `m-0`, every `ul` carries `m-0 list-none p-0`; a button in a flex column carries `self-start` so it is not stretched.
- Phone layout is written with recipes' `phone:` variant, which is `@media (max-width: 720px)`, the query `below(PHONE)` builds; never `sm:` or `max-sm:` (40rem is the design system's sheet breakpoint, not recipes' phone) and never `max-[720px]:`.
  Where a prop has to change on the phone (a ToggleGroup's `fill`), the component reads `useMediaQuery(below(PHONE))`, as Settings' Labels card does.
- Keyboard focus never drops to the page when an action unmounts the control that has it: the action names where focus goes next, through `useRefocus` (Task 2).
  A busy or not-yet-ready button that may hold focus is `aria-disabled`, with its handler returning early, never `disabled`.
- An action's error sits inside the card or section it belongs to, first in that card's column, and every stale error or result on the screen clears when a new action starts.
- A rule in the "Design-system markup beside the old element rules" section of `styles.css` keyed on a design-system class has a key pin in `src/designSystemMarkup.test.tsx` and a rule pin in the matching describe of `src/styles.test.ts`.
- Emoji and text glyphs in these screens' own controls become Lucide icons with `aria-hidden="true"`; the arrow in the read-again dialog ("→") becomes `ArrowRight`.
- Default density across the app; light and dark follow the operating system, with no `data-theme` anywhere.
- Every task ends with the Verification and the Browser check below, and commits only when both pass.
- Work on branch `design-system-phase-3` in the worktree `/Users/nathanrude/Development/recipes-ds` (from `main` at e8dc23b); merged by pull request; the owner has authorized pushing, merging and deploying for this migration.
- Never `git pull` in `/Users/nathanrude/Development/recipes`: it holds the owner's uncommitted `TODO.md`.
- Markdown: one sentence per line, no em dash characters (use "-"); commit messages carry no AI co-author line.

### Verification (every task)

Run: `cd /Users/nathanrude/Development/recipes-ds/frontend && npx vitest run && npm run lint && npm run build`
Expected: every test passes, `eslint` prints nothing, `check-tokens: ok`, `tsc -b` and `vite build` succeed.
A flaky or failing test seen on the way, related or not, is fixed in the task that saw it.

### Browser check (every task)

- Start the backend from `compose.dev.yaml`, seed it with `/private/tmp/claude-503/s/984218886721/scratchpad/seed.py` (copy it into this session's scratchpad if that differs), then `npm run build && npx vite preview` (preview proxies `/api` like the dev server).
- Add to the seed, in a `seed-ingredients.py` beside it: staples out of stock (`baking soda`, `flour`) and in stock, a staple no recipe uses, a staple named `"Supercalifragilisticexpialidocious" + "flour"` (a 39-character word), a recipe titled `"The " + "Longest".repeat(6) + " Weeknight Chicken Curry"`, and notes on two ingredients.
- States the dev backend cannot make (pricing, products, suggested merges, lines with issues, failures) come from `page.route` stubs of `GET /api/ingredients`, `GET /api/ingredients/:key`, `GET /api/recipes/attention`, `GET /api/pricing/status`, and failures from stubs that answer 409, 502 or 503.
  A product description the length of Kroger's longest (`"Simple Truth Organic® Cage Free Large Brown Eggs Grade A 12 ct"`) and a 40-character word in an ingredient name are among them.
- A Playwright script in the session scratchpad visits the task's screens in five contexts: 390x844 with `hasTouch: true, isMobile: true`, and 1280x800, each with `colorScheme` light and dark; and 1024x768 with `hasTouch: true` in light (controls 44px, the page not in its phone layout).
  It screenshots each full page and each state the task lists.
- Full-page phone shots hide the fixed tab bar first (`page.addStyleTag({ content: ".tabbar { display: none }" })`), so it does not sit over the page's middle.
- Keyboard states are reached with `page.keyboard`, so `:focus-visible` shows: tab to the control, press it, and record `document.activeElement` (its role and accessible name) after the screen settles; it is never `BODY`.
- Look at every screenshot with a picky eye, judged for alignment, spacing and contrast built from tokens against the design system's Storybook: edges that should line up do, gaps between like things are equal, nothing touches a card's edge or another control, nothing is clipped or wraps one word to a line.
  Measure in the script what the task asks for (`getBoundingClientRect()`), and any gap that looks off.
  Anything that looks off is fixed in this task, then the shots are taken again; anything off on another screen is fixed too if it is small, and otherwise reported.
- Stop every preview server and compose stack the check started.
- The task's report names the screenshots looked at, the measurements the task asks for, the focus targets recorded, and what was fixed.

### The Ingredients markup, decided

Both pages are `max-w-xl` (36rem, the width Settings takes, standing in for the old 560px compact width).
Under the `PageHeader` each page is one `flex flex-col gap-4` column, and nothing in it carries its own margin: the load failure (`className=""`), the controls, notices, and the cards.
Every titled group is `<Card as="section" aria-label={title}>` with its `CardHeader`; what follows the header sits in one `flex flex-col gap-3` column, whose first item is that card's error `Alert` when there is one.
A list in a card is `<ul className={CARD_LIST}>` (`m-0 flex list-none flex-col divide-y divide-border p-0`, from `src/cardList.ts`, Task 3), each row `py-2 first:pt-0 last:pb-0` (rows whose visible controls are 44px tall, or two lines, use `py-3`), so the card's own padding closes the list and no rule sits under the header.
Text in a card is `text-sm`: names `font-medium`, secondary lines `text-muted-foreground`, anything named by a person or a shop `wrap-anywhere` in a `min-w-0` box, so a long word wraps inside its row.
A reason something needs a look (an ingredient's problem, a line's issue) is `<Badge variant="warning">`, not the old amber `.issue-tag` text.
A link inside a sentence or to a fix is `TextLink` (with `render={<Link to=... />}`); a staple's name, which should read as a list of things in the cupboard, is `TextLink className="font-medium text-foreground no-underline hover:underline"`.
An `EmptyState` inside a Card is `size="sm"` with `as="h3"`; one that fills a view is the default size.
Every `Alert` passes `className="max-w-none"` and no margin.

## Review Focus

- Keyboard focus when an action unmounts the control that has it: a staple's switch that moves from To restock to In stock, Keep stocked and Stop keeping stocked, Don't price this, It doesn't count, a merge turned down, Fix and its Cancel, Save note, an Unmerge.
  Expected: focus lands on the control that took its place (named per task), never on the page.
  Pinned by Task 2's `useRefocus` tests and the "keeps keyboard focus" tests of Tasks 3, 4, 6, 7 and 8, and recorded in each Browser check.
- A long ingredient, staple, product or recipe name (a 40-character word, Kroger's longest description) on a 390px phone: it wraps inside its row, and the row's switch, badges and buttons stay on screen at their own width.
  Pinned by the "lets a long ... wrap inside its row" tests of Tasks 3, 4, 5 and 6, and seeded in every Browser check.
- An action that fails: its error shows in the card it belongs to (on a phone, where the page top is out of sight), and clears when the next action starts anywhere on the screen; a refresh of an ingredient that fails while it is showing says so rather than nothing.
  Pinned by Task 3's "reports a failed switch in the Staples column", Task 4's "reports a merge that could not be turned down in its card", and Task 6's "reports each card's failure in that card, and clears it when another action starts" and "keeps the ingredient on screen when a refresh fails".
- Browser margins reaching these screens' paragraphs and lists, because preflight is off: a note a line away from its card's title, a list indented 40px, a dialog's paragraph a line off its title.
  Pinned by `expectNoBrowserMargins` in `IngredientsStyles.test.tsx` and `IngredientStyles.test.tsx`, over every view, card and dialog.
- The phone layouts the old sheet encoded, at and around 720px: the view switcher on one line across the whole row with "Needs a look 45" (down to 360px), the search the row's full width, a Needs a look recipe's two columns becoming rows, the line fixer's name across the row above its amount.
  Pinned by Task 3's "lets the search shrink to a row of its own on a phone", Task 5's "splits every recipe's card at the same place, and stacks it on a phone", Task 7's "gives a line's name the whole width on a phone"; measured at 390 and 360 in those Browser checks.

---

### Task 1: Upgrade to `@rudehn/ui` 0.6.0, for an auto-growing Textarea, a filling ToggleGroup and a one-line Badge

Gated on the design-system release: `@rudehn/ui` 0.6.0 is planned, reviewed and published from `rudehn/design-system` by its own plan before this task runs (see "Design-system additions" at the end).
If the owner declines one of the three, this task installs whatever version ships the rest, and the task that would have used the missing one uses its fallback, named in the same section.

**Files:**
- Modify: `frontend/package.json`, `frontend/package-lock.json`

**Interfaces:**
- Produces: `@rudehn/ui` 0.6.0 installed, with `Textarea`'s `autoGrow` and `maxRows`, `ToggleGroup`'s `fill`, and a `Badge` that keeps its label on one line; Tasks 3 to 7 build on them.

- [ ] **Step 1: Upgrade**

Run: `cd frontend && export GITHUB_TOKEN=$(gh auth token) && npm install @rudehn/ui@0.6.0 && npm ls @rudehn/ui @rudehn/tokens`
Expected: `package.json` reads `^0.6.0`, the lock resolves `@rudehn/ui` 0.6.0 from `https://npm.pkg.github.com`, `@rudehn/tokens` at the version 0.6.0 peers on, no duplicate or invalid version.

No new unit test: the new props are typechecked where Tasks 3 to 7 pass them, and a test of their classes would pin the design system's internals.

- [ ] **Step 2: Run the tests**

Run the Verification.
Expected: all pass, with no test changed.

- [ ] **Step 3: Browser check**

Every screen that renders a `Badge`, `Textarea` or `ToggleGroup` today, at 1280 and 390, for no change it did not ask for: `/recipes` (the view toggle), `/recipes/:id` (badges), `/recipes/:id/edit` (the description Textarea), `/ingredients` (the switcher), `/settings`.
A regression that only the design system can fix is stopped and reported, not patched in recipes.

- [ ] **Step 4: Commit**

```bash
git add frontend/package.json frontend/package-lock.json
git commit -m "Upgrade to @rudehn/ui 0.6.0, for an auto-growing Textarea, a filling ToggleGroup and a one-line Badge"
```

### Task 2: A hook that puts keyboard focus back where an action left it

Phase 2 wrote three hand-made refocus effects in Settings, and parked a known gap: a pending refocus could fire after a later, unrelated reload.
Phase 3 has a dozen such actions, so the pattern becomes one hook with that gap closed, and Settings moves onto it.

**Files:**
- Create: `frontend/src/useRefocus.ts`
- Create: `frontend/src/useRefocus.test.tsx`
- Modify: `frontend/src/pages/SettingsPage.tsx` (the pricing card's and the Labels card's refocus state and effects)

**Interfaces:**
- Produces, in `src/useRefocus.ts`: `useRefocus(): (target: () => HTMLElement | null | undefined) => void`.
  Calling it records one pending request, replacing any earlier one.
  After every render of the component that owns the hook (a `useLayoutEffect` with no dependency list), a pending request fires when focus is on the page (`document.activeElement` is `document.body` or null) and `target()` returns a connected element: that element is focused and the request dropped.
  While focus is still on a control, the request waits (it was made before the control unmounted).
  A `focusin` anywhere in the document drops the request: the user, or a dialog returning focus, has put focus somewhere on purpose.
  The request is dropped on unmount.
  The target must be drawn by a render of the component that owns the hook.

- [ ] **Step 1: Write the failing tests**

`useRefocus.test.tsx` renders a small harness component (a list of buttons whose removal the test drives, and a `refocus` call on press), and:

```tsx
it("focuses the target once it is drawn, after the focused control unmounted", ...);
// press "Remove b" (focused), which asks for "c" and removes "b": c has focus
it("waits for a later render when the target is not drawn yet", ...);
// asks for "d", which a second render adds: d has focus after that render
it("waits while focus is still on the control", ...);
// asks for "c" without removing "b": b keeps focus; then b is removed: c has focus
it("drops the request when focus moves somewhere on purpose", ...);
// asks for "c", the test focuses "a", then removes "b": a keeps focus
it("drops the request when its component unmounts", ...);
// no error, nothing focused, after unmount and a re-render of a sibling
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/useRefocus.test.tsx`
Expected: FAIL (no module `./useRefocus`).

- [ ] **Step 3: Implement `useRefocus` and move Settings onto it**

In `SettingsPage.tsx`, replace the `refocus` state and effect in `SettingsPage` and in `LabelsPanel` with `useRefocus()`; each former `setRefocus(x)` becomes `refocus(() => <the element x named>)` at the same place, using the refs already there.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass, including every Settings focus test unchanged ("keeps keyboard focus..." in `SettingsPage.test.tsx` and `SettingsCart.test.tsx`).

- [ ] **Step 5: Browser check**

`/settings` at 1280 and 390, by keyboard only: choose a store, Change store, open and Cancel a rename, Escape a rename, delete a label (accept the confirm) in the middle and at the end of the list, delete the last label.
Record `document.activeElement` after each; none is `BODY`.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/useRefocus.ts frontend/src/useRefocus.test.tsx frontend/src/pages/SettingsPage.tsx
git commit -m "Put keyboard focus back where an action left it through one hook, and move Settings onto it"
```

### Task 3: The Ingredients frame and the Staples view on Tailwind

**Files:**
- Modify: `frontend/src/pages/IngredientsPage.tsx` (the page root and column, the controls rows, the no-match line, `StaplesView`, `StapleGroup`, the Staples view's action)
- Create: `frontend/src/cardList.ts`
- Create: `frontend/src/pages/IngredientsStyles.test.tsx`
- Modify: `frontend/src/pages/IngredientsPage.test.tsx`
- Modify: `frontend/src/styles.css` (delete `.ingredients-layout`, `.pantry-add`, `.pantry-add input`, `.pantry-item`, `.pantry-item .name`, `.pantry-item.out .name`, `.pantry-item a.name:hover`, `.ingredients-controls`, `.ingredients-controls .searchbar`, `.searchbar` and its phone rule, `.page-note` (only this page uses it now), the phone's `.ingredients-controls .ingredients-switcher` and `.ingredients-switcher > button`, and the comments that described them)
- Modify: `frontend/src/styles.test.ts` (the "the Ingredients switcher on a phone" describe)

**Interfaces:**
- Consumes: `useRefocus` (Task 2); `ToggleGroup`'s `fill` (Task 1); `oldClassesIn`, `expectNoBrowserMargins` from `src/test/screenStyles.ts`; `below`, `PHONE`, `useMediaQuery`.
- Produces, in a new `src/cardList.ts`: `export const CARD_LIST = "m-0 flex list-none flex-col divide-y divide-border p-0"`, the classes of a list in a card, used by both pages from here on.
- Produces, in `IngredientsPage.tsx`: a `staples` `useAction()` and a `suggestions` `useAction()` in `IngredientsPage`, each clearing the other when it runs (Task 4 uses `suggestions`).
- Produces, in `IngredientsStyles.test.tsx`: the page-wide allow-list test "renders no old class but the ones its unmoved parts still own", per view, that Tasks 4 and 5 shrink.

Mapping:

| Old | New |
|---|---|
| `.ingredients-layout` | the page root: `max-w-xl` |
| the page's `action.error` Alert at the top (`mb-4`) | the Staples view's Alert, first in that view's part of the column, from the `staples` action |
| `LoadFailure` (default `mb-4`) | first in the page column, `className=""` |
| `.ingredients-controls` | `flex flex-wrap items-center gap-3` |
| `.ingredients-switcher` (phone: whole row, options by label) | `ToggleGroup fill={phone}`, `phone` from `useMediaQuery(below(PHONE))`; no class |
| `.searchbar` (280px, 0 on the phone) | the search `Input` `min-w-70 flex-1 phone:min-w-0` |
| `.list-status` (no ingredient or recipe matches) | `m-0 py-8 text-center text-sm text-muted-foreground` |
| `.page-note` (the Staples intro) | `m-0 text-sm text-muted-foreground` |
| `.pantry-add`, `.pantry-add input` | form `flex gap-2`; Input `min-w-0 flex-1` |
| `.ingredient-group` with its `h2` (Staples' groups) | `<Card as="section" aria-label={title}>` with `<CardHeader title={title} />` and a `CARD_LIST` list |
| `.pantry-item` | `<li className="flex items-center gap-4 py-2 first:pt-0 last:pb-0">` |
| `.pantry-item .name`, `.out .name`, `a.name:hover` | the staple-name `TextLink` (decided above) plus `min-w-0 flex-1 wrap-anywhere`, and `text-muted-foreground` when out of stock |

The staple's switch moves between the two cards when it flips, which remounts it: `setStock` asks `refocus` for that staple's switch (a ref map keyed by ingredient key, as Settings keeps its Rename buttons) before it shows the flip, and again before an undo.

- [ ] **Step 1: Write the failing tests**

In `IngredientsPage.test.tsx`'s staples describe:

```tsx
it("keeps keyboard focus on a staple's switch when it moves to the other group", async () => {
  // rice out of stock, PUT /api/pantry/:id answers
  const toggle = await screen.findByRole("switch", { name: "rice in stock" });
  await user.click(toggle);
  const moved = within(screen.getByRole("region", { name: "In stock" })).getByRole("switch", { name: "rice in stock" });
  expect(moved).toHaveFocus();
});

it("keeps keyboard focus on the switch when the server puts it back", async () => {
  // PUT /api/pantry/:id answers 502: rice is back in To restock, its switch focused
});

it("reports a failed switch in the Staples column, and clears it when the next action starts", async () => {
  // PUT 502, then a staple added: the alert is gone once the add starts
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("The server is having a moment.");
  expect(screen.getByRole("form", { name: "Add a staple" }).compareDocumentPosition(alert))
    .toBe(Node.DOCUMENT_POSITION_PRECEDING);
});

it("lets a long staple name wrap inside its row", async () => {
  // a staple named "Supercalifragilisticexpialidocious" + "flour"
  const name = await screen.findByRole("link", { name: longName });
  expect(name).toHaveClass("min-w-0", "wrap-anywhere");
});

it("draws an out-of-stock staple's name muted", async () => {
  expect(within(restock).getByRole("link", { name: "rice" })).toHaveClass("text-muted-foreground");
  expect(within(inStock).getByRole("link", { name: "salt" })).not.toHaveClass("text-muted-foreground");
});

it("lets the search shrink to a row of its own on a phone", async () => {
  // The switcher's fill is the design system's, measured in the Browser check, not pinned here.
  expect(screen.getByRole("searchbox", { name: "Search ingredients" })).toHaveClass("phone:min-w-0", "flex-1");
});
```

Give the add form `aria-label="Add a staple"` so it is a named form.
The existing "names a new staple in a design-system text control" and "searches in a design-system text control" tests stay as they are.

New `IngredientsStyles.test.tsx`, after `SettingsStyles.test.tsx`:

```tsx
describe("the Staples view", () => {
  it.each([
    ["staples to restock and in stock", list(staple("rice", false), staple("salt"))],
    ["no staples", list()],
    ["a search that finds none", ...],          // typed "zzz"
    ["a failed switch", ...],                   // PUT 502
  ])("draws with no old class, and no browser margins, with %s", async (_, ...) => {
    const main = screen.getByRole("main");
    expect(oldClassesIn(main)).toEqual(["page-header"]);
    expectNoBrowserMargins(main);
  });

  it("closes each group's card at the card's own padding", async () => {
    const rows = within(screen.getByRole("region", { name: "In stock" })).getAllByRole("listitem");
    expect(rows.at(-1)).toHaveClass("last:pb-0");
    expect(rows[0]).toHaveClass("first:pt-0");
  });
});

describe("the Ingredients page", () => {
  // The allow-list shrinks as each view moves: All and Needs a look keep
  // theirs until Tasks 4 and 5.
  it.each([
    ["All", "/ingredients?view=all", [/* the run's output after this task */]],
    ["Needs a look", "/ingredients?view=look", [/* the run's output after this task */]],
  ])("renders no old class but the ones its unmoved parts still own, in %s", ...);
});
```

The two literals are whatever All's rows and Needs a look's groups still render after this task; correct them to the run's output only if every extra name belongs to `IngredientRow`, `LookView`, `SuggestionRow` or `RecipeAttentionList`.

In `styles.test.ts`, "the Ingredients switcher on a phone" keeps only "has no rule left for the old segmented track", and gains:

```ts
it("has no rule left for the Ingredients frame or its staples", () => {
  expect(css).not.toMatch(/\.(ingredients-layout|ingredients-controls|ingredients-switcher|pantry-add|pantry-item|searchbar|page-note)\b/);
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/pages/IngredientsPage.test.tsx src/pages/IngredientsStyles.test.tsx src/styles.test.ts`
Expected: the new tests FAIL (focus on `BODY`, the alert at the page top, old classes found, rules present).

- [ ] **Step 3: Move the markup, delete the rules**

Apply the mapping and the decided markup.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass, including the staples, views and stock tests unchanged.

- [ ] **Step 5: Browser check**

`/ingredients` on Staples with staples to restock and in stock (the long name among them), with none, with a search that finds none, with a switch the server refuses, with an add the server refuses, and with the load failed and with a refresh failed.
Flip a switch by keyboard (Space) in each direction and record the focus.
Measure at 390 and at 360: the switcher's width equals the controls row's, every option is one line (its height equals the track's inner height), and the search is the row's full width under it; at 1280 the switcher and the search share one row.
Measure the add form's field and Add button bottoms (equal), the gap between the two group cards (16px), and the last row's bottom to its card's inner bottom (the card's padding).

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Lay out the Ingredients page and its Staples view in Tailwind"
```

### Task 4: All and Needs a look by ingredient on Tailwind, problems as Badges

**Files:**
- Modify: `frontend/src/pages/IngredientsPage.tsx` (`IngredientRow`, the All view, `LookView`)
- Modify: `frontend/src/components/SuggestionRow.tsx`
- Modify: `frontend/src/pages/IngredientPage.tsx` (the "Might be the same as" card only: its list, now that a suggestion is a list item)
- Modify: `frontend/src/pages/IngredientsPage.test.tsx`, `frontend/src/pages/IngredientPage.test.tsx`, `frontend/src/pages/IngredientsStyles.test.tsx`
- Modify: `frontend/src/styles.css` (delete `.ingredient-entry` and its `:hover`, `.name`, `.meta`, `.tags` rules, `.ingredient-entry .note-mark`, `.ingredient-group h2`, `.suggestion-row`, `.suggestion-row .answers`, the three `.suggestions-card .suggestion-row` rules, and their comments)
- Modify: `frontend/src/styles.test.ts` (the "a row on the Ingredients page" describe and the suggested-merges test of "an ingredient's panels")

**Interfaces:**
- Consumes: `CARD_LIST`, the `suggestions` action (Task 3); `useRefocus` (Task 2); `Badge` (one line, Task 1).
- Produces: `SuggestionRow` renders an `<li>` (its callers put it in a `CARD_LIST` list) and takes `dismissRef?: Ref<HTMLButtonElement>` for its "Not the same" button, so a caller can move focus to it.

Mapping:

| Old | New |
|---|---|
| the All view's bare rows | `<Card as="section" aria-label="All ingredients">` holding a `CARD_LIST` list |
| `.ingredient-group` with its `h2` (Needs a look's groups) | `<Card as="section" aria-label={heading}>` with `CardHeader` and a `CARD_LIST` list |
| `.ingredient-entry` (the whole row is the link) | `<li className="py-1 first:pt-0 last:pb-0">` holding the `Link` `-mx-2 flex flex-col gap-1 rounded-md px-2 py-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring` |
| `.name` with the `NoteBadge` (`.ingredient-entry .note-mark`) | `flex min-w-0 items-center gap-1.5 text-sm font-medium wrap-anywhere` |
| `.meta` | `text-sm text-muted-foreground wrap-anywhere` |
| `.tags`, `.issue-tag` | `flex flex-wrap gap-1.5` of `<Badge variant="warning">` |
| `.suggestion-row` | `<li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">`; question `min-w-0 text-sm wrap-anywhere`; answers `flex shrink-0 gap-2` |
| `.suggestions-card .suggestion-row*` (the ingredient page's card) | gone: the same `CARD_LIST` list in that card's column needs no override |
| "Nothing needs a look" EmptyState | unchanged: it fills the view |

Turning a merge down removes its row once the list reloads: `dismiss` asks `refocus` for the next suggestion's "Not the same", else the previous one's, else the selected option of the "Show" switcher.
Its failure shows first in the "Might be the same" card's column, from the `suggestions` action.
On the ingredient page this task changes only the card's list; Task 8 gives that card its focus rule, and Task 6 its own action.

- [ ] **Step 1: Write the failing tests**

In `IngredientsPage.test.tsx`:

```tsx
it("lists every ingredient in one card, each row a link to its page", async () => {
  const card = await screen.findByRole("region", { name: "All ingredients" });
  expect(within(card).getAllByRole("listitem")).toHaveLength(3);
  expect(within(card).getByRole("link", { name: /cumin/ })).toHaveAttribute("href", "/ingredients/cumin");
});

it("names each problem in its own badge", async () => {
  // cumin with problems ["no_match", "merge"]
  const row = within(screen.getByRole("region", { name: "All ingredients" })).getByRole("link", { name: /cumin/ });
  expect(within(row).getByText("no match")).toBeInTheDocument();
  expect(within(row).getByText("might be a duplicate")).toBeInTheDocument();
});

it("lets a long ingredient name wrap inside its row", ...);   // name and meta both min-w-0 wrap-anywhere

it("keeps keyboard focus in the suggestions when one is turned down", async () => {
  // two suggestions; Not the same on the first; reload drops it
  expect(screen.getByRole("button", { name: "Not the same" })).toHaveFocus();
});

it("moves focus to the Show switcher when the last suggestion is turned down", ...);

it("reports a merge that could not be turned down in its card", async () => {
  // POST dismiss 502: the alert is inside the "Might be the same" region, before its list
});
```

In `IngredientPage.test.tsx`'s suggested merges describe: "lists what it might be the same as" finds the rows with `within(card).getAllByRole("listitem")`.

In `IngredientsStyles.test.tsx`:

```tsx
describe("the All view", () => {
  it.each([["three ingredients, one with a note and two problems"], ["a search that finds none"]])
    ("draws with no old class but the note's mark, and no browser margins, with %s", ...);
  // expect(oldClassesIn(main)).toEqual(["note-mark", "page-header"]) with the note, ["page-header"] without
});

describe("Needs a look, by ingredient", () => {
  it.each([["suggestions and all three groups"], ["nothing to look at"], ["a dismissal refused"]])
    ("draws with no old class, and no browser margins, with %s", ...);
});
```

The page-wide allow-list test's All literal becomes `["note-mark", "page-header"]`; its Needs a look literal keeps only what `RecipeAttentionList` renders (Task 5).
In `styles.test.ts`: "a row on the Ingredients page" becomes `it("has no rule left for the All and Needs a look rows")`: no `.ingredient-entry`, `.ingredient-group`, `.suggestion-row` or `.suggestions-card` selector; the suggestions test in "an ingredient's panels" goes.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/pages/IngredientsPage.test.tsx src/pages/IngredientPage.test.tsx src/pages/IngredientsStyles.test.tsx src/styles.test.ts`
Expected: the new tests FAIL.

- [ ] **Step 3: Move the markup, delete the rules**

Apply the mapping.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass, including the views, search and suggested-merge tests unchanged.

- [ ] **Step 5: Browser check**

`/ingredients?view=all` with a long name, a note and two problems on one row; `/ingredients?view=look` by ingredient with two suggestions and all three groups, with nothing to look at, and with a dismissal refused; `/ingredients/:key` with two suggestions.
Hover and keyboard-focus a row: the hover fill and the ring sit inside the card with even space on both sides.
Badges: 22px tall, one line each, wrapping as a group under the meta line at 390.
Turn a merge down by keyboard, then the last one, and record the focus each time.
At 390 a suggestion's question takes its own line and both answers share the next, each 44px.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Lay out All and Needs a look in Tailwind, an ingredient's problems as Badges"
```

### Task 5: Needs a look by recipe on Tailwind

**Files:**
- Modify: `frontend/src/components/RecipeAttentionList.tsx`
- Modify: `frontend/src/pages/IngredientsPage.tsx` (`LookByRecipe`: its no-match line and load failure)
- Modify: `frontend/src/pages/IngredientsPage.test.tsx` (the by-recipe describe's `.attention-recipe` and `.issue-tag` queries), `frontend/src/pages/IngredientsStyles.test.tsx`
- Modify: `frontend/src/styles.css` (delete `.attention-recipe`, `.attention-title`, `.attention-title a`, `.attention-title a:hover`, `.attention-coverage`, `.attention-groups`, `.attention-heading`, `.attention-items`, `.attention-items li`, `.attention-items a`, `.attention-items .issue-tag`, and the phone's `.attention-recipe` and `.attention-groups`, with their comments; the comment on `.issue-tag` stops naming the "needs a look" fold)
- Modify: `frontend/src/styles.test.ts` (the "Needs a look's recipe cards" describe)

**Interfaces:**
- Consumes: nothing from Tasks 3 and 4 beyond the page's no-match classes: each recipe is its own card.
- Produces: `RecipeAttentionList` renders one `<Card as="article" aria-labelledby={titleId}>` per recipe, whose title link has `id={titleId}`, so a test finds a recipe's entry with `getByRole("article", { name: title })`.

Mapping:

| Old | New |
|---|---|
| the list of entries | `flex flex-col gap-3` |
| `.attention-recipe` (2fr and 3fr columns; one column on the phone) | `Card as="article"` with `grid grid-cols-5 items-start gap-4 phone:grid-cols-1 phone:gap-2` |
| `.attention-title` | `col-span-2 flex min-w-0 flex-col gap-0.5 phone:col-span-1` |
| `.attention-title a` | `TextLink` (router `Link`) with `font-medium wrap-anywhere` |
| `.attention-coverage` | `text-sm text-muted-foreground` |
| `.attention-groups` (and the phone's 4px more) | `col-span-3 flex min-w-0 flex-col gap-4 phone:col-span-1 phone:mt-1` |
| `.attention-heading` | `m-0 mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase` |
| `.attention-items` | `m-0 flex list-none flex-col gap-2 p-0` |
| `.attention-items li` | `flex items-baseline justify-between gap-3` |
| `.attention-items a` | `TextLink` with `min-w-0 text-sm wrap-anywhere` |
| `.issue-tag` (nowrap) | `<Badge variant="warning" className="shrink-0">` |
| `list-status` "No recipes match" | the page's no-match classes (Task 3) |
| `LoadFailure` | `className=""` |

- [ ] **Step 1: Write the failing tests**

In the by-recipe describe, `entryFor(title)` becomes `screen.findByRole("article", { name: title })`, and `groups()` reads each row's reason with `within(li).getByText(...)` through the row's last child rather than `.issue-tag`:

```tsx
.map((li) => [within(li).getByRole("link").textContent ?? "", li.lastElementChild?.textContent ?? ""])
```

New:

```tsx
it("splits every recipe's card at the same place, and stacks it on a phone", async () => {
  const entry = await entryFor("Banana bread");
  expect(entry).toHaveClass("grid", "grid-cols-5", "phone:grid-cols-1");
  const title = within(entry).getByRole("link", { name: "Banana bread" }).parentElement!;
  expect(title).toHaveClass("col-span-2", "min-w-0", "phone:col-span-1");
  expect(title.nextElementSibling).toHaveClass("col-span-3", "min-w-0", "phone:col-span-1");
});

it("lets a long recipe title wrap inside its card", ...);  // "The " + "Longest".repeat(6) + ...
```

In `IngredientsStyles.test.tsx`:

```tsx
describe("Needs a look, by recipe", () => {
  it.each([["two recipes"], ["none to look at"], ["a search that finds none"], ["a failed load"]])
    ("draws with no old class, and no browser margins, with %s", ...);
});
```

The page-wide allow-list for Needs a look becomes `["page-header"]` in both groupings.
In `styles.test.ts`, "Needs a look's recipe cards" becomes `it("has no rule left for Needs a look's recipe cards")`: no `.attention-` selector.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/pages/IngredientsPage.test.tsx src/pages/IngredientsStyles.test.tsx src/styles.test.ts`
Expected: the new and rewritten tests FAIL (no `article` role, old classes found, rules present).

- [ ] **Step 3: Move the markup, delete the rules**

Apply the mapping.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass, including every by-recipe test's assertions unchanged apart from how they find an entry.

- [ ] **Step 5: Browser check**

`/ingredients?view=look` by recipe with four recipes (one with the long title, one held up on both sides, one with no serving count), with none, with a search that finds none, with a failed load.
Measure at 1280: the left edge of every card's first list is the same x within 0.5px, and every badge's right edge is the card's content edge.
At 720 and 721 (a 721px context): stacked at 720, two columns at 721.
At 390: the title over its lists, 4px further off the summary than the lists' own gap, badges one line each.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Lay out Needs a look by recipe in Tailwind, a card for each recipe"
```

### Task 6: The ingredient page's frame, Note, Pantry and store cards on Tailwind

**Files:**
- Modify: `frontend/src/pages/IngredientPage.tsx` (the page root and column, "Also called", the merged banner, the refresh failure, `change`, the per-card actions, `IngredientNote`, the Pantry and "At your store" cards, the "Same as another ingredient…" button)
- Create: `frontend/src/pages/IngredientStyles.test.tsx`
- Modify: `frontend/src/pages/IngredientPage.test.tsx`
- Modify: `frontend/src/styles.css` (delete `.ingredient-layout`, `.ingredient-layout section + section`, `.also-called`, `.merged-name`, `.ingredient-merge`, `.note-input`, `.ingredient-note`, `.ingredient-note .fact-actions`, and their comments)

**Interfaces:**
- Consumes: `useRefocus` (Task 2); `Textarea` `autoGrow` `maxRows` (Task 1).
- Produces, in `IngredientPage.tsx`:
  - `type CardName = "page" | "note" | "pantry" | "store" | "nutrition" | "usedIn" | "suggestions"` and one `useAction()` per name, held in a `Record<CardName, Action>`.
  - `change(card: CardName, write: () => Promise<unknown>, then?: () => HTMLElement | null | undefined): Promise<boolean>`: clears every card's error and the "Now shops as" notice, closes any picker, runs `write` on that card's action, and on success asks `refocus(then)` (when given) and reloads.
  - `FACTS = "flex flex-col gap-3"` (a card's column) and `ACTIONS = "flex flex-wrap gap-2"` (a row of a card's buttons), module-local, for Task 7.
- Removes: `useAutoGrow` from this page (the hook stays for the recipe form until Phase 6).

Mapping:

| Old | New |
|---|---|
| `.ingredient-layout`, `section + section` | the page root `max-w-xl`; under the header one `flex flex-col gap-4` column |
| `.also-called`, `.merged-name` | first in the column: `m-0 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground`; each name `inline-flex items-center gap-1.5 font-medium text-foreground wrap-anywhere` with its Unmerge |
| the merged banner Alert (`mb-4`) | `max-w-none`, next in the column |
| the page's `action.error` Alert at the top | the `page` action's Alert (an unmerge that failed), next in the column |
| a refresh that failed (shown nowhere) | `LoadFailure showing className=""` next in the column, when `error && data` |
| `IngredientNote` `.ingredient-facts.ingredient-note`, `.note-input` | `FACTS` column: the note's error, `<Textarea autoGrow rows={2} maxRows={10} aria-label="Note" aria-describedby={hintId}>`, the hint `<p id={hintId} className="m-0 text-sm text-muted-foreground">`, and Save note `self-start` |
| the Pantry card's `.ingredient-facts` | `FACTS`: its error, then `flex flex-wrap items-center gap-3` holding Keep stocked, or the Switch and Stop keeping stocked |
| "At your store" `.fact`, `.what`, `.detail`, `.chosen-by`, `.fact.muted`, `.fact-actions` | `FACTS`: its error, `<p className="m-0 flex min-w-0 flex-col gap-0.5 text-sm">` with the description `font-medium wrap-anywhere` and the detail `text-muted-foreground`, "your pick" `text-success-text`; the not-priced sentence `m-0 text-sm text-muted-foreground`; `ACTIONS` |
| `.ingredient-merge` | "Same as another ingredient…" last in the column, `self-start` |

Save note is `aria-disabled` while unchanged or saving, its click returning early then.
After a save the note box remounts (it is keyed by the saved note), losing any state of its own, so the page owns the request: `IngredientNote` takes `saveRef: Ref<HTMLButtonElement>` for its Save note, and the page's `change("note", ..., () => saveRef.current)` asks for it.

Where focus goes after each action of these cards (a ref for each target):

| Action | Focus after |
|---|---|
| Keep stocked | the In stock switch |
| Stop keeping stocked | Keep stocked (or the Staples view, when it navigates) |
| the In stock switch | stays on it (it does not remount) |
| Don't price this | Back to automatic |
| Back to automatic | Change product |
| Save note | Save note |

- [ ] **Step 1: Write the failing tests**

In `IngredientPage.test.tsx`:

```tsx
it("saves the ingredient's note, and only once it has changed", ...);
// as now, but `expect(save).toHaveAttribute("aria-disabled", "true")` for the unchanged note,
// a click on it sends nothing, and after the save `screen.getByRole("button", { name: "Save note" })` has focus

it("says under the note box where the note is shown", async () => {
  expect(await screen.findByRole("textbox", { name: "Note" })).toHaveAccessibleDescription(
    "Shown as a (!) beside this ingredient in every recipe and on the grocery list.",
  );
});

it.each([
  ["Keep stocked", "switch", "In stock"],
  ["Stop keeping stocked", "button", "Keep stocked"],
  ["Don’t price this", "button", "Back to automatic"],
  ["Back to automatic", "button", "Change product"],
])("keeps keyboard focus in its card after %s", async (pressed, role, name) => {
  // the backend answers the write, and the reload returns the state after it
  await user.click(screen.getByRole("button", { name: pressed }));
  await waitFor(() => expect(screen.getByRole(role, { name })).toHaveFocus());
});

it("reports each card's failure in that card, and clears it when another action starts", async () => {
  // PUT pantry 502 on Keep stocked: an alert inside the "Pantry" region, first in its column
  // then Don't price this (answers): the Pantry alert is gone
});

it("keeps the ingredient on screen when a refresh fails", async () => {
  // GET /api/ingredients/:key answers, then 503 on the reload after Keep stocked
  expect(await screen.findByText(/Showing the last version that loaded/)).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Pantry" })).toBeInTheDocument();
});

it("lets a long product description and a long ingredient name wrap inside their card", ...);
```

New `IngredientStyles.test.tsx`, after `SettingsStyles.test.tsx`:

```tsx
describe("the ingredient page's frame and first cards", () => {
  it.each([
    ["a staple with a note, two merged names and a picked product", ...],
    ["no staple, pricing off", ...],
    ["a product not priced", ...],
    ["the merged banner and a refresh that failed", ...],
    ["a pantry change refused", ...],
  ])("draws the Note, Pantry and store cards with no old class, and no browser margins, with %s", async () => {
    for (const name of ["Note", "Pantry", "At your store"]) {
      const card = screen.queryByRole("region", { name });
      if (!card) continue;
      expect(oldClassesIn(card)).toEqual([]);
      expectNoBrowserMargins(card);
    }
  });
});

describe("the ingredient page", () => {
  // Shrinks to ["page-header"] in Task 8, once Nutrition, Used in and the dialogs have moved.
  it("renders no old class but the ones its unmoved cards still own", async () => {
    expect(oldClassesIn(screen.getByRole("main"))).toEqual([/* the run's output after this task */]);
  });
});
```

The literal is whatever the Nutrition and Used in cards still render; correct it to the run's output only if every extra name belongs to them.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/pages/IngredientPage.test.tsx src/pages/IngredientStyles.test.tsx`
Expected: the new tests FAIL (focus on `BODY`, the alert at the page top, no refresh notice, old classes found).

- [ ] **Step 3: Move the markup, delete the rules**

Apply the mapping and the focus table.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass, including the staple, product, missing-ingredient and redirect tests unchanged.

- [ ] **Step 5: Browser check**

`/ingredients/:key` as a staple with a note, two merged names and a picked product (the long description); with no staple and pricing off; with a product automatic, not priced, unpriced; with the merged banner; with a refresh that failed; with each card's action refused.
By keyboard, press every action in the focus table and record the focus.
Type fifteen lines into the note: measure its height growing line by line to ten lines, then holding while the text scrolls; at 390 the same with 16px text.
Measure the gap between cards (16px), "Also called" wrapping at 390 with its Unmerge buttons whole, and the Pantry row's Switch and button sharing a centre line.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Lay out an ingredient's page, Note, Pantry and store cards in Tailwind, each card reporting its own failure"
```

### Task 7: The Nutrition and Used in cards, the line fixer and reading lines again on Tailwind

**Files:**
- Modify: `frontend/src/pages/IngredientPage.tsx` (the Nutrition and Used in cards, the read-again dialog)
- Modify: `frontend/src/components/LineFixer.tsx`
- Modify: `frontend/src/pages/IngredientPage.test.tsx`, `frontend/src/pages/IngredientStyles.test.tsx`
- Modify: `frontend/src/styles.css` (delete `.ingredient-facts`, `.ingredient-facts .fact`, `.fact .what`, `.fact .detail` with `.ingredient-facts .muted`, `.fact .for`, `.fact .chosen-by`, `.fact-actions`, `.ingredient-foods`, `.ingredient-lines` and its `li`, `.recipe`, `.line`, `.line a`, `.line a:hover`, `.line-fixer`, `.line-fixer-fields` and its `input` and phone rules, `.source-line`, `.reread-list` and its `li`, `.before`, `.unchanged`, with their comments)
- Modify: `frontend/src/styles.test.ts` (the "an ingredient's panels" describe)

**Interfaces:**
- Consumes: `change`, `CardName`, `FACTS`, `ACTIONS` (Task 6); `CARD_LIST` (Task 3); `useRefocus` (Task 2).
- Produces: `LineFixer` takes `firstFieldRef?: Ref<HTMLInputElement>` (its Quantity field), and its Save is `aria-disabled` while saving.

Mapping:

| Old | New |
|---|---|
| `.ingredient-foods` | a `CARD_LIST` list; each food `<li role="group" aria-label={label}>` (the role stays, as tests and screen readers find a food by it) with `FACTS` and `py-3 first:pt-0 last:pb-0` |
| `.fact .for` | `text-sm text-muted-foreground` |
| a food's `.fact`, `.what`, `.detail`, `.chosen-by`, `.muted` | as the store's fact (Task 6); "your choice" `text-success-text` |
| `.ingredient-lines`, `li` | a `CARD_LIST` list; each line `<li className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">` |
| `.recipe` | `text-sm text-muted-foreground wrap-anywhere` |
| `.line`, `.line a` | `flex items-center gap-2`: a `min-w-0 flex-1 flex flex-wrap items-baseline gap-x-2 gap-y-1` holding the `TextLink` (`text-sm wrap-anywhere`) and its `Badge variant="warning"`, then Fix `shrink-0`, so every Fix sits at the row's end |
| `.empty-note` ("No recipe uses it") | `m-0 text-sm text-muted-foreground` |
| the "Now shops as" Alert (`mb-4`) | first in the Used in column; its links `TextLink` |
| `.line-fixer` | form `flex flex-col gap-2` |
| `.line-fixer-fields` (1fr 1fr 3fr; on the phone the name across the top) | `grid grid-cols-5 gap-2 phone:grid-cols-2`; Quantity and Unit as they are, Name `col-span-3 phone:col-span-2 phone:row-start-1` |
| `.source-line` | `m-0 text-sm text-muted-foreground wrap-anywhere` |
| `.fact-actions` (the fixer's) | `ACTIONS` |
| `.reread-list`, `li`, `.before`, `.after`, `.unchanged` | `m-0 flex list-none flex-col gap-2.5 p-0`; each `li` `flex flex-col gap-0.5 text-sm`; before `text-muted-foreground`; after `flex items-center gap-1.5` with `<ArrowRight aria-hidden="true" />` in place of "→"; unchanged `text-muted-foreground` |

Where focus goes:

| Action | Focus after |
|---|---|
| Fix | the fixer's Quantity field |
| the fixer's Cancel, or Escape in it | that line's Fix |
| the fixer's Save, the line still this ingredient's | that line's Fix |
| the fixer's Save, the line moved | the first link in "Now shops as" |
| It doesn't count | that food's Back to default |
| Back to default | that food's It doesn't count |
| Save changes in the read-again dialog | Read all lines again, or when it is gone the first link in "Now shops as", else the first Fix |

The fixer's error and the read-again save's error show first in the Used in column (`usedIn`); a food's in the Nutrition column (`nutrition`).

- [ ] **Step 1: Write the failing tests**

In `IngredientPage.test.tsx`'s fixing describe:

```tsx
it("puts keyboard focus in the fixer when it opens, and back on Fix when it closes", async () => {
  await user.click(screen.getByRole("button", { name: "Fix" }));
  expect(screen.getByRole("textbox", { name: "Quantity" })).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("button", { name: "Fix" })).toHaveFocus();
});

it("keeps keyboard focus on Save while the line saves", async () => {
  // PUT lines held open: Save is aria-disabled and focused; a second click sends nothing
});

it("gives a line's name the whole width on a phone, above its amount", async () => {
  const name = screen.getByRole("textbox", { name: "Name" });
  expect(name).toHaveClass("col-span-3", "phone:col-span-2", "phone:row-start-1");
  expect(name.parentElement).toHaveClass("grid-cols-5", "phone:grid-cols-2");
});

it("ends every line with its Fix, whatever the line says", ...);
// each Fix is the last child of its row's line, after the box holding the link and badge

it.each([["It doesn’t count", "Back to default"], ["Back to default", "It doesn’t count"]])
  ("keeps keyboard focus in the food's row after %s", ...);

it("says a line read again is unchanged, apart from the lines that changed", ...);
// the dialog: "unchanged" beside an unchanged line, and the changed line's new reading
```

In `IngredientStyles.test.tsx`, `describe("the Nutrition and Used in cards")` with "draws with no old class, and no browser margins" over: one food; a food and a cooked food, one picked and one unused; lines with and without issues; a fixer open with the website's line and a refused quantity; no lines (a staple only); and `describe("the read-again dialog")` over the dialog with changed and unchanged lines, finding it by `getByRole("dialog", { name: "Read the lines again" })`.
The page's allow-list literal drops every name these two cards owned.
In `styles.test.ts`, "an ingredient's panels" becomes `it("has no rule left for an ingredient's facts, lines or fixer")`: no `.ingredient-facts`, `.fact`, `.ingredient-foods`, `.ingredient-lines`, `.line-fixer`, `.source-line` or `.reread-list` selector; its merge-question test stays for Task 8.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/pages/IngredientPage.test.tsx src/pages/IngredientStyles.test.tsx src/styles.test.ts`
Expected: the new tests FAIL.

- [ ] **Step 3: Move the markup, delete the rules**

Apply the mapping and the focus table.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass, including every food, fixing and read-again test's assertions unchanged.

- [ ] **Step 5: Browser check**

`/ingredients/:key` with one food and with two (one cooked, one picked, one unused); five lines with issues and without, one line's recipe the long title, one line's name a 40-character word; the fixer open on each width with the website's line and a refused quantity; the read-again dialog with changed and unchanged lines; no lines.
By keyboard, press every action in the focus table and record the focus.
Measure at 1280: every Fix's right edge equal; at 390: the fixer's Name the form's width above Quantity and Unit, each half the width less the gap.
The dialog at 390 is the bottom sheet, its list clear of its title and footer at the component's spacing.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Lay out an ingredient's Nutrition and Used in cards, the line fixer and reading lines again in Tailwind"
```

### Task 8: Merging and unmerging on Tailwind, with focus kept

**Files:**
- Modify: `frontend/src/components/MergeDialog.tsx` (`MergePreviewPanel`, `ConflictLine`, the Merge button)
- Modify: `frontend/src/pages/IngredientPage.tsx` (the unmerge dialog, the Unmerge buttons, the suggestions card's action)
- Modify: `frontend/src/components/MergeDialog.test.tsx`, `frontend/src/pages/IngredientPage.test.tsx`, `frontend/src/pages/IngredientStyles.test.tsx`
- Modify: `frontend/src/styles.css` (delete `.merge-preview`, `.merge-head`, `.merge-head button`, `.merge-title`, `.merge-changes`, `.merge-changes > li:has([role="radiogroup"])`, with their comments)
- Modify: `frontend/src/styles.test.ts` (the merge-question test of "an ingredient's panels")

**Interfaces:**
- Consumes: `change`, the `page` and `suggestions` actions (Task 6); `useRefocus` (Task 2); `SuggestionRow`'s `dismissRef` (Task 4).

Mapping:

| Old | New |
|---|---|
| `.merge-preview` | `flex flex-col gap-3` |
| `.merge-head`, `.merge-head button` | `flex items-center justify-between gap-3`; Swap `shrink-0` |
| `.merge-title` | `m-0 min-w-0 font-medium wrap-anywhere` |
| `.merge-changes` (bulleted) | `m-0 flex list-none flex-col gap-2 p-0 text-sm`, without bullets |
| `li:has([role="radiogroup"])` (20px further off) | `ConflictLine`'s question `li` carries `mt-5` itself |
| `.modal-note` "Looking…" in the preview | `m-0 text-sm text-muted-foreground` |
| the picker step (`.modal-search`, `.modal-list`, `.modal-food`, `.modal-note`, `.description`) | unchanged, with the other pickers until Recipe detail |
| the unmerge dialog's `<p>` | `m-0` |
| Merge `disabled={!ready \|\| merging}` | `disabled={!ready}` and `aria-disabled={merging \|\| undefined}`, `run` returning early while merging |

Where focus goes:

| Action | Focus after |
|---|---|
| Unmerge (a name beside "Also called") | the next name's Unmerge, else the previous one's, else "Same as another ingredient…" |
| the banner's Unmerge | "Same as another ingredient…" |
| Not the same (the page's suggestions card) | as on the list (Task 4), with "Same as another ingredient…" last |

The unmerge confirmation is a dialog, which returns focus to the button that opened it; when that button is gone after the unmerge, `useRefocus` (requested on confirm) moves it on, since the dialog's return lands nowhere.

- [ ] **Step 1: Write the failing tests**

In `MergeDialog.test.tsx`:

```tsx
it("keeps keyboard focus on Merge while it merges", async () => {
  // POST merge held open: Merge is aria-disabled and focused; a second click sends nothing
});
it("stands each question further off the answers above it than its answers stand apart", async () => {
  const question = screen.getByRole("radiogroup", { name: "Which staple to keep?" });
  expect(question.closest("li")).toHaveClass("mt-5");
});
```

In `IngredientPage.test.tsx`'s unmerging describe:

```tsx
it.each([
  ["the first of two names", "Unmerge ground cumin", "Unmerge cumin seed"],
  ["the only name", "Unmerge ground cumin", "Same as another ingredient…"],
])("keeps keyboard focus on the page after unmerging %s", ...);
it("moves focus to Same as another ingredient after the banner's Unmerge", ...);
it("keeps keyboard focus in the suggestions card when one is turned down", ...);
```

In `IngredientStyles.test.tsx`: `describe("merging and unmerging")` with "draws with no old class, and no browser margins" over the merge preview (with a staple question and a kept product), a merge that failed, and the unmerge dialog; and the picker step with `oldClassesIn(dialog)` equal to `["description", "modal-food", "modal-list", "modal-search"]` (and `"modal-note"` when nothing matches).
The page's allow-list becomes `["page-header"]`, and a new test runs `expectNoBrowserMargins(screen.getByRole("main"))` over the page with every card showing.
In `styles.test.ts`: the merge-question test goes, and `it("has no rule left for the merge preview")`: no `.merge-` selector.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/components/MergeDialog.test.tsx src/pages/IngredientPage.test.tsx src/pages/IngredientStyles.test.tsx src/styles.test.ts`
Expected: the new tests FAIL.

- [ ] **Step 3: Move the markup, delete the rules**

Apply the mapping and the focus table.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass, including every MergeDialog and unmerging test's assertions unchanged.

- [ ] **Step 5: Browser check**

The merge dialog from "Same as another ingredient…" (the picker, a search with no match, a preview with recipes, a staple question and a kept product, a swap, a merge refused), from a suggestion, and from `?merge=`; the unmerge dialog from a name and from the banner; at 390 as a sheet.
By keyboard: merge, unmerge each way, turn a suggestion down, and record the focus.
Look at the question's space above it against the answers' gap, and the preview's text against the dialog's title.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Lay out merging and unmerging in Tailwind, keeping keyboard focus through both"
```

### Task 9: Verify both screens, then release

**Files:**
- No committed files beyond fixes.

- [ ] **Step 1: Nothing of the old Ingredients rules is left**

Run: `cd frontend && grep -nE '\.(ingredients-layout|ingredients-controls|ingredients-switcher|pantry-add|pantry-item|searchbar|page-note|ingredient-(entry|group|layout|facts|foods|lines|note|merge)|suggestion-row|suggestions-card|attention-|also-called|merged-name|note-input|fact|line-fixer|source-line|reread-list|merge-(preview|head|title|changes))' src/styles.css; grep -nE 'className="[^"]*\b(list-status|empty-note|issue-tag|page-note)\b' src/pages/IngredientsPage.tsx src/pages/IngredientPage.tsx src/components/{SuggestionRow,RecipeAttentionList,LineFixer,MergeDialog}.tsx`
Expected: both print nothing; `IngredientsStyles.test.tsx` and `IngredientStyles.test.tsx` pass with their final allow-lists.

- [ ] **Step 2: Both screens in the browser**

The Browser check over every state Tasks 3 to 8 listed, in the five contexts.
Then `/settings` and `/recipes/:id` once more at 1280 and 390, since `useRefocus`, the Badge and the shared `.issue-tag`, `.note-mark` and picker rules meet there.
Anything off is fixed and shot again; the report lists each state with its screenshots and every focus target recorded.

- [ ] **Step 3: Final checks**

Run the Verification, then `npm run build 2>&1 | grep -E 'assets/index-[^ ]+\.js'` and put the main bundle's gzip size in the report, beside Phase 2's, for the record.

- [ ] **Step 4: Release**

This step runs after the final whole-branch review and its fix wave.
- Push `design-system-phase-3` and open the pull request against `main`: the 0.6.0 upgrade and what it added, `useRefocus` and Settings moving onto it, the mapping for both screens, the focus and error-placement changes, the shared classes left for later phases, and where the screenshots are.
- Wait for CI (`test` and `frontend-image`) to pass, then merge with a merge commit (`gh pr merge --merge`), as #46 was.
- Watch the `build`, `merge` and `trigger-deploy` jobs on `main` to success (`gh run watch`).
  `trigger-deploy` only opens a pull request in `rudehn/home-server`; it deploys nothing by itself.
- Find it (`gh pr list -R rudehn/home-server --search "Deploy recipes <first 7 of the merge sha> in:title"`), wait for its checks (`gh pr checks <n> -R rudehn/home-server --watch`), and merge it with a squash (`gh pr merge <n> -R rudehn/home-server --squash`), as #84 was.
- Once the stack has rolled, load https://meals.werewolf-orfe.ts.net/ingredients (each view) and one ingredient's page at 390 and 1280, light and dark, and check they show the new cards; open a Fix and Cancel it, and change nothing.
- Write `/Users/nathanrude/Development/recipes/.superpowers/design-system-phase-3-followups.md` in the shape of Phase 2's: what shipped, the rulings made, and what is open.
- Clean up without pulling in the owner's checkout: `git -C /Users/nathanrude/Development/recipes worktree remove ../recipes-ds`; `git -C /Users/nathanrude/Development/recipes fetch --prune origin`; check `git -C /Users/nathanrude/Development/recipes merge-base --is-ancestor design-system-phase-3 origin/main`, then `git -C /Users/nathanrude/Development/recipes branch -D design-system-phase-3`; `git push origin --delete design-system-phase-3` if GitHub has not deleted it.
  Do not run `git pull` there: the owner's uncommitted `TODO.md` lives in that checkout.

---

## Design-system additions (`@rudehn/ui` 0.6.0)

Three general pieces these screens need and the other apps will too; each is its own changeset, Storybook story, visual baseline and unit test, through `rudehn/design-system`'s own plan and review, published before Task 1.

1. **`Textarea` `autoGrow` and `maxRows`:** the field grows with its text from `rows` lines to `maxRows` lines (10 by default), then scrolls; it cannot be resized by hand; it is measured again when its width changes (a `ResizeObserver`, since `field-sizing: content` is not in every browser recipes is opened in), and at 16px touch text the cap is still `maxRows` lines.
   Recipes' ingredient note uses it here, and the recipe form's description can drop `useAutoGrow` and `.description-input` in Phase 6.
   Fallback: keep `useAutoGrow` and cap the note with `max-h-60`, which is ten lines only at 14px text.
2. **`ToggleGroup` `fill`:** the group takes its container's width, and each option starts at its label's width and takes an equal share of what is left (`flex: 1 1 auto`), so a long label ("Needs a look 45") stays on one line where equal thirds would break it.
   Fallback: `className="phone:w-full phone:*:flex-auto"` on the group, which reaches into the design system's children.
3. **`Badge` keeps its label on one line** (`whitespace-nowrap`), as Button's has since 0.4.0: the Badge is a fixed 22px tall, so a label that wraps spills out of it; a row of badges should wrap the row instead.
   Fallback: `className="whitespace-nowrap"` on each Badge.

Considered and not proposed: a quiet `TextLink` tone for a list of names (used once here, done with `className`; worth proposing if another app wants it), a list-row component (rows are layout, written in Tailwind as Settings' are), and a picker list (moves with the pickers in Recipe detail, where all three are in scope).
