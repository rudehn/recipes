# Recipes design system Phase 1 (shared controls) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every shared component in `frontend/src/components/ui` is replaced by its `@rudehn/ui` 0.3.0 counterpart, its callers are updated, and its old CSS is gone, in one release that leaves every screen's layout on the old stylesheet.

**Architecture:** One task per component family, in an order where each task leaves the app working and the suite green: the upgrade first, Button next because every other family renders buttons, then the families that hold Buttons.
Preflight stays off, so a small, tested section of `styles.css` keeps the old element rules off design-system markup, keyed by classes the design-system components always carry; it grows task by task and goes when preflight is turned on in the last phase.
A screen rule that only placed an old component (flex, order, width, margin) is kept and retargeted to the element or to a screen-owned class passed through `className`; a rule that drew the old component (colour, border, radius, padding, type) is deleted, because the design system's utilities draw it now and outrank the `legacy` layer anyway.

**Tech Stack:** React 18.3, Vite 7, react-router 6, npm, Vitest + Testing Library, Tailwind CSS 4.3 (no preflight), `@rudehn/ui` 0.3.0 (Base UI 1.9), `@rudehn/tokens` 0.3.0, `lucide-react` 1.91, Playwright (session scratchpad only).

**Spec:** `docs/superpowers/specs/2026-12-13-design-system-migration-design.md` (sections "Phase 1: shared controls", "Density and theme", "Verification for every release").
Facts with file:line, written against `@rudehn/ui` 0.2.0 and commit a461e78: `/Users/nathanrude/Development/recipes/.superpowers/design-system-inventory.md` (sections 4, 5, 6 and 7.6).
Its line numbers into `styles.css` are about 7 lines low since Phase 0; grep by selector, not by line.
What 0.3.0 changed: `/Users/nathanrude/Development/design-system/packages/ui/CHANGELOG.md` ("0.3.0") and the README's component list.

**Scope:** Phase 1 only.
Screen layouts move in Phases 2 onward; the Styleguide page, `check-tokens.mjs` and `styles.css` go in the last phase.

## Global Constraints

- Recipes frontend: React 18.3, Vite 7, react-router 6, npm (`package-lock.json`), Vitest + Testing Library; CI and Docker on Node 24.
- Recipes only ever installs published versions: `@rudehn/ui@0.3.0`, `@rudehn/tokens@0.3.0`, `@rudehn/eslint-plugin@0.1.0`, never a local link; `npm install` needs `GITHUB_TOKEN` with `read:packages` in the shell (`export GITHUB_TOKEN=$(gh auth token)`).
- Preflight stays off until the last phase; the layer order in `src/app.css` stays `theme, base, legacy, components, utilities`.
- Phase 1 replaces the components and their CSS only: screen layouts stay on the old stylesheet, and blue controls on old cream-and-brown layouts are the expected in-between look.
- One component family per task; each task deletes the local component file once nothing imports it, deletes that component's CSS rules from `styles.css` in the same task, and updates tests to query roles and labels, not class names.
- Native form controls that have a design-system equivalent (Select, Checkbox, RadioGroup, Tabs, Menu, Popover, Combobox, Stepper) move in the screen phases, not here, except where a component this phase touches renders them.
  "Touches" means the components Task 12 names (MergeDialog, LineFixer, PasteToCart, ProductPicker, Nutrition); a control a design-system `Field` wraps is always a design-system `Input`, `Textarea` or `Select`, because `Field` labels it through context.
- Phone behaviour pinned by `src/styles.test.ts` and `src/layout.test.ts` survives; where a pinned rule belonged to a deleted component, its test moves to assert the design-system behaviour that replaces it, never just deleted.
- Default density across the app; Cook mode sets `data-density="comfortable"` on its page root on every device; light and dark follow the operating system, with no `data-theme` anywhere.
- No raw values: a Tailwind class in recipes code comes from the token scale (`mb-4`, `max-w-none`), and is added only where a task says so.
- Emoji and text glyphs in replaced components (`✕`, empty-state emoji, `⏱`) become Lucide icons with `aria-hidden="true"`; `LucideProvider` already gives them the design system's stroke.
- The Styleguide page loses each replaced component's demo section in that component's task (the design system's Storybook is the reference for controls); its token sections and page frame stay until the last phase.
- Every task ends with the Verification and the Browser check below, and commits only when both pass.
- Work on branch `design-system-phase-1` in the worktree `/Users/nathanrude/Development/recipes-ds` (from `main` at 41ce530); merged by pull request; the owner has authorized pushing, merging and deploying for this migration.
- Markdown: one sentence per line, no em dash characters; commit messages carry no AI co-author line.

### Verification (every task)

Run: `cd /Users/nathanrude/Development/recipes-ds/frontend && npx vitest run && npm run lint && npm run build`
Expected: every test passes, `eslint` prints nothing, `check-tokens: ok`, `tsc -b` and `vite build` succeed.
A flaky or failing test seen on the way, related or not, is fixed in the task that saw it.

### Browser check (every task)

- Start the backend from `compose.dev.yaml`, seed it with the scratchpad's `seed.py` (extend it where a task's screen needs data it lacks), then `npm run build && npx vite preview` (preview proxies `/api` like the dev server).
- A Playwright script in `/private/tmp/claude-503/s/984218886721/scratchpad` visits the task's screens in four contexts: 390x844 with `hasTouch: true, isMobile: true`, and 1280x800, each with `colorScheme` light and dark; it screenshots each full page and each open state the task lists (a dialog, a focused field, an error), producing failures with `page.route` where a state needs one.
- Look at every screenshot, judged for alignment, spacing and contrast built from tokens against the design system's Storybook; anything that looks off is fixed in this task, then the shots are taken again.
- The task's report names the screenshots looked at and what was fixed.

### Design-system markup beside the old element rules

`styles.css` gets a section of that name directly after its element rules (after `input:focus, select:focus, textarea:focus`).
Each rule in it stops an old element rule or a browser default (preflight is off) from reaching design-system markup, keyed by a class that design-system component always renders.
Every key is pinned by a test in `frontend/src/designSystemMarkup.test.tsx` that renders the component and asserts the class, so a design-system upgrade that renames it fails a test instead of the screen.
Every rule is pinned by a test in the `describe("design-system markup beside the old element rules")` block of `src/styles.test.ts`.
The tasks that add to it: Task 2 (tap dimming), Task 3 (text controls), Task 4 (headings), Task 9 (paragraphs).

## Review Focus

- Old element rules and browser defaults reaching design-system markup because preflight is off: an Input with the old 10px block padding, a Button that dims and presses in at once, a Card or Dialog title in the old serif, an empty state's paragraph with browser margins.
  Pinned by the section above (Tasks 2, 3, 4, 9) and looked for in every Browser check.
- A dialog on a phone: a bottom sheet whose last row clears the home indicator, the Picks sheet and the recipe picker keeping their fixed heights as sheets, and focus returning to the opener on close, or landing safely when the action removed the opener (Remove from a day in the meal sheet).
  Pinned by Task 4's tests "is a sheet on a phone, its last row clear of the home indicator" and "closes cleanly when what opened it is gone".
- A button inside a form that is not the submit (Remove photo, Remove ingredient) still never submits, and the meal sheet's waiting Move and Copy stay focusable, drawn faded, and do nothing when pressed.
  Pinned by Task 2's test "does not submit the recipe form" and its extended "keeps Move and Copy focusable but inert while changes wait".
- Escape inside a dialog spent by a field of its own (the recipe picker's search suggestions) closes only what that field opened, since Base UI listens for Escape on the document.
  Pinned by the existing `RecipeBits.test.tsx` test "closes the search's suggestions on Escape, and not the picker", which Task 4 keeps passing.
- A recipe title that is one long word, on a 390px phone, in the page header and in a dialog title: it wraps inside the screen rather than running off it.
  Checked in Task 10's and Task 4's Browser checks with a seeded 40-character one-word title; an overflow is reported as a design-system gap, not patched in recipes.

---

### Task 1: Upgrade to `@rudehn/ui` 0.3.0 and `@rudehn/tokens` 0.3.0, and import `ICON_STROKE`

**Files:**
- Modify: `frontend/package.json`, `frontend/package-lock.json`
- Modify: `frontend/src/main.tsx` (the `LucideProvider` line and its comment)
- Delete: `frontend/src/main.test.ts`

**Interfaces:**
- Produces: `@rudehn/ui` 0.3.0 and `@rudehn/tokens` 0.3.0 installed; every later task imports from them.

- [ ] **Step 1: Record the main bundle's size today**

Run: `cd frontend && npm run build 2>&1 | grep -E 'assets/index-[^ ]+\.js'`
Expected: one line whose gzip column reads about `110.6 kB`; put the line in the report.

- [ ] **Step 2: Upgrade**

Run: `cd frontend && npm install @rudehn/ui@0.3.0 @rudehn/tokens@0.3.0`
Expected: `package-lock.json` resolves both at `0.3.0` from `https://npm.pkg.github.com`; `npm ls @rudehn/ui @rudehn/tokens` shows no duplicate or invalid version.

- [ ] **Step 3: Import the constant**

In `main.tsx`, import `ICON_STROKE` from `@rudehn/ui`, pass `strokeWidth={ICON_STROKE}`, and delete the comment about the literal.
Delete `src/main.test.ts`: it guarded the literal against the constant, and there is no literal left.

- [ ] **Step 4: Prove the import tree-shakes**

Run: `cd frontend && npm run build 2>&1 | grep -E 'assets/index-[^ ]+\.js'`
Expected: gzip within 3 kB of Step 1's figure; put both lines in the report.
More than that means the package is not tree-shaking in this build: stop and report, do not fall back to the literal.

- [ ] **Step 5: Verification and Browser check**

Run the Verification.
Browser check: `/recipes`, `/planner`, `/groceries` in the four contexts; expected identical to `main`, since no design-system component renders yet.

- [ ] **Step 6: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/src/main.tsx frontend/src/main.test.ts
git commit -m "Upgrade to @rudehn/ui and @rudehn/tokens 0.3.0, import ICON_STROKE"
```

### Task 2: Button, IconButton and LinkButton become the design system's Button

**Files:**
- Modify: every caller in inventory section 4.12 "Button", "LinkButton", "IconButton" (84 + 16 + 5 sites outside the Styleguide), plus `src/components/ui/Modal.tsx` (its Close IconButton) and `src/components/ui/index.ts`
- Modify: `src/components/planner/PicksPanel.tsx` (raw `btn small picks-suggest`), `src/pages/RecipeFormPage.tsx` (raw `icon-btn drag-handle`, the `label.btn small file-pick`)
- Modify: `src/pages/CookPage.tsx` (page root density)
- Modify: `src/pages/StyleguidePage.tsx`, `src/pages/StyleguidePage.test.tsx` (the "Buttons" section and its test)
- Modify: `src/styles.css` (delete `.btn*`, `.icon-btn*`; retarget screen rules; start the design-system markup section)
- Create: `src/designSystemMarkup.test.tsx`
- Modify: `src/styles.test.ts` ("a disabled button" moves; new describe), `src/pages/RecipeSearchPage.test.tsx:220-223`, and any test that queries `.btn` or `.icon-btn`
- Delete: `src/components/ui/Button.tsx`

**Interfaces:**
- Consumes: `Button` from `@rudehn/ui` (`variant`, `size`, `render`; `size="icon"` requires `aria-label`).
- Produces: `src/designSystemMarkup.test.tsx` and the `describe("design-system markup beside the old element rules")` block in `styles.test.ts`, which Tasks 3, 4 and 9 extend; the bridge key for a design-system Button is the class `active:translate-y-px` (CSS `.active\:translate-y-px`).

Mapping, applied at every site:

| Recipes | `@rudehn/ui` |
|---|---|
| `Button` with no variant | `Button variant="outline"` (the design system's default, `secondary`, is a filled grey, not the bordered button) |
| `variant="primary"` | `variant="primary"` |
| `variant="danger"`, and IngredientPage.tsx:365's dynamic variant | `variant="destructive"` (solid, as the design system draws it) |
| `size="small"` | `size="sm"` |
| `IconButton label="X"` with `✕` | `Button size="icon" variant="ghost" aria-label="X"` holding `<X aria-hidden="true" />` from `lucide-react` |
| `LinkButton to=... variant size` | `Button variant=... size=... render={<Link to=... />}` |
| `aria-pressed` toggle (GroceryPage.tsx:1298, "Have it"/"Need it") | keeps `aria-pressed`; drawn pressed by its variant: `secondary` while pressed, `outline` while not |
| `aria-disabled={waiting}` (MealSheet.tsx:257) | unchanged: 0.3.0 draws `aria-disabled` as disabled and keeps it focusable; the guarded `onClick` stays |
| raw `button.btn.small.picks-suggest` | `Button size="sm" variant="outline" className="picks-suggest"` |
| raw `button.icon-btn.drag-handle` | `Button size="icon" variant="ghost" aria-label=... className="drag-handle"`, keeping `GripGlyph` and the reorder handle props |
| `label.btn.small.file-pick` | `Button size="sm" variant="outline" render={<label />} className="file-pick"`, the clipped file input still inside it |

The hidden placeholder at PasteToCart.tsx:378 stays a hidden `Button size="icon" variant="ghost"` inside `.remove-slot`, so it keeps the visible button's size at every density.

- [ ] **Step 1: Write the failing tests**

In `src/designSystemMarkup.test.tsx`:

```tsx
describe("a design-system Button", () => {
  it("carries the pressed state the old tap dimming steps around", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toHaveClass("active:translate-y-px");
  });
});

describe("a disabled button", () => {
  it("is drawn faded, disabled or aria-disabled", () => {
    render(<><Button disabled>Off</Button><Button aria-disabled="true">Waiting</Button></>);
    expect(screen.getByRole("button", { name: "Off" })).toHaveClass("disabled:opacity-50", "disabled:pointer-events-none");
    expect(screen.getByRole("button", { name: "Waiting" })).toHaveClass("aria-disabled:opacity-50");
  });

  it("neither lights up nor presses in", () => {
    render(<Button variant="outline" aria-disabled="true">Waiting</Button>);
    expect(screen.getByRole("button", { name: "Waiting" })).toHaveClass("aria-disabled:hover:bg-card", "aria-disabled:active:translate-y-0");
  });
});

describe("controls on a touch screen", () => {
  it("are a full tap tall at the default density, size sm included", () => {
    const theme = readFileSync(createRequire(import.meta.url).resolve("@rudehn/tokens/theme.css"), "utf8");
    const touch = theme.slice(theme.indexOf("@media (pointer: coarse)"));
    expect(touch).toMatch(/--control-height:\s*2\.75rem/);
    expect(touch).toMatch(/--control-height-compact:\s*2\.75rem/);
  });
});
```

In `src/styles.test.ts`, delete `describe("a disabled button")` (its `.btn` rules are gone; the two tests above replace it) and add:

```ts
describe("design-system markup beside the old element rules", () => {
  it("leaves a design-system Button's press to the Button", () => {
    expect(css).toContain(
      String.raw`:where(button:not(.active\:translate-y-px), a:not(.active\:translate-y-px), summary):active`,
    );
  });
});

describe("the old button rules", () => {
  it("are gone", () => {
    expect(css).not.toMatch(/\.(btn|icon-btn)(?![\w-])/);
  });
});
```

In `src/pages/RecipeFormPage.test.tsx`, test "does not submit the recipe form": with a photo chosen, click "Remove photo" and then "Remove ingredient"; the save API mock is not called and no navigation happens.
In `src/pages/PlannerAgenda.test.tsx`, the existing test that presses "Move to…" and "Copy to…" while a repeated meal's changes wait (about line 636) becomes "keeps Move and Copy focusable but inert while changes wait": beside its `aria-disabled`, description and no-"Day"-group assertions, each button takes focus (`button.focus(); expect(button).toHaveFocus()`).
In `src/pages/CookPage.test.tsx`, test "reads at the comfortable density on every device": the page root, in both the loaded and the failed state, has `data-density="comfortable"`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/designSystemMarkup.test.tsx src/styles.test.ts src/pages/CookPage.test.tsx`
Expected: the styles tests fail (old selector, `.btn` rules present), the density test fails, and the focus assertion fails (a `.btn` with `aria-disabled` is focusable today, so record it if it passes); the design-system markup tests already pass against 0.3.0 (they pin the package, so record that).

- [ ] **Step 3: Swap every call site, per the mapping**

Import `Button` from `@rudehn/ui` at each site; delete `Button.tsx` and its exports from `ui/index.ts`; `Modal.tsx` keeps working with a design-system icon Button until Task 4.
Set `data-density="comfortable"` on CookPage's root element in every branch it returns (including `cook cook-failed`).
In the Styleguide, delete the "Buttons" section and the test "shows every button variant"; its page-head LinkButton becomes a `Button render={<Link />}`.
`RecipeSearchPage.test.tsx:220-223` stops asserting `toHaveClass("primary")`: it asserts both controls by role and name and that "Use this recipe" stays usable; which one is primary is checked in the browser.

- [ ] **Step 4: Rewrite the stylesheet**

Delete `.btn`, its states and variants, `.btn.small`, `.icon-btn` and `.icon-btn:hover`, the phone rules `.btn { min-height }` and `.icon-btn { width; height }` (the design system's touch size replaces them), and `.grocery-item > .btn[aria-pressed="true"]` (the variant draws it now).
Change the tap rule to the selector the test pins, and move it into the new section "Design-system markup beside the old element rules", with a comment saying preflight is off, what each rule stops, and that the section goes when preflight is turned on.
Every other selector that names `.btn` or `.icon-btn` (inventory 7.6 lists them; `grep -nE '\.(btn|icon-btn)\b' src/styles.css`) is a screen rule: keep what places the button (`flex`, `order`, `align-self`, margins) on the same scope with `button` or `a` in place of the class, or the screen-owned class from the mapping; delete what draws it (colour, border, radius, padding, font), since the Button's utilities outrank the `legacy` layer.
`.preview-banner a:not(.btn)` becomes `a:not(.active\:translate-y-px)`.

- [ ] **Step 5: Run the tests**

Run the Verification.
Expected: all pass; `grep -rn "components/ui/Button\|IconButton\|LinkButton" frontend/src` finds nothing.

- [ ] **Step 6: Browser check**

Every route in `src/App.tsx` (with a real recipe, ingredient and planner week), plus the meal sheet with its waiting state, the paste-to-cart review, the cook timers, the recipe form's ingredient rows and photo buttons.
Look in particular at buttons in old flex rows on a phone (Cook controls, planner week step, grocery range, form actions, import box), which must still fill their rows as before.

- [ ] **Step 7: Commit**

```bash
git add frontend
git commit -m "Use the design system's Button for every button and link button"
```

### Task 3: Field becomes the design system's Field, with Input and Textarea

**Files:**
- Modify: `src/pages/RecipeFormPage.tsx` (Fields at :474, :485, :499, :548, :557, :566, :671), `src/pages/SettingsPage.tsx:121`
- Modify: `src/components/ui/Field.tsx` (keeps `Field` for the composite groups below, and `FieldRow`)
- Modify: `src/pages/StyleguidePage.tsx` and its test (the "Fields" section)
- Modify: `src/styles.css` (the old input rules, `.field-row .field`, `.store-search .field`)
- Modify: `src/styles.test.ts`, `src/designSystemMarkup.test.tsx`
- Test: `src/pages/RecipeFormPage.test.tsx`, `src/pages/SettingsPage.test.tsx` (label queries must keep passing)

**Interfaces:**
- Consumes: `Field` (`label: string`, `hint?: string`, `className`, one `ReactElement` child), `Input`, `Textarea` from `@rudehn/ui`.
- Produces: the bridge key for design-system text controls, the class `text-control`; Task 12 relies on it for its Inputs, Textarea and Select.

Rules for this task:
- A field whose control is one text input, number input, URL input or textarea becomes `<Field label=... hint=... className="max-w-none"><Input .../></Field>` (or `Textarea`); `htmlFor` and the control's `id` go, since `Field` labels by context; refs, `autoFocus`, `className="description-input"` and the auto-grow hook stay on the control.
- `className="max-w-none"` keeps today's full-width fields; the recipe form's widths are Phase 5's.
- The Photo field (:509) and the Ingredients field (:577) are groups of controls, not one control, and the Tags field (:658) holds the hand-built TagInput; all three stay on the recipes `Field` (see Gaps), as do `fieldset.field` and its rules.
- `FieldRow` stays a recipes layout helper in `Field.tsx`; `.field-row .field { flex: 1; min-width: 130px }` becomes `.field-row > *`.
- `.store-search .field` becomes a screen class passed to that `Field` through `className` (`store-zip-field`).

- [ ] **Step 1: Write the failing tests**

In `src/designSystemMarkup.test.tsx`:

```tsx
describe("design-system text controls", () => {
  it("carry the class the old input rules step around", () => {
    render(<><Input aria-label="One" /><Textarea aria-label="Two" /></>);
    expect(screen.getByRole("textbox", { name: "One" })).toHaveClass("text-control");
    expect(screen.getByRole("textbox", { name: "Two" })).toHaveClass("text-control");
  });
});
```

In the `styles.test.ts` block "design-system markup beside the old element rules":

```ts
it("keeps the old control rules off design-system text controls", () => {
  expect(css).toMatch(/:where\(input:not\(\.text-control\), select, textarea:not\(\.text-control\)\)\s*\{[^}]*padding:/);
  expect(css).toMatch(/:where\(input:not\(\.text-control\), select, textarea:not\(\.text-control\)\):focus\s*\{/);
});
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/styles.test.ts src/designSystemMarkup.test.tsx`
Expected: the styles test fails; the markup test passes (record it).

- [ ] **Step 3: Swap the single-control fields and narrow the old rules**

Apply the rules above.
Change `input, select, textarea { ... }` and its `:focus` rule to the selectors the test pins (both have specificity 0, below the old class rules that size particular inputs), and move them into the design-system markup section with a comment: without preflight the old 10px block padding would sit inside the Input's fixed height.
The `(pointer: coarse)` 16px rule stays as it is; the design system's own touch rule sizes its controls.
In the Styleguide, delete the "Fields" section.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass, including every `getByLabelText("Title" | "Description" | "Source link" | "Prep (min)" | "Cook (min)" | "Servings" | "Instructions")` in `RecipeFormPage.test.tsx` and the store ZIP field in the Settings tests.

- [ ] **Step 5: Browser check**

`/recipes/new`, `/recipes/:id/edit`, `/settings`, each with a focused field and the description grown to its cap.
Look at the hint now sitting under its control, the number fields side by side in their row, and field text at 16px on the phone.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Use the design system's Field, Input and Textarea for single-control fields"
```

### Task 4: Modal becomes the design system's Dialog

**Files:**
- Modify: the 9 callers: `src/components/MergeDialog.tsx:66`, `src/components/Nutrition.tsx:270`, `src/components/ProductPicker.tsx:66`, `src/components/RecipeBits.tsx:167`, `src/components/planner/MealSheet.tsx:188`, `src/components/planner/PlaceSheet.tsx:51`, `src/pages/IngredientPage.tsx:439`, `:474`, `src/pages/PlannerPage.tsx:419`
- Modify: `src/components/RecipeSearchBox.tsx` (its Escape case)
- Modify: `src/pages/StyleguidePage.tsx` and its test (the "Modal" section)
- Modify: `src/styles.css` (`.modal*` rules; the design-system markup section)
- Modify: `src/styles.test.ts` ("a dialog's own words" moves), `src/designSystemMarkup.test.tsx`
- Modify: `src/components/RecipeBits.test.tsx:196-383` and the dialog tests listed in inventory 6.1
- Delete: `src/components/ui/Modal.tsx`

**Interfaces:**
- Consumes: `Dialog` (`open`, `onOpenChange(open)`, `title: string`, `footer`, `className` on the popup, popup props such as `initialFocus`) and `DialogClose` from `@rudehn/ui`.
- Produces: the bridge rule for design-system headings, keyed by the class `tracking-tight`, which Tasks 6, 9 and 10 rely on for Card, EmptyState and PageHeader titles.

Mapping, with the behaviour each Modal had and what carries it now:

| Modal behaviour | Dialog |
|---|---|
| mounted by the caller while open, `onClose` | callers keep mounting it conditionally and pass `open` and `onOpenChange={(open) => { if (!open) onClose(); }}`; it closes without an exit transition (see Gaps) |
| focus trap, Tab wraps | Base UI's modal focus trap |
| Escape closes, unless a field inside already spent it | Base UI closes on Escape at the document; a field that spends an Escape stops it there: RecipeSearchBox's `case "Escape"` calls `event.stopPropagation()` beside its `preventDefault()` when it closes its own suggestions |
| a click on the backdrop closes, a click inside does not | Base UI's outside press |
| focus returns to the opener, guarded when the opener is gone | Base UI's return focus |
| a child marked `autoFocus` keeps focus | `initialFocus={ref}` on the Dialog, pointing at that control, and `autoFocus` removed: MergeDialog's search, Nutrition's search (:282), ProductPicker's search (:68), the recipe picker's RecipeSearchBox (RecipeBits.tsx:170) |
| header with a "Close" `IconButton` | the Dialog's own Close button, also named "Close" |
| `.modal-actions`, `.place-sheet-actions`, `.meal-sheet-remove` rows | `footer` where the row is the dialog's last; otherwise the row stays in the body |
| 460px wide, a sheet below 720px | the design system's `max-w-lg`, a bottom sheet below 40rem |
| `.modal:has(.picks-sheet-body)` and `.modal:has(.modal-search .recipe-search)` fixed heights | the same heights on screen classes passed as `className` (`picks-sheet-dialog`, `recipe-picker-dialog`), kept in the old sheet as Planner layout |

The callers' `.modal-body` wrappers go: the Dialog body has the header's side padding and scrolls on its own.
Caller-owned classes inside the body (`.modal-search`, `.modal-list`, `.modal-food`, `.modal-recipe`, `.modal-note`, `.modal-reach`) stay; rules that start `.modal ` drop that prefix, and the ones that only padded the old body or drew the old header go.

- [ ] **Step 1: Write the failing tests**

In `src/designSystemMarkup.test.tsx` (replacing "a dialog's own words", which pinned `.modal header` and `.modal .modal-body`):

```tsx
describe("a dialog", () => {
  it("is a sheet on a phone, its last row clear of the home indicator", async () => {
    render(<Dialog open title="Merge">Words</Dialog>);
    const dialog = await screen.findByRole("dialog", { name: "Merge" });
    expect(dialog.className).toContain("max-sm:pb-[calc(var(--space-6)+env(safe-area-inset-bottom))]");
    expect(readFileSync(resolve(process.cwd(), "index.html"), "utf8")).toMatch(/name="viewport"[^>]*viewport-fit=cover/);
  });

  it("scrolls its words inside the dialog, on the header's edges", async () => {
    render(<Dialog open title="Merge">Words</Dialog>);
    const body = (await screen.findByText("Words")).closest('[data-slot="dialog-body"]');
    expect(body).toHaveClass("overflow-y-auto", "px-6");
  });

  it("titles itself with the class the old heading rule steps around", async () => {
    render(<Dialog open title="Merge">Words</Dialog>);
    expect(await screen.findByRole("heading", { name: "Merge" })).toHaveClass("tracking-tight");
  });
});
```

In `styles.test.ts`, delete `describe("a dialog's own words")` and add to the design-system markup block:

```ts
it("keeps the old heading font off design-system titles", () => {
  expect(css).toMatch(/:where\(h1, h2, h3\)\.tracking-tight\s*\{[^}]*font-family:\s*inherit/);
});

it("has no rule left for the old dialog", () => {
  expect(css).not.toMatch(/\.modal(?:-backdrop)?(?![\w-])/);
});
```

In `src/components/RecipeBits.test.tsx`, rewrite "closes on the close button, the backdrop, and Escape" to press outside with `await user.click(document.body)` instead of `.modal-backdrop`, and "stays open when the modal itself is clicked" to click `screen.getByRole("dialog")`.
Add "closes cleanly when what opened it is gone" in `src/pages/PlannerAgenda.test.tsx`: open a meal's sheet, press "Remove from <day>"; the dialog is gone, the meal's cell is gone, and `document.activeElement` is `document.body` or inside the page, with no error logged.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/styles.test.ts src/components/RecipeBits.test.tsx src/designSystemMarkup.test.tsx src/pages/PlannerAgenda.test.tsx`
Expected: the styles tests fail, the rewritten backdrop test fails against the old Modal (no portal), the design-system dialog tests pass (record it).

- [ ] **Step 3: Swap the callers**

Apply the mapping at all 9 sites; delete `Modal.tsx` and its export.
Add the heading rule to the design-system markup section (the old `h1, h2, h3` rule would set the old serif on every design-system title, whose size, weight and tracking the utilities already set).
Retarget the two fixed-height rules and the `.modal ` descendants as the mapping says; delete the rest of the `.modal*` rules, including the phone sheet block (the Dialog is a sheet itself).
In the Styleguide, delete the "Modal" section and the test "opens the dialog it documents".

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass, including every RecipeBits dialog test (Escape, focus on open, focus return, focus kept across re-renders, Tab kept inside) and the dialog role queries in MergeDialog, RecipeDetailPage, PlannerCosts, GroceryPaste, PlannerPicks, RecipeNutrition, IngredientPage tests, with the "Close" clicks in PlannerAgenda.

- [ ] **Step 5: Browser check**

Every dialog: the recipe picker (with suggestions open, then Escape), the meal sheet and its repeat, move and copy views, the place sheet, the Picks sheet on a phone, the merge dialog with a conflict question, the unmerge question, the nutrition and product pickers.
On the phone, each is a sheet against the bottom edge with its last row above the home-indicator area; the Picks sheet and recipe picker keep their heights; a long one-word recipe title in a dialog title wraps.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Use the design system's Dialog for every modal"
```

### Task 5: Banner becomes the design system's Alert

**Files:**
- Modify: the callers in inventory 4.12 "Banner" (27 sites), and `src/pages/SettingsPage.tsx:6` (the `BannerTone` import)
- Modify: `src/pages/StyleguidePage.tsx` and its test (the "Banners" section)
- Modify: `src/styles.css` (`.error-banner*`, `.notice-banner*`, `.spaced`)
- Modify: `src/pages/GroceryCart.test.tsx:437`, `src/pages/SettingsCart.test.tsx:170`, and role queries at `src/pages/RecipeFormPage.test.tsx:160`, `:435`, `:955`, `src/pages/PlannerAgenda.test.tsx:763`
- Delete: `src/components/ui/Banner.tsx` (unless Gap 2 is still open; see the rules)

**Interfaces:**
- Consumes: `Alert` from `@rudehn/ui` (`variant: "default" | "destructive"`, `action?: ReactNode`, `title?: string`, non-empty `children` when there is no title, `role` overridable, `className`).

Rules for this task:
- `tone="error"` becomes `variant="destructive"`, `tone="notice"` becomes `variant="default"`; no Banner had a title, so each Alert is message-only, its message the old text (a wrapping `<span>` goes).
- A Banner's own Button ("Try again", "Done", the cart's dismiss) becomes the Alert's `action`.
- Roles follow the design system: destructive is `alert`, default is `status`; a site that passed `role` keeps passing it.
- `spaced` becomes `className="mb-4"` (16px, as before).
- SettingsPage's outcome carries `variant: "default" | "destructive"` in place of `tone: BannerTone`.
- A message with a link in it (GroceryPage.tsx:625, IngredientPage.tsx:342, RecipeFormPage.tsx:120) needs Gap 2 closed; until a design-system release styles links in an Alert's message, those three stay on the recipes `Banner` with its `.notice-banner a` rule, and `Banner.tsx` is deleted when they move.

- [ ] **Step 1: Write the failing tests**

Change the `.closest(".error-banner")` lookups in `GroceryCart.test.tsx:437` and `SettingsCart.test.tsx:170` to `closest('[role="alert"]')`: an error with no role passed is now announced, which today's Banner is not.
In `src/pages/IngredientsPage.test.tsx`, test "announces an action that did not go through": make a staple's save fail; `getByRole("alert")` holds the error text.
Any `getByRole("alert")` that then finds two becomes `getAllByRole("alert")` filtered by its text.
In `styles.test.ts`: `it("has no rule left for the old banners")`, asserting no `.error-banner`, `.notice-banner` or `.spaced` selector remains, scoped to whichever of them Gap 2 leaves in use.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/pages/GroceryCart.test.tsx src/pages/SettingsCart.test.tsx src/pages/IngredientsPage.test.tsx src/styles.test.ts`
Expected: FAIL (today's error banners have no role; the old rules are present).

- [ ] **Step 3: Swap the callers and delete the rules**

Apply the rules; delete the Banner rules no longer used; delete the Styleguide's "Banners" section.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass.

- [ ] **Step 5: Browser check**

States produced with `page.route` failures or real actions: Ingredients with a failed action, a load failure with data showing (the Try again Alert) on `/recipes`, `/groceries`, `/ingredients`, `/planner`; the cart sent and the nothing-added Alerts on `/groceries`; the recipe form's import notices and errors; the merge dialog's error; the Settings outcomes.
Look at the action's alignment beside one-line and wrapped messages on the phone.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Use the design system's Alert for banners"
```

### Task 6: Panel becomes the design system's Card

**Files:**
- Modify: the callers in inventory 4.12 "Panel" (14 sites in `IngredientPage.tsx`, `RecipeDetailPage.tsx`, `RecipeSearchPage.tsx`, `SettingsPage.tsx`)
- Modify: `src/pages/StyleguidePage.tsx` and its test (the "Panels" section)
- Modify: `src/styles.css` (`.panel*` rules and screen rules naming `.panel`)
- Modify: `src/styles.test.ts` ("an ingredient's panels", "the settings page")
- Delete: `src/components/ui/Panel.tsx`

**Interfaces:**
- Consumes: `Card` (`as`, `className`) and `CardHeader` (`title: string`, `actions?`) from `@rudehn/ui`; the heading bridge rule (Task 4).

Rules for this task:
- `<Panel title action>` becomes `<Card as="section"><CardHeader title=... actions=... />...</Card>`; every title is a string today.
- Screen rules that name `.panel` move to screen classes passed through `className`: `settings-card` on Settings' cards, `suggestions-card` on IngredientPage's "Might be the same as" card.
- `.panel h2 + .suggestion-row { padding-top: 0 }` becomes the first `.suggestion-row` in `.suggestions-card`.
- `.panel`, `.panel h2`, `.panel-head` and the phone `.panel` padding are deleted (the Card's `--card-padding` replaces them).

- [ ] **Step 1: Write the failing tests**

In `styles.test.ts`, the moved assertions:

```ts
// "an ingredient's panels" > "hold the suggested merges on their own edges, with no rule under the last"
expect(css).toMatch(/\.suggestions-card \.suggestion-row\s*\{[^}]*padding-inline:\s*0/);
expect(css).toMatch(/\.suggestions-card \.suggestion-row:last-child\s*\{[^}]*border-bottom:\s*none/);

// "the settings page" > "keeps its panels apart"
expect(css).toMatch(/\.settings-layout \.settings-card \+ \.settings-card\s*\{[^}]*margin-top:\s*var\(--legacy-space-/);
```

Plus `it("has no rule left for the old panel")`: no `.panel` or `.panel-head` selector remains.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/styles.test.ts`
Expected: FAIL on the new selectors.

- [ ] **Step 3: Swap the callers and rewrite the rules**

Apply the rules; delete the Styleguide's "Panels" section.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass, including heading queries for card titles (`getByRole("heading", { name: "Pantry" })` and the like).

- [ ] **Step 5: Browser check**

`/ingredients/:key` (with suggestions, nutrition, the store and the note), `/recipes/:id` (Ingredients with its servings stepper as the header's action, Instructions), `/recipes/search` with a preview, `/settings` with pricing on and off.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Use the design system's Card for panels"
```

### Task 7: Segmented becomes the design system's ToggleGroup

**Files:**
- Modify: `src/pages/IngredientsPage.tsx:152`, `:174`, `src/pages/RecipeFormPage.tsx:394` (and `IMPORT_MODES`)
- Modify: `src/pages/StyleguidePage.tsx` and its test (the "Segmented" section and its test)
- Modify: `src/styles.css` (`.segmented*` rules), `src/styles.test.ts` ("the Ingredients switcher on a phone")
- Test: `src/pages/IngredientsPage.test.tsx:234`, `:249`, `:258`, `:443`, `src/pages/IngredientPage.test.tsx:137`, `src/pages/RecipeFormPage.test.tsx:849`, `:857`
- Delete: `src/components/ui/Segmented.tsx`

**Interfaces:**
- Consumes: `ToggleGroup<T>` from `@rudehn/ui` (`label`, `value`, `onValueChange`, `options: { value: T; label: string }[]`, `className`).

Rules for this task:
- `onChange` becomes `onValueChange`; option labels are strings, so the Ingredients counts join the text: `` `Staples ${staples.length}` ``, `` `All ${all.length}` ``, `` `Needs a look ${lookCount}` ``.
- `IMPORT_MODES` becomes a mutable `ToggleGroupOption<ImportMode>[]` (or is spread at the call).
- The Ingredients switchers get `className="ingredients-switcher"`; the phone rules become `.ingredients-controls .ingredients-switcher { flex-basis: 100% }` and `.ingredients-switcher > button { flex: 1 1 auto }`, kept as Ingredients layout until Phase 2.
- Every other `.segmented` rule goes.

- [ ] **Step 1: Write the failing tests**

In `styles.test.ts`, "the Ingredients switcher on a phone" keeps its two tests with the selectors `.ingredients-controls .ingredients-switcher` (`flex-basis: 100%`) and `.ingredients-switcher > button` (`flex: 1 1 auto`), plus `it("has no rule left for the old segmented track")`.
The page tests keep querying `getByRole("group", { name })` and buttons with `aria-pressed`; any that named an option by its old split label ("Staples" then a count) use the joined name, for example `{ name: /^Staples \d+$/ }`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/styles.test.ts`
Expected: FAIL on the new selectors.

- [ ] **Step 3: Swap and rewrite**

Apply the rules; delete the Styleguide's "Segmented" section and its test.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass; Base UI's Toggle reports `aria-pressed`, so the pressed-state assertions hold.

- [ ] **Step 5: Browser check**

`/ingredients` in each view and grouping, `/recipes/new` with both import modes; on the phone, the switcher takes the whole row and "Needs a look 47" stays on one line.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Use the design system's ToggleGroup for segmented choices"
```

### Task 8: Switch becomes the design system's Switch

**Files:**
- Modify: `src/pages/IngredientsPage.tsx:289`, `src/pages/IngredientPage.tsx:208`
- Modify: `src/pages/StyleguidePage.tsx` and its test (the "Switch" section)
- Modify: `src/styles.css` (`.stock-toggle`, `.switch*`, the phone `.stock-toggle` rule)
- Test: `src/pages/IngredientsPage.test.tsx:102-199`, `src/pages/IngredientPage.test.tsx`
- Delete: `src/components/ui/Switch.tsx`

**Interfaces:**
- Consumes: `Switch` from `@rudehn/ui` (`label: string`, `checked`, `onCheckedChange(checked)`, extra props to the switch itself).

Rules for this task:
- The label no longer changes with the state, since a switch's name is what it controls and `checked` is its state: `label="In stock"`, `checked={in_stock}`, `onCheckedChange={(checked) => onToggle(item, checked)}`.
- In the Ingredients list, where one "In stock" per row would be ambiguous, each switch also gets `aria-label={`${kept.name} in stock`}`.
- The optimistic update and its rollback on error stay as they are.

- [ ] **Step 1: Write the failing tests**

In `IngredientsPage.test.tsx`, the stock tests query `getByRole("switch", { name: `${staple} in stock` })` with each test's staple name and assert `toBeChecked()` / `not.toBeChecked()` in place of `aria-pressed`, including the test that a failed save puts the switch back.
In `IngredientPage.test.tsx`, the same for `getByRole("switch", { name: "In stock" })`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/pages/IngredientsPage.test.tsx src/pages/IngredientPage.test.tsx`
Expected: FAIL (no `switch` role yet).

- [ ] **Step 3: Swap and delete**

Apply the rules; delete the old rules and the Styleguide's "Switch" section.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass.

- [ ] **Step 5: Browser check**

`/ingredients` staples (in and out of stock rows), `/ingredients/:key` for a staple; on the phone each switch row is a full tap tall.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Use the design system's Switch for stock toggles"
```

### Task 9: EmptyState becomes the design system's EmptyState

**Files:**
- Modify: the 14 callers in inventory 4.12 "EmptyState" (`LoadError.tsx`, `NoMatches.tsx`, `CookPage.tsx`, `GroceryPage.tsx`, `IngredientPage.tsx`, `IngredientsPage.tsx` x3, `RecipeDetailPage.tsx`, `RecipeSearchPage.tsx` x2, `RecipesPage.tsx`, `SettingsPage.tsx` x2)
- Modify: `src/pages/StyleguidePage.tsx` and its test (the "Empty state" section)
- Modify: `src/styles.css` (`.empty-state*`, `.glyph` under it, the phone `.empty-state` rule; the design-system markup section)
- Modify: `src/styles.test.ts`, `src/designSystemMarkup.test.tsx`
- Delete: `src/components/ui/EmptyState.tsx`

**Interfaces:**
- Consumes: `EmptyState` from `@rudehn/ui` (`title: string`, `description?: ReactNode` rendered inside one `<p>`, `actions?`, `icon?`, `as`, `role` passes through).
- Produces: the bridge rule for design-system paragraphs, keyed by `text-muted-foreground`, which Task 10's PageHeader description relies on.

Rules for this task:
- `glyph` becomes `icon`, a Lucide icon with `aria-hidden="true"`: 📡 `WifiOff`, 🔍 `SearchX`, 🤷 `CircleAlert`, 🧺 `ShoppingBasket`, 🏷️ `Tag`, 🛒 `ShoppingCart`, the pot image `CookingPot` (and the `pot.svg` import goes if nothing else uses it), 🫙 `Package`, ✅ `CircleCheck`, 🥣 `Soup`, 🥕 `Carrot`.
- Inline content (text, links, `<code>`) becomes `description`; two paragraphs become one description of two sentences (LoadError: message, then "Nothing has been lost - the app could not reach the server.").
- Buttons, link buttons and a centred `Toolbar` become `actions`, without the Toolbar; Settings' `CallbackAddress` goes in `actions`.
- An EmptyState inside a Card takes `as="h3"`.
- `role="alert"` stays where it was passed.

- [ ] **Step 1: Write the failing tests**

In `src/designSystemMarkup.test.tsx`:

```tsx
describe("an empty state", () => {
  it("writes its description in a paragraph with the class the paragraph rule keys on", () => {
    render(<EmptyState title="Nothing to buy" description="Plan some meals." />);
    expect(screen.getByText("Plan some meals.").tagName).toBe("P");
    expect(screen.getByText("Plan some meals.")).toHaveClass("text-muted-foreground");
  });
});
```

In the `styles.test.ts` design-system markup block:

```ts
it("takes the browser's margins off design-system paragraphs", () => {
  expect(css).toMatch(/p:where\(\.text-muted-foreground\)\s*\{[^}]*margin:\s*0/);
});
```

Plus `it("has no rule left for the old empty state")`.
Page tests find each empty state by its heading (`getByRole("heading", { name: "No matches" })`) and its actions by role and name, never by `.empty-state`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/styles.test.ts src/designSystemMarkup.test.tsx`
Expected: the styles tests fail; the markup test passes (record it).

- [ ] **Step 3: Swap, delete, add the paragraph rule**

Apply the rules; add the paragraph rule to the design-system markup section (`:where()` keeps it at element weight against old class rules, and a design-system margin utility such as a RadioGroup hint's `-mt-1` still wins, since utilities outrank the `legacy` layer); delete the old rules and the Styleguide's "Empty state" section.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass, including the page tests that find each empty state by its heading.

- [ ] **Step 5: Browser check**

Each empty state: an empty grocery range, an empty recipe box (a fresh database), Settings with pricing and cart off, a recipe search with no matches and with no web results, the searching state, Ingredients with no staples and nothing needing a look, a missing ingredient, a load failure with nothing showing, a failed cook page and a failed recipe page.
Look at icon size and colour, the link and code styling in the description, and the actions row on a phone.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Use the design system's EmptyState, with Lucide icons for the glyphs"
```

### Task 10: PageHead and Toolbar become the design system's PageHeader

**Files:**
- Modify: the 9 PageHead callers in inventory 4.12, and the 2 Toolbars left after Task 9 (`RecipeDetailPage.tsx:187`, `RecipesPage.tsx:241`)
- Modify: `src/pages/StyleguidePage.tsx` (its own page head)
- Modify: `src/styles.css` (`.page-head*`, `.toolbar*`, and the phone rules naming them)
- Modify: `src/styles.test.ts`
- Delete: `src/components/ui/PageHead.tsx`, `src/components/ui/index.ts` once empty (else it keeps only `Field`, `FieldRow` and, under Gap 2, `Banner`)

**Interfaces:**
- Consumes: `PageHeader` from `@rudehn/ui` (`title: string`, `description?: string`, `actions?`, `className`); the heading and paragraph bridge rules (Tasks 4, 9).

Rules for this task:
- `title` stays; `sub` becomes `description` (now under the title), passed only when non-empty (IngredientsPage.tsx:134 and RecipesPage.tsx:240 can be `""`).
- `children` become `actions`; the two Toolbars inside page heads dissolve into `actions`, since the actions row is the labelled region's job and nothing else uses the design system's `Toolbar` here.
- The margin `.page-head` gave the page under it becomes `className="mb-6"` on each PageHeader; the phone's tighter gap and full-width action row are the page frame's, left to Phase 9.
- `.spacer` stays for the screens that use it (grocery range, preview banner).

- [ ] **Step 1: Write the failing tests**

In `styles.test.ts`: `it("has no rule left for the old page head or toolbar")`, asserting no `.page-head`, `.toolbar` or `.sub` selector remains.
In `src/pages/RecipesPage.test.tsx`, test "names the page and counts what is saved": `getByRole("heading", { level: 1, name: "Recipes" })` and the text "8 saved" (or the seeded count), and with nothing saved no empty paragraph under the heading.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/styles.test.ts src/pages/RecipesPage.test.tsx`
Expected: FAIL on the remaining rules (the RecipesPage test may pass already; record which).

- [ ] **Step 3: Swap and delete**

Apply the rules; delete the old rules.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass.

- [ ] **Step 5: Browser check**

Every page head: `/recipes`, `/recipes/search`, `/recipes/new`, `/recipes/:id` (also with a seeded 40-character one-word title), `/planner`, `/groceries`, `/ingredients`, `/ingredients/:key`, `/settings`.
On the phone the actions wrap under the title, and a long one-word title does not run off the screen (if it does, stop and report it as a design-system gap).

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Use the design system's PageHeader for page heads"
```

### Task 11: Chip becomes the design system's Badge, and removable tokens its Chip

**Files:**
- Modify: `src/components/RecipeBits.tsx:33-35`, `:91`, `:95`, `src/pages/RecipeDetailPage.tsx:226-238`, `src/pages/RecipeSearchPage.tsx:166`, `:176`
- Modify: `src/components/RecipeSearchBox.tsx:372-390`, `src/components/TagInput.tsx:220-232` (removable tokens)
- Modify: `src/pages/StyleguidePage.tsx` and its test (the "Chips" section)
- Modify: `src/styles.css` (`.chip*`, `.card-tags .chip*`, `.tag-input .chip`, `.recipe-search-box .chip*`)
- Modify: `src/components/RecipeBits.test.tsx:36`, `:49-54`, `src/pages/RecipesPage.test.tsx:93`, `src/components/RecipeSearchBox.test.tsx:292`, `:297`
- Delete: `src/components/ui/Chip.tsx`

**Interfaces:**
- Consumes: `Badge` (`variant`, `icon`, `title`, `className`) and `Chip` (`onRemove`, `removeLabel`, `className`) from `@rudehn/ui`.

Rules for this task:
- A static chip becomes a `Badge`: no tone becomes `neutral`; `accent` (times) becomes `info`, the `⏱` becoming `icon={<Clock aria-hidden="true" />}`; `green` recipe tags become `success` with `icon={false}`, so tags stay apart from facts without claiming a status; "In your box" and "Already in your box" become `success` with its check; "Preview" becomes `info`.
- `Chips` dissolves into a plain `<div className="chips">` at its two call sites (its rule is card and hero layout, left for Phases 3 and 4).
- The card's measured chips keep `className="spare"`, and `.card-tags .chip` rules become `.card-tags > *`; `chipFit.ts` measures whatever element it is given.
- A token with a remove button (RecipeSearchBox, TagInput) becomes a design-system `Chip` with `onRemove` (which also returns focus to the input) and `removeLabel={`Remove ${label}`}`, keeping `className="recipe-search-token"` and the 🥕 text; its hand-built `tag-input-remove` button goes.
  Phase 3 and Phase 5 replace both boxes with Combobox.

- [ ] **Step 1: Write the failing tests**

`RecipeBits.test.tsx`: the layout mock gives widths by each badge's text (a tag's name, or `+N`), not by `classList.contains("chip")`; the assertions read the shown tags by text and the `+N` badge by its `title`.
`RecipesPage.test.tsx:93`: count the tags shown on a card by their text within the card's link, not `.card-tags .chip:not(.spare)`.
`RecipeSearchBox.test.tsx:292`, `:297`: find a token by its remove button, `getByRole("button", { name: "Remove vegetarian" })`, and assert pressing it removes the token and returns focus to the search input.
In `styles.test.ts`: `it("has no rule left for the old chip")`.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/components/RecipeBits.test.tsx src/pages/RecipesPage.test.tsx src/components/RecipeSearchBox.test.tsx src/styles.test.ts`
Expected: the remove-button name tests and the styles test fail; record any that already pass.

- [ ] **Step 3: Swap and delete**

Apply the rules; delete the old rules and the Styleguide's "Chips" section.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass.

- [ ] **Step 5: Browser check**

`/recipes` cards with more tags than fit (the `+N` badge and its title), the recipe search box with tokens, `/recipes/:id` facts and tags, `/recipes/search` previews, `/recipes/new` tag input with tags.
Check in dark that the tag badges and info badges have enough contrast on the old cards.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Use the design system's Badge for chips and its Chip for removable tokens"
```

### Task 12: The components that render their own controls

**Files:**
- Modify: `src/components/MergeDialog.tsx` (search input :82, radios :234)
- Modify: `src/components/LineFixer.tsx:71-73`
- Modify: `src/components/PasteToCart.tsx` (textarea :168 with its label and note, select :246)
- Modify: `src/components/ProductPicker.tsx:68`, `src/components/Nutrition.tsx:282`
- Modify: `src/styles.css` (rules for those controls that only drew the native element)
- Test: `src/components/MergeDialog.test.tsx`, `src/pages/IngredientPage.test.tsx`, `src/pages/GroceryPaste.test.tsx`, `src/pages/RecipeNutrition.test.tsx`

**Interfaces:**
- Consumes: `Input`, `Textarea`, `Field`, `Select`, `RadioGroup<V>` (`label`, `options: { value; label }[]`, `onValueChange`) from `@rudehn/ui`; the `text-control` bridge (Task 3).

Rules for this task:
- Search inputs in dialogs (MergeDialog, ProductPicker, Nutrition) and LineFixer's three inputs become `Input`, keeping their `aria-label`, placeholder, value and handlers; the `initialFocus` refs from Task 4 now point at these Inputs.
- `.line-fixer-fields` keeps its grid and its phone rules (pinned by "give a line's name the whole width on a phone, above its amount"); each Input is still that grid's direct child.
- PasteToCart's list becomes `<Field label="Your shopping list" hint={note} className="max-w-none"><Textarea .../></Field>`, keeping its rows, `autoFocus` and placeholder; "Collect by" becomes `<Field label="Collect by"><Select options={[{ value: "DELIVERY", label: "Delivery" }, { value: "PICKUP", label: "Pickup" }]} value={modality} onValueChange={...} /></Field>`.
- Each of MergeDialog's conflict questions becomes `<RadioGroup label={`Which ${need} to keep?`} options={...} onValueChange={(side) => setChoices({ ...choices, [need]: side })} />`, uncontrolled (the panel remounts per direction), replacing the `merge-question` paragraph and the `role="radiogroup"` div.
- The list buttons inside dialogs (`modal-food`, `modal-recipe`, `explain`, `change`) are screen rows, not shared controls, and stay.
- Any other native control in these files with a design-system equivalent moves too; controls in other files wait for their screen's phase.

- [ ] **Step 1: Write the failing tests**

`MergeDialog.test.tsx`, test "asks each conflict as a group of choices": for a preview needing a product, `getByRole("radiogroup", { name: "Which product to keep?" })` holds two radios named by each side's description; picking one enables "Merge".
`GroceryPaste.test.tsx`, test "collects by the chosen way": open "Collect by" (`getByRole("combobox", { name: "Collect by" })`), choose "Pickup" (`getByRole("option", { name: "Pickup" })`), send; the cart API receives `modality: "PICKUP"`.
`GroceryPaste.test.tsx`: the list is found by `getByLabelText("Your shopping list")` and is focused on open.

- [ ] **Step 2: Run them to make sure they fail**

Run: `cd frontend && npx vitest run src/components/MergeDialog.test.tsx src/pages/GroceryPaste.test.tsx`
Expected: FAIL (native radios and select).

- [ ] **Step 3: Swap**

Apply the rules; delete the CSS that only drew the replaced native controls (for example `.merge-choice label`, `.cart-send select`), keeping placement rules.

- [ ] **Step 4: Run the tests**

Run the Verification.
Expected: all pass.

- [ ] **Step 5: Browser check**

The merge dialog with product, food and staple questions; a recipe line's fixer on `/ingredients/:key`, on the phone too; paste-to-cart from typing a list to the review and its "Collect by" open; the product and nutrition pickers with a search typed.

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "Use the design system's controls inside the merge, fixer, paste and picker components"
```

### Task 13: Verify the whole app, then release

**Files:**
- No committed files beyond fixes.

- [ ] **Step 1: Nothing of the old components is left**

Run: `cd frontend && ls src/components/ui; grep -rnE 'components/ui/(Button|Modal|Panel|Segmented|Switch|PageHead|EmptyState|Chip)' src; grep -nE '\.(btn|icon-btn|modal|modal-backdrop|panel|panel-head|segmented|stock-toggle|switch|chip|empty-state|page-head|toolbar|error-banner|notice-banner)([^a-zA-Z0-9_-]|$)' src/styles.css`
Expected: `ui/` holds only `Field.tsx`, `index.ts` (and `Banner.tsx` only while Gap 2 is open); both greps print nothing, except the Banner selectors Gap 2 keeps.

- [ ] **Step 2: Every route in the browser**

The Browser check on every route in `src/App.tsx`, with every dialog, empty state, error and notice the earlier tasks listed, in all four contexts.
Also on a 1024x768 touch context (`hasTouch: true`, wider than the sheet breakpoint): controls are 44px and dialogs are centred boxes.
Anything off is fixed and shot again; the report lists every route with its four screenshots.

- [ ] **Step 3: Final checks**

Run the Verification, then `npm run build 2>&1 | grep -E 'assets/index-[^ ]+\.js'` and put the main bundle's gzip size in the report beside Task 1's (it grows by the components now in use; that is expected, and the figure is for the record).

- [ ] **Step 4: Release**

Push `design-system-phase-1`, open the pull request against `main` with a summary of the component mapping, the Gaps below and the screenshots' location, and wait for CI (`test` and `frontend-image`) to pass.
Merge it, watch the `build` and `trigger-deploy` jobs on `main` to success, and load the deployed app's `/recipes` and `/planner` once to see the new controls live.
Then remove the worktree and delete the branch, locally and on the remote.

---

## Gaps

Planning found three gaps in `@rudehn/ui` 0.3.0 and one risk; design system 0.4.0 closes them (`/Users/nathanrude/Development/design-system/docs/superpowers/specs/2026-12-14-design-system-0.4.0-design.md`), so recipes keeps no component of its own.

1. **A labelled group of controls:** 0.4.0 adds `Fieldset` (legend, ReactNode hint, error, any children, no max width).
   Task 3 moves the recipe form's Photo and Ingredients (and Tags until Phase 5) onto `Fieldset`, and deletes the recipes `Field` and its `.field` rules entirely.
2. **Links inside an Alert's message:** 0.4.0 styles `a` and `code` in Alert's message as EmptyState does.
   Task 5 moves all Banners, including the three with links (GroceryPage.tsx:625, IngredientPage.tsx:342, RecipeFormPage.tsx:120), and deletes the recipes `Banner`.
3. **Exit transition for a conditionally mounted Dialog:** 0.4.0 adds `Dialog`'s `onOpenChangeComplete`.
   Task 4 keeps each dialog mounted with its data until `onOpenChangeComplete(false)`, so dialogs slide out.
4. **Long one-word titles:** 0.4.0 wraps long words in PageHeader, Dialog, Card, Alert and EmptyState text; Tasks 4 and 10 still check it in the browser.

Ruling: Task 3 starts by upgrading `@rudehn/ui` to 0.4.0 (published before Task 3 starts); every later task uses 0.4.0, and the Global Constraints' version pins read 0.4.0 from Task 3 on.
