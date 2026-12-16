# Redesign PR 1: Ingredients and the ingredient page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the Ingredients page and the ingredient page to the approved board, on top of the Phase 3 Tailwind port, with "This week" on Needs a look.

**Architecture:** One backend addition (`planned_recipes` on each ingredient summary, from the plan for a date range the page sends).
Pure wording and ordering rules go in `frontend/src/ingredients.ts`, unit tested.
The two pages are restructured in place; the product and food pickers' search bodies are pulled out of their modals so the fix state can show them inline.

**Tech Stack:** FastAPI, SQLAlchemy async, pytest (`cd backend && uv run pytest`); React 18.3, Tailwind v4, `@rudehn/ui` 0.6.0, lucide-react, Vitest and Testing Library (`cd frontend && npm test`, `npm run lint`, `npm run build`).

**Spec:** `docs/superpowers/specs/2026-12-15-redesign-design.md` (sections "Ingredients (PR 1)" and "One ingredient (PR 1)"), on top of `docs/superpowers/specs/2026-12-13-design-system-migration-design.md`.
Board: Design canvas "Rude Food: proposed redesigns", https://claude.ai/artifact/QsUKv1h4iizCwfTsMDZBEL, frames "Ingredients: fixes first, staples compact", "One ingredient: every control in reach", "One ingredient that needs a fix".

## Global Constraints

- Tokens and `@rudehn/ui` only; no raw colour, no literal pixel values copied from the board's inline styles (eslint `@rudehn` plugin and `check-tokens.mjs` both pass).
- Preflight is off: every `p`, `ul`, `h2`, `h3` the new markup adds sets its own margin and padding (`m-0`, `p-0`, `list-none`), as `IngredientsStyles.test.tsx` checks.
- No class from `styles.css` in the new markup, except the allow-listed page frame header.
- Phone below `PHONE` (720px, `src/layout.ts`), via the `phone:` variant or `useMediaQuery(below(PHONE))`.
- Touch control text stays at least 16px on coarse pointers (design system handles it; do not override control font sizes).
- User-facing words: "staple", "In stock", "Out of stock" (never "Bought"), "Needs a look", "Might be the same", "Merge", "Not the same", "Don't price this", "Back to automatic", "It doesn't count".
- Never use the em dash in copy, code comments or commit messages; use "-".
- Tests query roles and labels, never class names.
- Merge-only problems stay out of the Needs a look count, as today.
- Every control today's ingredient page has stays reachable: Unmerge, Keep / Stop keeping as a staple, the In stock toggle, Change product, Don't price this, Back to automatic, Change food per food entry, It doesn't count, Back to default, Re-read all lines, a line's fix, Might be the same as with Merge and Not the same, Same as another ingredient…, the note.
- Commits end without any agent co-author line (owner's rule overrides the harness).

## Review Focus

1. Pricing off or no store chosen (`product: null` everywhere): no "No Kroger product" filter, no Priced as card, the fix state shows only food problems, and nothing says "$0".
2. Long names at 390px: a 60-character ingredient name or recipe title in a Needs a look row, a staple chip, or the ingredient header wraps inside its card and never pushes the action button off screen.
3. A recipe planned twice in the week (a repeat on two days, or a one-off plus a repeat) lists its title once in `planned_recipes`.
4. A failed In stock or Out of stock write puts the staple back where it was, says why in the Staples card, and keeps focus on a control in that card.
5. Empty box: no ingredients, no staples, no problems, no suggestions renders the empty states, not empty cards.

Each has a test in its owning task.

---

### Task 0: Worktree ready

**Files:** none.

- [ ] **Step 1: Install and run the gate once on the untouched branch**

Run: `cd /Users/nathanrude/Development/recipes-redesign/frontend && npm ci && npm test && npm run lint && npm run build`, then `cd ../backend && uv run pytest -q && uv run ruff check .`
Expected: all pass. A failure here is pre-existing: fix it in its own commit before Task 1 (owner's rule: fix lint and flaky tests you meet).

---

### Task 1: `planned_recipes` on each ingredient

**Files:**
- Modify: `backend/app/schemas.py` (`IngredientSummary`)
- Modify: `backend/app/services/ingredients.py` (`_summary`, `_overview`, `list_ingredients`, `ingredient`)
- Modify: `backend/app/routes/ingredients.py` (`list_ingredients`)
- Modify: `frontend/src/api.ts` (`IngredientSummary`, `api.listIngredients`)
- Modify: `frontend/src/test/fixtures.ts` (`ingredientSummary` default)
- Test: `backend/tests/test_ingredients_api.py`

**Interfaces:**
- Produces: `GET /api/ingredients?start=YYYY-MM-DD&end=YYYY-MM-DD`; both optional, both or neither (one alone is 422, `end < start` is 422 "end must be on or after start", as `/meal-plan` says).
- Produces: `IngredientSummary.planned_recipes: list[str]`, default `[]`: titles of the distinct recipes planned from `start` to `end` (one-offs and repeats, via `plan.planned_meals`) that have a line resolving to this ingredient, in first-planned order. Empty when no range is sent. `IngredientDetail` inherits it and is always empty there (the detail route sends no range).
- Produces (TS): `planned_recipes: string[]` on `IngredientSummary`; `api.listIngredients(range?: { start: string; end: string })`.

- [ ] **Step 1: Write the failing tests** in `test_ingredients_api.py`, using its `recipe()` helper and `POST /api/meal-plan` as `test_ingredient_notes.py` does:
  - `test_planned_recipes_names_this_weeks_meals_using_it`: recipes "Burger Bowls" (burger seasoning, onion) and "Salsa" (onion); plan Burger Bowls on 2026-12-15 dinner; `GET /api/ingredients?start=2026-12-14&end=2026-12-20` gives `planned_recipes == ["Burger Bowls"]` for `burger-seasoning` and `onion`, and `[]` for an ingredient only in Salsa.
  - `test_planned_recipes_lists_a_recipe_once`: Burger Bowls planned on 2026-12-15 and 2026-12-17 gives `["Burger Bowls"]`.
  - `test_planned_recipes_follows_merges`: merge `ground-cumin` into `cumin`, plan a recipe whose line says "ground cumin"; the `cumin` summary lists it.
  - `test_planned_recipes_empty_without_a_range`: plain `GET /api/ingredients` gives `[]` everywhere.
  - `test_planned_recipes_range_must_be_whole`: `?start=2026-12-14` alone is 422; `?start=2026-12-20&end=2026-12-14` is 422.
  - `test_planned_recipes_counts_a_repeat`: a repeat on Tuesdays starting 2026-12-01 (`POST /api/meal-plan/{entry_id}/repeat` as `test_repeats.py` does) shows in the week of 2026-12-14.

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/test_ingredients_api.py -k planned -v`
Expected: FAIL, `KeyError: 'planned_recipes'` or 422 mismatches.

- [ ] **Step 3: Implement**
  - `IngredientSummary.planned_recipes: list[str] = []`.
  - `async def list_ingredients(session, start: date | None = None, end: date | None = None) -> IngredientList`; `_overview` takes an optional `planned: dict[str, list[str]]` built by `async def _planned(session, seen, start, end) -> dict[str, list[str]]` from `plan.planned_meals` and `seen.identity.key(ing.name)` over each planned recipe's lines; `_summary` copies `planned.get(key, [])`.
  - Route: `start: date | None = None, end: date | None = None`; raise 422 when exactly one is given or `end < start`.
  - TS: add the field and the optional range (sent as query params); fixture default `planned_recipes: []`.

- [ ] **Step 4: Run backend tests, then the frontend typecheck**

Run: `cd backend && uv run pytest -q && uv run ruff check .`, then `cd ../frontend && npx tsc -b`
Expected: all pass.

- [ ] **Step 5: Commit** `git commit -m "List the week's recipes that use each ingredient"`

---

### Task 2: What a Needs a look row says, and in what order

**Files:**
- Modify: `frontend/src/ingredients.ts`
- Test: `frontend/src/ingredients.test.ts`

**Interfaces:**
- Produces:
  - `type LookFilter = "all" | "no_match" | "no_food" | "fix_line"`
  - `LOOK_FILTER_LABELS: Record<LookFilter, string>` = `{ all: "All", no_match: "No Kroger product", no_food: "No nutrition food", fix_line: "Line to fix" }`
  - `needsLook(item: IngredientSummary): boolean` (moved from `IngredientsPage.tsx`: any problem but `merge`)
  - `lookCounts(items: IngredientSummary[]): Record<LookFilter, number>` (`all` counts items that need a look; each other counts items with that problem)
  - `byLookOrder(a: IngredientSummary, b: IngredientSummary): number`: planned (`planned_recipes.length > 0`) first, then `recipe_count` descending, then name by `localeCompare` ignoring case.
  - `problemLine(item: IngredientSummary): string`
  - `fixAction(item: IngredientSummary): string`
- `PROBLEM_GROUPS` is deleted once Task 3 stops using it.

- [ ] **Step 1: Write the failing tests** (`describe("problemLine")`, `describe("fixAction")`, `describe("byLookOrder")`, `describe("lookCounts")`) with these exact values:

| problems | planned_recipes | recipe_count | `problemLine` | `fixAction` |
|---|---|---|---|---|
| `["no_food"]` | `["Burger Bowls with House Sauce and Ranch Fries"]` | 1 | `No nutrition food, so Burger Bowls with House Sauce and Ranch Fries has no calories` | `Pick a food` |
| `["no_food"]` | `["A", "B"]` | 4 | `No nutrition food, so 2 of this week's meals have no calories` | `Pick a food` |
| `["no_food"]` | `[]` | 3 | `No nutrition food, so 3 recipes have no calories` | `Pick a food` |
| `["no_food"]` | `[]` | 1 | `No nutrition food, so 1 recipe has no calories` | `Pick a food` |
| `["no_match"]` | `[]` | 4 | `Kroger has no product for it at this store` | `Find a product` |
| `["no_match", "no_food"]` | `[]` | 1 | `No Kroger product and no nutrition food` | `Fix both` |
| `["fix_line"]` | `[]` | 2 | `A recipe line needs fixing` | `Fix the line` |
| `["merge", "no_match", "fix_line"]` | `[]` | 2 | `Kroger has no product for it at this store, and a recipe line needs fixing` | `Find a product` |

  `byLookOrder`: `[thai basil (4, unplanned), burger seasoning (1, planned), dark soy (3, unplanned), Bay leaf (3, unplanned)]` sorts to `burger seasoning, Bay leaf, dark soy, thai basil`.
  `lookCounts` over `[no_match+no_food, no_food, merge only]` gives `{ all: 2, no_match: 1, no_food: 2, fix_line: 0 }`.

- [ ] **Step 2: Run to see them fail**

Run: `cd frontend && npx vitest run src/ingredients.test.ts`
Expected: FAIL, the new exports are not defined.

- [ ] **Step 3: Implement** the exports in `ingredients.ts`, reusing `recipeCount`.

- [ ] **Step 4: Run to see them pass**

Run: `npx vitest run src/ingredients.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit** `git commit -m "Say what each Needs a look row breaks and order this week's first"`

---

### Task 3: The Ingredients page: fixes first

**Files:**
- Modify: `frontend/src/pages/IngredientsPage.tsx`
- Test: `frontend/src/pages/IngredientsPage.test.tsx`, `frontend/src/pages/IngredientsStyles.test.tsx`

**Interfaces:**
- Consumes: Task 1 `api.listIngredients({ start, end })`; Task 2 exports; `startOfWeek`, `addDays`, `toISODate` from `src/dates.ts` (the week is Monday to Sunday around the device's today).
- Produces: route state `{ from: "look" }` on every link from a Needs a look row, read by Task 7.

The layout, from the board:
- Header row: `PageHeader` "Ingredients" (no description; the restock count moves into the Staples card), and at its right a search `Input` (type search, `aria-label="Search ingredients"`, placeholder `Search all N ingredients`), full width under the title on a phone.
- Desktop body: two columns, the main column `minmax(0,1fr)` and the Staples aside 320px (`grid-cols-[minmax(0,1fr)_--spacing(80)]`, or the nearest token width), aligned to the top. Phone: one column, in the order Needs a look, Might be the same, Staples.
- **Needs a look card** (`aria-label="Needs a look"`): heading "Needs a look" with its count muted beside it; at the heading's right, `ToggleGroup` label "Group by" (By ingredient / By recipe), stored per device as today (`ingredients-look-by`).
  Under it, `ToggleGroup` label "Show", `size="sm"`, one option per `LookFilter` whose count is above 0 (All always), each label with its count ("No Kroger product 9").
  The board draws these as pills; the design system's single-choice control is ToggleGroup, so use it (a pressed-chip component, if wanted, joins the design system with PR 2's multi-select filters).
  A muted line: "This week's meals first, then by how many recipes use it."
  Rows, sorted by `byLookOrder`, the first 6, then a ghost Button "Show N more" (with a chevron-down icon) that shows the rest; there is no Show fewer.
  Each row is a three-part grid (stacks on a phone): the name as a link to `/ingredients/:key` with state `{ from: "look" }`, the note badge after it as today, `problemLine` muted under it; then `recipeCount(...)` muted with a `Badge variant="info"` "This week" under it when planned; then a secondary Button rendering a Link to the same place, labelled `fixAction(item)`, its accessible name including the ingredient ("Pick a food for burger seasoning").
  By recipe keeps today's `LookByRecipe` and `RecipeAttentionList` inside this card, without the Show filter.
  Nothing to look at: today's EmptyState "Nothing needs a look" inside the card.
- **Might be the same card** (`aria-label="Might be the same"`), only when there are suggestions: heading with count, the line "Merging makes them one ingredient with one product and one food. You can unmerge from the ingredient page.", then today's `SuggestionRow`s with Merge (secondary, with a merge icon) and Not the same (ghost). Its error Alert and focus handling stay as today.
- **Search on**: a non-blank query replaces both columns with one "Results" card (`aria-label="Results"`) of today's `IngredientRow`s matching `matchesSearch`, or "No ingredients match “q”." Clearing it puts the page back.
- **Show all N ingredients**: a ghost Button at the page foot toggles an "All ingredients" card of today's `IngredientRow`s; `aria-expanded` set.
- `?view=` links keep working: `look` focuses the Needs a look heading (made focusable with `tabIndex={-1}`), `staples` the Staples heading, `all` opens All ingredients and focuses its heading. The view memory (`ingredients-view`) and the three-way switch go.
- Route state `{ focus: "view" }` (sent by an ingredient page that no longer exists) now focuses the search box, once, then is cleared as today.

- [ ] **Step 1: Write the failing tests**, replacing the view-switcher tests:
  - "lists this week's problems first": two items, `planned_recipes` on the one with fewer recipes; rows in `within(region "Needs a look").getAllByRole("listitem")` read planned first; that row has the text "This week".
  - "shows six then the rest": eight items; six rows and a "Show 2 more" button; pressing it shows eight and the button goes.
  - "filters by problem": `no_match` on one, `no_food` on another; pressing "No nutrition food 1" in group "Show" leaves one row.
  - "hides a filter with nothing in it": no `fix_line` problems, no "Line to fix" option.
  - "links the fix with where it came from": the "Find a product for dark soy sauce" link has href `/ingredients/dark-soy-sauce` and navigates with state `{ from: "look" }` (probe `useLocation().state` as the existing focus test does).
  - "Needs a look counts merges apart": one `merge`-only item and one suggestion; heading reads "Needs a look 0" with the empty state, and "Might be the same 1".
  - "search replaces the sections": typing "oli" shows region "Results" with olive oil and no region "Needs a look".
  - "Show all lists every ingredient": the button's `aria-expanded` goes true and region "All ingredients" lists every name.
  - "a view link focuses its section": `/ingredients?view=look` focuses heading "Needs a look"; `?view=all` opens and focuses "All ingredients".
  - Review Focus 1: every `product: null`, one `no_food` item: no "No Kroger product" option; the row reads its `no_food` line.
  - Review Focus 2: a 60-character name renders in the row (the layout check is in Task 8's browser pass).
  - Review Focus 5: `ingredientList()` shows "Nothing needs a look", no region "Might be the same".
  - Fetch check: `mockBackend` sees `GET /api/ingredients?start=<monday>&end=<sunday>` for a fixed system time (`vi.setSystemTime(new Date(2026, 11, 15))` gives `start=2026-12-14&end=2026-12-20`).
  - `IngredientsStyles.test.tsx`: point its cases at the new regions (Needs a look, Might be the same, Results, All ingredients) and keep `oldClassesIn` and `expectNoBrowserMargins` checks.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/pages/IngredientsPage.test.tsx src/pages/IngredientsStyles.test.tsx`
Expected: FAIL on the new regions and texts.

- [ ] **Step 3: Implement** the layout above in `IngredientsPage.tsx`, leaving the Staples aside as today's `StaplesView` in the aside column for now (Task 4 rebuilds it).

- [ ] **Step 4: Run the page's tests and the whole suite**

Run: `npx vitest run src/pages/Ingredients` then `npm test`
Expected: PASS. Other screens' tests that clicked the old "Needs a look" switch (search with `grep -rn "Needs a look" src --include=*.test.tsx`) follow the new markup.

- [ ] **Step 5: Commit** `git commit -m "Put what needs a look first on Ingredients, this week's meals at the top"`

---

### Task 4: Staples, compact

**Files:**
- Modify: `frontend/src/pages/IngredientsPage.tsx` (`StaplesView`, `StapleGroup`)
- Test: `frontend/src/pages/IngredientsPage.test.tsx`, `frontend/src/pages/IngredientsStyles.test.tsx`

**Interfaces:**
- Consumes: today's `setStock(item, in_stock)`, `addStaple(name)`, `useRefocus`, `kept`.

From the board, one Card `aria-label="Staples"` in the aside:
- Heading "Staples" (focusable for `?view=staples`), the line "Things you keep at home. When one runs out it goes on the grocery list."
- "Out of stock, on the list" with its count: rows of the name (link to its page) and an outline Button "In stock" (`aria-label="<name>: in stock"`), 44px rows.
- "In stock" with its count, the line "Choose one when it runs out. You can undo.", then the names as a wrapping list of outline pill buttons (`aria-label="<name>: mark out of stock"`), the first 10, then a ghost "Show all N" with a chevron.
  Pressing one marks it out of stock (it moves to the list above) and shows, in the card, a `role="status"` line "Marked <name> out of stock." with an Undo button that sets it back in stock; the next stock action replaces it.
- "New staple": the add form (`aria-label="Add a staple"`, placeholder "Add a staple"), secondary Button "Add".
- No staples: today's EmptyState "No staples yet" in the card.
- Errors: today's Alert, inside this card.
- Focus: after In stock, focus goes to the next row's In stock, or the In stock heading when none is left; after a pill, to the status line's Undo; after Undo, back to the pill; a failed write puts focus back on the control that was pressed.

- [ ] **Step 1: Write the failing tests**:
  - "lists out of stock first, with In stock on each": two out, one in; region "Staples" has "Out of stock, on the list 2" and buttons "rice: in stock", "coffee: in stock".
  - "marks one out of stock with undo": press "salt: mark out of stock"; `PUT /api/pantry/:id` with `{ in_stock: false }`; status "Marked salt out of stock."; Undo sends `{ in_stock: true }` and the pill is back.
  - "shows ten then the rest": twelve in stock; ten pills and "Show all 12".
  - Review Focus 4: the PUT answers 500: salt is back among the pills, the Alert shows inside region "Staples", and the pressed pill has focus.
  - Delete the "N to restock" / "Fully stocked" header tests (the header has no description now).

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/pages/IngredientsPage.test.tsx -t Staples`
Expected: FAIL.

- [ ] **Step 3: Implement** the card.

- [ ] **Step 4: Run** `npx vitest run src/pages/Ingredients` then `npm test`
Expected: PASS.

- [ ] **Step 5: Commit** `git commit -m "Show staples compact beside what needs a look, out of stock first"`

---

### Task 5: Product and food search, without the dialog

**Files:**
- Modify: `frontend/src/components/ProductPicker.tsx`
- Modify: `frontend/src/components/Nutrition.tsx`
- Test: existing tests of the pickers (`GroceryPricing.test.tsx`, `RecipeNutrition.test.tsx`, `IngredientPage.test.tsx`) must pass unchanged.

**Interfaces:**
- Produces: `ProductSearch({ line, onPick, autoFocus?, layout })` and `FoodSearch({ line, recipeId?, onPick, autoFocus?, layout })` exported from the same files.
  `layout: "dialog" | "inline"`: `"dialog"` renders exactly today's modal body markup (the legacy `modal-*` classes, which move with the Grocery and Recipe detail PRs); `"inline"` renders Tailwind markup: the search Input with a secondary "Search" Button beside it, then rows of name (medium), "size · $price · aisle" muted, and a secondary "Use this" Button per row, divided like `CARD_LIST`.
  Both hold the query, debounce and load exactly as the modals do today.
- `ProductPickerModal` and `FoodPickerModal` keep their props and render `<ProductSearch layout="dialog" .../>` inside their `Dialog`, followed by their own extra rows (Don't price this, Back to automatic, Open the page) as today.

- [ ] **Step 1: Run the picker tests as the baseline**

Run: `npx vitest run src/pages/GroceryPricing.test.tsx src/pages/RecipeNutrition.test.tsx src/pages/IngredientPage.test.tsx`
Expected: PASS.

- [ ] **Step 2: Extract** the two components as above (pure refactor in dialog layout).

- [ ] **Step 3: Write a test for the inline layout** in a new `frontend/src/components/ProductPicker.test.tsx`: rendered with `layout="inline"`, the search box holds the ingredient's own name ("dark soy sauce" from key `dark-soy-sauce`), results from `GET /api/pricing/alternatives` list "Kikkoman Soy Sauce" with "10 fl oz · $2.99 · Aisle 16" and a "Use this" button (accessible name "Use Kikkoman Soy Sauce"), and pressing it calls `onPick("<product_id>")`.

- [ ] **Step 4: Run** `npx vitest run src/components src/pages/GroceryPricing.test.tsx src/pages/RecipeNutrition.test.tsx src/pages/IngredientPage.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit** `git commit -m "Let the product and food searches stand outside their dialogs"`

---

### Task 6: The ingredient page: every control in reach

**Files:**
- Modify: `frontend/src/pages/IngredientPage.tsx`
- Test: `frontend/src/pages/IngredientPage.test.tsx`, `frontend/src/pages/IngredientStyles.test.tsx`

**Interfaces:**
- Consumes: the page's existing actions, refs and dialogs; nothing new from the API.

From the board, top to bottom:
- A back link with an arrow-left icon, 44px tall: "Ingredients" to `/ingredients` (Task 7 adds "Needs a look").
- Header: the name as the page heading; under it, muted, "Also called <names> (merged in) · Unmerge" when merged (each merged name keeps its own Unmerge; one merged name reads inline as drawn, several list as today's group).
- At the header's right, when a staple, a staple panel: out of stock is the warning surface (`bg-warning-subtle` or the nearest warning token, warning text, an alert-triangle icon) reading "Staple, out of stock · on the grocery list" with an outline "In stock" Button; in stock is the muted surface reading "Staple, in stock" with an outline "Out of stock" Button (my call: the board draws only the out case). It replaces today's Pantry card's switch; the same write and refocus.
- Body: desktop two columns, main `minmax(0,1fr)` and aside 360px; phone one column, main first.
- **Main: "Used in N recipes"** card (`aria-label="Used in"` kept, heading text "Used in 3 recipes" via `recipeCount`), a ghost "Re-read all N lines" with a refresh icon at the heading's right, then each line: the recipe title as a link, the line verbatim muted under it (today's `lineText`), its issue Badge when it has one, and a ghost "Edit line" Button on every line opening today's LineFixer in place (it was "Fix", on flagged lines only).
- **Aside, in order:**
  - "Priced as" card (`aria-label="Priced as"`), only when pricing is on: the product name medium; muted "size · price" with the regular price struck through and the offer in success text ("$1.49 with offer") when there is one, then "· picked by you" / "· picked automatically" / "· not priced, by you" / "· not looked up yet"; actions: secondary "Change product", ghost "Don't price this", ghost "Back to automatic" (only when hand-picked, as today).
  - "Counted as" card (`aria-label="Counted as"`): per food entry, the food name medium, muted "USDA · N kcal per 100 g · the default food" / "· picked by you" / "doesn't count", the state label above it when the entry has one ("cooked"); actions: secondary "Change food", ghost "It doesn't count", ghost "Back to default" as today.
  - "Note" card: "Only you see it, on the grocery list and here." and today's note editor (outline "Add a note" with a pen icon when empty).
  - "Might be the same as" card as today, when there are suggestions.
  - Foot actions, ghost with icons, stacked: "Same as another ingredient…" (merge icon), "Keep it as a staple" (when not one) or "Stop keeping it as a staple" (x icon, when one).
- Page-level banners (merged here, moved, errors) stay above the header as today.

- [ ] **Step 1: Write the failing tests**, updating those that named the old cards:
  - "out of stock staple offers In stock in the header": staple out; text "Staple, out of stock · on the grocery list"; pressing "In stock" PUTs `{ in_stock: true }` and the panel reads "Staple, in stock".
  - "every line has Edit line": two lines, one flagged; two "Edit line" buttons; the flagged one shows its issue badge.
  - "Priced as shows the offer": `itemPrice` with promo; region "Priced as" has "$1.49 with offer" and "picked by you".
  - "no Priced as when pricing is off": `product: null`; no region "Priced as" (Review Focus 1).
  - "every control is reachable": for a merged, hand-picked staple with a note and a suggestion, each of the buttons in Global Constraints is found by role and name.
  - Review Focus 2: a 60-character name is the heading.
  - `IngredientStyles.test.tsx`: point at the new regions; keep its old-class and margin checks.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/pages/IngredientPage.test.tsx src/pages/IngredientStyles.test.tsx`
Expected: FAIL on the new texts and regions.

- [ ] **Step 3: Implement** the layout.

- [ ] **Step 4: Run** `npx vitest run src/pages/Ingredient` then `npm test`
Expected: PASS.

- [ ] **Step 5: Commit** `git commit -m "Lay out an ingredient's page with its staple state first and every control in reach"`

---

### Task 7: The ingredient that needs a fix

**Files:**
- Modify: `frontend/src/pages/IngredientPage.tsx`
- Test: `frontend/src/pages/IngredientPage.test.tsx`

**Interfaces:**
- Consumes: Task 3's route state `{ from: "look" }`; Task 5's `ProductSearch` and `FoodSearch` with `layout="inline"`; `api.pricingStatus()` for the store's name.

When `problems` has `no_match`, `no_food` or `fix_line`:
- The back link reads "Needs a look" and goes to `/ingredients?view=look` when the route state says `from: "look"`; otherwise it stays "Ingredients".
- Beside the heading, one `Badge variant="warning"` with an alert icon per problem: "No Kroger product", "No nutrition food", "Line to fix".
- The main column starts with a fix card per problem, before Used in:
  - `no_match`: "Find a product" (`aria-label="Find a product"`): "<store name> has nothing called <name>. Search in your own words:" (store from `pricingStatus`, "Your store" when it has none), then `ProductSearch layout="inline"`, its pick going through the page's existing `change("store", () => api.setMatch(key, id))`; then a rule and "Or:" muted with an outline "Same as <to_name>" (merge icon) opening the MergeDialog with the first suggestion that names this ingredient, or "Same as another ingredient…" when there is none, and a ghost "Don't price this".
    The Priced as card is left out of the aside while this card shows.
  - `no_food`: "Pick a food" (`aria-label="Pick a food"`) with "No USDA food is chosen for <name>, so its recipes have no calories. Search in your own words:", `FoodSearch layout="inline"` through the existing `change("nutrition", ...)` for the entry with status `none`, then "Or:" with a ghost "It doesn't count".
    The Counted as card stays in the aside for the other entries.
  - `fix_line` only: no extra card; Used in moves first and its flagged lines come first.
- Once a fix lands and the reload clears the problem, its card goes and focus moves to the next fix card's search, or the heading when none is left.

- [ ] **Step 1: Write the failing tests**:
  - "a no-product ingredient opens on the product search": `problems: ["no_match"]`; region "Find a product" first among the regions; the text names the store; "Use Kroger Brewed Soy Sauce" sends `PUT /api/pricing/match` with that product; after the reload with no problem, the region is gone.
  - "offers the suggested twin": a suggestion to `soy-sauce`; "Same as soy sauce" opens the merge dialog for that pair.
  - "a no-food ingredient opens on the food search": region "Pick a food" and "It doesn't count".
  - "the back link says where you came from": with state `{ from: "look" }` the link reads "Needs a look" and goes to `/ingredients?view=look`; without it, "Ingredients".
  - Review Focus 1: pricing off, `problems: ["no_food"]`; no region "Find a product", no "Store" text.

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/pages/IngredientPage.test.tsx -t fix`
Expected: FAIL.

- [ ] **Step 3: Implement** the fix state.

- [ ] **Step 4: Run** `npm test && npm run lint && npm run build`
Expected: PASS.

- [ ] **Step 5: Commit** `git commit -m "Open an ingredient that needs a fix on its fix"`

---

### Task 8: Check it in a browser, then open the PR

**Files:**
- Modify: `docs/superpowers/specs/2026-12-13-design-system-migration-design.md` (Non-goals)
- Modify: any file the browser pass shows wrong.

- [ ] **Step 1: Point the migration spec at the redesign**: under its Non-goals, after the two layout bullets, add one line: "Superseded for the screens the redesign covers: see `2026-12-15-redesign-design.md`."

- [ ] **Step 2: Run the app with live-shaped data and the fake Kroger** (memory `e2e-with-fake-kroger`: scratch sqlite, fake Kroger on :8765, `client.API_BASE` patched), seeded with: a 60-character ingredient name, a 70-character recipe title planned this week, 12 problems across all four kinds, 3 suggestions, 4 staples out and 12 in, one merged ingredient with a hand-picked product on offer and a note.

- [ ] **Step 3: Check each frame against the board** (Ingredients, One ingredient, One ingredient that needs a fix) at 1280 and 390 wide and at 721 and 719 (each side of `PHONE`), in light and dark, with the pricing on and with it off.
  Fix anything that is off: alignment, spacing against the board, wrapping, truncation, contrast, focus rings, hover fills.
  Each fix gets a test where one can pin it, and a commit.

- [ ] **Step 4: Full gate**

Run: `cd frontend && npm test && npm run lint && npm run build`, `cd ../backend && uv run pytest -q && uv run ruff check .`
Expected: all pass.

- [ ] **Step 5: Commit the spec pointer, push once, open the PR** to `main` titled "Redesign Ingredients and the ingredient page", body written with the `mattpocock-skills:pr` skill, linking the board and both specs, ending with the PR attribution line.
