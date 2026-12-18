# Recipe detail redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the board's Recipe detail screen ("RecipeDetail" at 1280 and "RecipeDetailPhone" at 390) into the app, with Add to plan, a More menu holding Duplicate and Delete, a cost card and a per-serving card, and every rule the page owns moved out of `styles.css`.

**Architecture:** The backend gains one additive endpoint, `POST /api/recipes/{id}/duplicate`.
Everything else the board shows already has a source: the recipe, its cost and its nutrition as today, and this week's and next week's planned meals from `GET /api/meal-plan`.
The page's text rules (the plan mark, the cost and nutrition lines, the chooser's days) live in one pure module, `recipeDetail.ts`, with unit tests.
The page is split into focused components under `components/detail/`, built from tokens, Tailwind and `@rudehn/ui`.

**Tech Stack:** FastAPI, SQLAlchemy async, pytest; React 18.3, react-router 6, Tailwind v4, `@rudehn/ui` 0.8.0 (Button, Badge, Card, Menu, Popover, Dialog, Stepper, ToggleGroup, Alert), lucide-react, Vitest and Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-15-redesign-design.md`, section "Recipe detail (PR 3)", read with its Goals, Anti-goals, Constraints, Verification and "Decided by the owner".
The migration spec `docs/superpowers/specs/2026-12-13-design-system-migration-design.md` still binds (tokens only, `@rudehn/ui` over local copies, preflight off, each screen's rules leave `styles.css`).
Board: https://claude.ai/artifact/QsUKv1h4iizCwfTsMDZBEL, frames "RecipeDetail" and "RecipeDetailPhone".
PNG copies, while the scratch folder lasts: `/private/tmp/claude-503/s/244286462801/scratchpad/review/RecipeDetail.png` and `RecipeDetailPhone.png`.

**Branch:** `redesign-detail` in worktree `/Users/nathanrude/Development/recipes-redesign-detail`, cut from `origin/main` after #49.
Never touch `/Users/nathanrude/Development/recipes`.

## Global Constraints

- Tokens only, no raw colour, no literal pixel or hex copied from the board; translate the board's values to tokens and Tailwind classes.
  The one exception is the photo's cap, which is the image file's own width read at load time, not a design value.
- `@rudehn/ui` components over local copies. If the design system lacks something or has a bug, fix it in `/Users/nathanrude/Development/design-system` and develop against a local build (copy `packages/ui/dist`, `package.json` and `styles.css` over `frontend/node_modules/@rudehn/ui`, then `rm -rf frontend/node_modules/.vite`); ask the owner before publishing. Never commit a local path.
- Preflight is off: every `p`, `ul`, `ol`, `h1`-`h3` sets its own margin and padding.
- The `phone:` variant means below 720px (`src/layout.ts` PHONE); text that differs by width uses `useMediaQuery(below(PHONE))`, never two copies hidden by CSS.
- Touch control text at least 16px on coarse pointers; touch targets at least 44px.
- Domain words from `CONTEXT.md`: one-off meal, suggestion, staple, label, pick. "Plan" in new copy (the route stays `/planner` until PR 6).
- Recipe text renders verbatim (ADR 10): ingredient names, steps and the description are never rewritten.
- Every cost keeps its coverage (ADR 6): "7 of 8 lines priced"; absent cost data says nothing, never "$0.00".
- Tests query roles and labels, never class names; class checks live only in `*Styles.test.tsx`.
- Never the em dash in code, copy, comments or commits; use "-".
- Never run a formatter; lines wrap at about 100 columns.
- Commit subjects are plain sentences, no prefix, no Co-Authored-By line.
- Backend changes are additive; the frontend and backend ship in this one PR.
- Gate: `cd frontend && npm test && npm run lint && npm run build`; `cd backend && uv run pytest -q && uv run ruff check .`.

## Review Focus

1. Pricing off, no store, or nothing priced: no cost card, no per-line cost or "Not priced", and the per-serving card stays its own width in the same place; with neither card, the actions sit straight above the columns with no empty gap (Task 3 tests, Task 6 screenshots).
2. A recipe with no servings: no stepper, the cost card leads with "est. $7.46" and no "a serving", the per-serving card says the recipe doesn't say how many it serves, and Add to plan still adds (servings null) (Task 2 and Task 3 tests).
3. A recipe planned twice, by a repeat, only earlier this week, or only next week: the mark names the nearest planned day from today, else the latest before it, and after Add to plan it re-reads to the day just added if that is nearer (Task 2 and Task 5 tests).
4. Add to plan tapped twice fast, or failing: one entry is made, and a failure says so in the chooser and keeps it open with the choice intact (Task 5 tests).
5. No photo, a photo smaller than its box, and a long title: no grey placeholder block, a small photo is never stretched past its file width, and the title wraps without pushing the actions off screen at 390 (Task 3 tests and Task 6 screenshots).

---

### Task 1: Duplicate a recipe

**Files:**
- Modify: `backend/app/routes/recipes.py` (new route after `create_recipe`)
- Modify: `frontend/src/api.ts` (`duplicateRecipe`)
- Test: `backend/tests/test_recipe_duplicate.py` (new), `frontend/src/api.test.ts`

**Interfaces:**
- Produces: `POST /api/recipes/{recipe_id}/duplicate` -> 201 `RecipeOut`, 404 for an unknown id.
- Produces: `api.duplicateRecipe(id: number): Promise<Recipe>`.
- The copy's title is `f"{title} (copy)"`, cut to the title column's 200 characters by shortening the original title, never the suffix.
- Copied: description, instructions, prep and cook minutes, servings, source URL, tags, meals, and every ingredient row (name, quantity, unit, position, source_line).
- Not copied: planned meals, repeats, picks, suggestion history, cooked dates. `created_at` is now, so the copy sorts first under Recently added.
- The image file is copied to a new file name (same extension, new uuid, the way `upload_image` names one), so deleting either recipe leaves the other's photo.

- [ ] **Step 1: Write the failing tests** in `backend/tests/test_recipe_duplicate.py`, using the `client` and `images_dir` fixtures:
  - `test_duplicate_copies_the_recipe`: every copied field above equals the original's, ingredient rows in the same order, and the ids differ.
  - `test_duplicate_title_says_copy`: "Turkey bowls" becomes "Turkey bowls (copy)"; a 200-character title gives a 200-character copy title ending in " (copy)".
  - `test_duplicate_copies_the_photo_to_its_own_file`: the copy's `image_filename` differs and exists; deleting the original leaves the copy's file.
  - `test_duplicate_leaves_the_plan_alone`: a recipe on the plan and picked this week; after duplicating, `GET /api/meal-plan` and the week's picks name only the original.
  - `test_duplicate_unknown_recipe_is_404`.
- [ ] **Step 2: Run them to verify they fail.** Run: `cd backend && uv run pytest tests/test_recipe_duplicate.py -q`. Expected: FAIL (405 or 404 on the route).
- [ ] **Step 3: Implement** the route with `_get_recipe` and the same construction `create_recipe` uses, and `duplicateRecipe` in `api.ts` with an `api.test.ts` case for its method and path.
- [ ] **Step 4: Run the backend suite and ruff, and the api test.** Run: `uv run pytest -q && uv run ruff check .` and `cd ../frontend && npx vitest run src/api.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** "Duplicate a recipe, with its own copy of the photo".

### Task 2: The detail page's text rules

**Files:**
- Create: `frontend/src/recipeDetail.ts`
- Test: `frontend/src/recipeDetail.test.ts`

**Interfaces:**
- Consumes: `PlannedMeal`, `RecipeCost`, `RecipeNutrition`, `Recipe`, `Meal` from `api.ts`; `toISODate`, `fromISODate`, `startOfWeek`, `addDays` from `dates.ts`.
- Produces, all pure:
  - `metaLine(r: Pick<Recipe, "prep_minutes" | "cook_minutes" | "servings">): string | null` gives "Prep 10 min · cook 10 min · serves 6", dropping each missing part ("Cook 25 min · serves 4", "Prep 5 min"), null with none. The source link is not part of it; the page adds "· from <link>".
  - `planWindow(today: string): { start: string; end: string }`: this week's Monday to next week's Sunday.
  - `planMark(meals: PlannedMeal[], recipeId: number, today: string, short: boolean): string | null`. Picks the earliest of this recipe's dates on or after today, else the latest before today; null when none.
    - Long: "On the plan · Tue Dec 15, tonight" when it is today and a dinner, "On the plan · Tue Dec 15, today" for another meal today, "On the plan · Thu Dec 17" otherwise.
    - Short (phone): "On the plan · tonight", "On the plan · today", "On the plan · Thu".
  - `chooserWeeks(today: string): { label: "This week" | "Next week"; days: { date: string; past: boolean }[] }[]`: two weeks of seven days, Monday first, `past` for days before today.
  - `defaultMeal(meals: Meal[]): Meal`: "dinner", unless the recipe names its meals and dinner is not one of them, then its first.
  - `costLines(cost: RecipeCost, shownServings: number | null, recipeServings: number | null, short: boolean): { headline: string; detail: string }`. The total scales by `shownServings / recipeServings` as the ingredient amounts do; the per serving figure does not change.
    - Headline: "$1.24 a serving", or "est. $7.46" when `per_serving` is null.
    - Detail, long: "$7.46 for 6 · 7 of 8 lines priced; green onion is not", "...; green onion and salt are not", "...; green onion, salt, parsley and 2 more are not", "$7.46 for 6 · all 8 lines priced"; without servings the "$7.46 for 6 · " part is left out.
    - Detail, short: "$7.46 for 6 · 7 of 8 priced", "$7.46 for 6 · all priced".
    - Unpriced names are the lines with `cost === null`, named by `key` with "-" read as a space, in recipe order, duplicates once.
  - `nutritionLines(n: RecipeNutrition, short: boolean): { headline: string; detail: string } | null`. Null when `total_lines === 0`.
    - With a figure, headline "173 kcal". Detail, long: "19 g protein · 9 g fat · 5 g carbs · 650 mg sodium." then, when something is not counted, a sentence:
      - one line with no amount: "Green onion has no amount, so it is not counted.";
      - one line left out by the owner: "Salt is left out, as you chose.";
      - several: "Not counted: green onion and salt (no amount), parsley (left out)."
    - Detail, short: "19 g protein", then " · green onion not counted" for one, " · 2 not counted" for several.
    - Without a figure, headline "Nutrition unavailable"; detail "2 of 8 ingredients can't be counted." or "The recipe doesn't say how many it serves."
    - Figures are whole numbers, as `Nutrition.tsx` rounds today (the board's tenths are not kept).

- [ ] **Step 1: Write the failing tests** in `recipeDetail.test.ts`, one `describe` per function, with every string above as an expected value, and these cases besides:
  - `planMark`: planned Tue and Thu with today Wed gives Thu; planned only Mon with today Wed gives Mon; a repeat's day (`entry_id: null`) counts; another recipe's meals are ignored; a breakfast today gives "today"; next Tuesday gives "On the plan · Tue Dec 22".
  - `chooserWeeks`: today Wed Dec 16 gives Mon Dec 14 to Sun Dec 27, with Mon and Tue past; today Sunday gives six past days.
  - `defaultMeal`: `[]` gives dinner, `["breakfast", "dinner"]` gives dinner, `["breakfast", "lunch"]` gives breakfast.
  - `costLines`: stepping from 6 to 12 servings doubles the detail's total and keeps the headline; a cost with no unpriced line says "all 8 lines priced".
  - `nutritionLines`: `total_lines: 0` gives null; one line both unmeasured and skipped is named once, as left out.
- [ ] **Step 2: Run them to verify they fail.** Run: `cd frontend && npx vitest run src/recipeDetail.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the functions. Use the `money` formatter the recipe cards use (`grep -rn "money" src/recipeCards.ts src/price.ts`) rather than a new one, and the date formatters in `dates.ts` (add `formatShortWeekday` there only if none fits).
- [ ] **Step 4: Run them, then the suite.** Run: `npx vitest run src/recipeDetail.test.ts && npm test`. Expected: PASS.
- [ ] **Step 5: Commit** "Add the recipe page's plan mark, cost and nutrition lines".

### Task 3: The header, the actions and the two summary cards

**Files:**
- Modify: `frontend/src/pages/RecipeDetailPage.tsx`
- Create: `frontend/src/components/detail/RecipeHeader.tsx`, `frontend/src/components/detail/SummaryCards.tsx`, `frontend/src/components/detail/RecipeActions.tsx`
- Modify: `frontend/src/components/RecipeBits.tsx` (`RecipePhoto` gains `capToFile?: boolean`)
- Modify: `frontend/src/components/RecipeCard.tsx` (the title link carries `state={{ from: pathname + search }}`)
- Modify: `frontend/src/components/Nutrition.tsx` (delete `NutritionStatus`; the card replaces it)
- Test: `frontend/src/pages/RecipeDetailPage.test.tsx`, `frontend/src/pages/RecipeNutrition.test.tsx`, new `frontend/src/pages/RecipeDetailStyles.test.tsx`

**Interfaces:**
- Consumes: Task 1's `api.duplicateRecipe`; Task 2's `metaLine`, `planWindow`, `planMark`, `costLines`, `nutritionLines`.
- The page loads `api.listMealPlan(planWindow(today))` beside the recipe, cost and nutrition. A failure there leaves the mark off and never fails the page. It exposes `reloadPlan()` for Task 5.
- `RecipeActions({ recipe, cookLink, phone, addToPlan }: { ...; addToPlan: ReactNode })`: the Add to plan control is a slot. Task 3 fills it with a plain, inert Add to plan button; Task 5 fills it with `<AddToPlan trigger={thatButton} />`.
- `RecipePhoto` with `capToFile` sets `style.maxWidth` to the loaded image's `naturalWidth` in px, centred in its box. Without it the photo behaves as today (the Recipes page and pickers are unchanged).

The layout follows the board frames.

**Desktop (720px and up):**
- A "Recipes" back link with an ArrowLeft icon above everything. It goes to `location.state.from` when that starts with `/recipes`, else to `/recipes`, so the list comes back with its search.
- The hero: the photo in a fixed 4:3 column (`w-80` at 1280, narrower between 720 and 1024 so the text keeps room) beside the text column, top-aligned.
  - No photo: no placeholder; the text column takes the full width.
- The text column, in order:
  - the h1 title, 2xl semibold, `m-0`, wrapping freely;
  - the meta line, muted, then " · from " and the `source_label` link (new tab, `rel="noopener noreferrer"`, underlined as the board draws it), all one wrapping paragraph;
  - the plan mark as a `Badge` (info), when `planMark` gives one;
  - the actions row: Start cooking (primary, only when there are steps), Add to plan (secondary, CalendarPlus icon), Edit (ghost, Pencil icon, a link to the form), and a ghost icon button named "More actions" with Ellipsis, opening a `Menu` with Duplicate (Copy icon) and Delete (Trash2, destructive);
  - the summary cards in two equal columns: the cost card then the per-serving card. A card that has nothing to say is left out and the other keeps its half width.
- The description, when there is one, as `DescriptionParagraphs` in a muted prose block under the hero, full width, before the columns. It is not on the board; it stays because no behaviour is lost.

**Phone (below 720px):**
- One top row: the back link at the start; an Edit icon button (Pencil, named "Edit") and the More actions button at the end.
- The photo full-bleed, 16:9, edge to edge (negative margin of the page padding), capped by its file width and centred.
- The title, then the meta line with "from <link>" on its own line, then the short plan mark.
- Start cooking full width, then Add to plan full width (secondary).
- The two summary cards side by side, short text.

**Cards:**
- Cost card: label "Cost at <store name>" (phone: "Cost"), the headline large semibold, the detail muted. Shown when the cost has `priced > 0`.
- Per-serving card: label "Per serving", the headline large semibold, the detail muted, then a link-styled button "Breakdown" (or "See why" without a figure) that opens the breakdown and scrolls to it, as `explainNutrition` does today. Shown when `nutritionLines` is not null.

**Duplicate and Delete:**
- Duplicate calls `duplicateRecipe` and goes to the copy's edit form (`/recipes/<new id>/edit`); a failure shows in the page's `Alert` as `action.error` does today.
- Delete opens a design-system `Dialog` titled "Delete <title>?" with the body "This also takes it off your plan." and the buttons Cancel and Delete (destructive). Delete goes back to `/recipes`. `window.confirm` goes away.

- [ ] **Step 1: Write the failing behaviour tests** in `RecipeDetailPage.test.tsx`, by role and label, and move today's tests onto the new markup (the `.qty` helper waits for Task 4):
  - the h1, "Prep 10 min · cook 20 min · serves 4", and the "from <label>" link with `target="_blank"`;
  - with `GET /api/meal-plan` answering a dinner today, "On the plan · <date>, tonight"; with it failing, no mark and the page still shows;
  - the back link goes to `/recipes` by default and to `/recipes?q=turkey` when the card link set it;
  - More actions opens a menu with Duplicate and Delete; Duplicate posts and lands on the copy's edit form;
  - Delete opens a dialog; Cancel keeps the recipe, Delete calls `DELETE` and lands on `/recipes`, a failed delete shows its message;
  - the cost card reads "Cost at <store>", "$1.24 a serving" and the detail line; with `recipeCost` null, or `priced: 0`, there is no "Cost" text;
  - the per-serving card reads "173 kcal" and its detail; Breakdown opens the breakdown; with `total_lines: 0` there is no "Per serving";
  - on a phone (mock `matchMedia` the way `RecipesPage.test.tsx` does): one "Edit" link with no text, "Cost", the short lines, "On the plan · tonight".
  - Move `RecipeNutrition.test.tsx`'s header-line tests (`shows the figure per serving...`, `withholds the figure...`, `says when the recipe does not say how many it serves`, `says nothing about a recipe with nothing measured`) onto the card's text.
- [ ] **Step 2: Write `RecipeDetailStyles.test.tsx`:** the photo column is `aspect-4/3`; `capToFile` sets `max-width` to the mocked `naturalWidth` after `load`; with no photo there is no `img` and no placeholder element; the summary cards sit in a two-column grid.
- [ ] **Step 3: Run them to verify they fail.** Run: `npx vitest run src/pages/RecipeDetailPage.test.tsx src/pages/RecipeNutrition.test.tsx src/pages/RecipeDetailStyles.test.tsx`. Expected: FAIL.
- [ ] **Step 4: Implement** the components above. Delete `.detail-hero`, `.recipe-description`, `.recipe-source`, `.recipe-cost`, `.recipe-nutrition` and the detail's `.page-actions` use from `styles.css` once nothing uses them (`grep -rn "<class>" src` before each; `.page-header` and `.page-actions` stay while other pages use them).
- [ ] **Step 5: Run the suite, lint and build.** Run: `npm test && npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 6: Commit** "Rebuild the recipe page's header, actions and summary cards to the board".

### Task 4: Ingredients, Steps, tags and the breakdown

**Files:**
- Create: `frontend/src/components/detail/IngredientsCard.tsx`, `frontend/src/components/detail/StepsCard.tsx`
- Modify: `frontend/src/pages/RecipeDetailPage.tsx`
- Modify: `frontend/src/components/Nutrition.tsx` (`NutritionBreakdown` on Tailwind and `@rudehn/ui`; `FoodPickerModal` and `FoodSearch` untouched)
- Modify: `frontend/src/styles.css` (delete `.detail-cols`, `.servings-stepper`, `.ingredient-list`, `.line-cost`, `.steps`, `.fold-section`, `.nutrition-section`, `.nutrition-lines` and the detail's `.highlighted` and `.empty-note` rules, each once grep finds no other user; `.issue-tag` and `.section-note` stay for Groceries)
- Test: `frontend/src/pages/RecipeDetailPage.test.tsx`, `RecipeNutrition.test.tsx`, `RecipeDetailStyles.test.tsx`

**Interfaces:**
- `IngredientsCard({ recipe, cost, shownServings, onServings, highlighted, firstHighlightedRef, onPrice, phone })` holds today's ingredient-row logic unchanged: the note mark, the issue tag, the out-of-stock tag, the line cost button with "whole" and "same package", the unpriced button, the grocery highlight with `aria-current`, `tabIndex={-1}` and the scroll.
- `StepsCard({ steps, tags, meals })`.

**Ingredients card:**
- A Card section with an h2 "Ingredients" and, when the recipe has servings, the design system's `Stepper`:
  - desktop: `label="Serves"` with `showLabel`;
  - phone: the label hidden and `suffix` " serving" or " servings" by the value;
  - both: `min={1}`, `decrementLabel="Fewer servings"`, `incrementLabel="More servings"`.
  The local `−`/`+` buttons go.
- Rows as a list whose items share one grid (`subgrid`), so every amount column is the widest amount's width and amounts never wrap (`whitespace-nowrap`). Rows are separated by a border.
- Columns on desktop: amount (semibold), the name verbatim (with the note mark and tags), the cost right-aligned and muted.
  - No amount reads as a muted "-" hidden from screen readers.
  - Unpriced lines keep today's three words, sentence-cased: "Not priced" (hand-picked none), "No price" (a product with no price), "No match" (no product). They are a link-styled button when a product can be chosen; a line with no amount or a line issue gets muted plain text "Not priced".
- Phone: the cost sits under the name, in the name's column, small and muted.
- The highlighted row has an accent-subtle background and `scroll-mt-*` clear of the sticky header (today's measurement, as a spacing token).
- The empty case reads "No ingredients listed."

**Steps card:**
- A Card section with an h2 "Steps" (it was "Instructions").
- An `ol` of the steps verbatim. Each step has its number in an accent-subtle circle (`aria-hidden`; the list's own numbering is what is read), with a border between steps. The empty case reads "No steps yet."
- At the foot:
  - the meals, as muted text "For dinner" or "For breakfast and lunch";
  - then each tag as an outline pill link, 44px high and rounded-full, to `/recipes?tag=<tag>`.

**Columns:** Ingredients and Steps side by side, equal widths, from the `lg` breakpoint; stacked below it. On a phone the cards lose their side borders and radius and run edge to edge, as the board draws.

**Breakdown:**
- `NutritionBreakdown` moves to Tailwind and keeps its `details`/`summary`, copy, buttons, highlight and links.
- It sits under the columns, full width, and still opens by itself when the figure is missing.

- [ ] **Step 1: Write the failing tests** by role and label:
  - the amounts read "2 lb", "½ cup", and "-" for salt, found within each `listitem` (replace `amountFor`'s `.qty` query with a `within(row)` text query);
  - "More servings" twice scales "2 lb" to "3 lb" and the line cost with it;
  - the stepper is absent with no servings;
  - the steps list is named "Steps" and numbers three items;
  - a tag link goes to `/recipes?tag=quick`;
  - "For dinner" shows for `meals: ["dinner"]`;
  - "Not priced" is a button for a pickable line and plain text for a line with no amount;
  - with `recipeCost` answering null, no row shows a cost, "Not priced", "No price" or "No match";
  - every existing highlight, scroll, note and pricing test still passes.
  - In `RecipeDetailStyles.test.tsx`: the amount cell is `whitespace-nowrap`, and the columns are `lg:grid-cols-2`.
- [ ] **Step 2: Run them to verify they fail.** Run: `npx vitest run src/pages/RecipeDetailPage.test.tsx src/pages/RecipeNutrition.test.tsx src/pages/RecipeDetailStyles.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement**, then delete the rules listed above.
- [ ] **Step 4: Run the suite, lint and build.** Run: `npm test && npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** "Rebuild the recipe page's ingredients, steps and nutrition breakdown to the board".

### Task 5: Add to plan

**Files:**
- Create: `frontend/src/components/detail/AddToPlan.tsx`
- Modify: `frontend/src/components/detail/RecipeActions.tsx`, `frontend/src/pages/RecipeDetailPage.tsx`
- Test: `frontend/src/pages/RecipeAddToPlan.test.tsx` (new)

**Interfaces:**
- Consumes: Task 2's `chooserWeeks`, `defaultMeal`, `planMark`; Task 3's `reloadPlan` and the `addToPlan` slot; `api.addMealPlanEntry`; `MEAL_LABELS` from `components/planner/plan`.
- `AddToPlan({ recipe, today, trigger, onAdded }: { recipe: Recipe; today: string; trigger: ReactElement; onAdded: (date: string, meal: Meal) => void })`.

**The chooser:**
- A `Popover` titled "Add to plan", opened by the Add to plan button.
- Two `ToggleGroup`s of days, labelled "This week" and "Next week", seven days each, Monday first.
  - Each day reads "Mon" over "14", with the accessible name "Monday, December 14".
  - Past days are disabled.
  - Today is chosen when the chooser opens.
- A `ToggleGroup` labelled "Meal": Breakfast, Lunch, Dinner, Snack, starting at `defaultMeal(recipe.meals)`.
- A primary button "Add to <Thu Dec 17>" that names the chosen day.
- On Add, it calls `addMealPlanEntry({ plan_date, meal, recipe_id, servings: null })`: a one-off meal at the recipe's own servings.
  - The button is disabled while the request is out, so a double tap makes one entry.
  - Success closes the popover, calls `onAdded`, and the page reloads the plan, so the mark updates. A polite status line under the actions reads "Added to Thu Dec 17, dinner."
  - Failure keeps the popover open with the choice intact and shows "Couldn't add it to the plan. Try again." inside it.
- At 390 the popover fits the screen width less the page padding, and the 14 day buttons stay 44px targets.

- [ ] **Step 1: Write the failing tests** in `RecipeAddToPlan.test.tsx`, with the clock fixed at Wed Dec 16 2026 (`vi.setSystemTime`):
  - opening shows both weeks, Mon and Tue disabled, Wednesday and Dinner chosen;
  - a breakfast-only recipe opens on Breakfast;
  - choosing Thursday and Lunch, then "Add to Thu Dec 17", posts `{ plan_date: "2026-12-17", meal: "lunch", recipe_id: 1, servings: null }`;
  - after success the popover is gone, the status reads "Added to Thu Dec 17, lunch.", `GET /api/meal-plan` is asked again, and the mark reads "On the plan · Thu Dec 17";
  - two fast clicks on Add make one POST;
  - a 500 keeps the popover open with Thursday still chosen and shows the failure line;
  - next week's Tuesday can be chosen and posts `2026-12-22`.
- [ ] **Step 2: Run them to verify they fail.** Run: `npx vitest run src/pages/RecipeAddToPlan.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the suite and lint.** Run: `npm test && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** "Add a recipe to a day of this week or next from its page".

### Task 6: Browser pass and gate

**Files:** any of the above, for fixes found here.

- [ ] **Step 1: Run the app against a scratch database with the fake Kroger.**
  - Follow the memory `e2e-with-fake-kroger` and the scripts PR 2 used.
  - Run the scratch backend on 127.0.0.1:8001 (a Docker dev backend holds :8000) and the fake Kroger on 8766 (something posts hook events to 8765).
  - Never use `backend/data/recipes.db` or the live server. Stop exactly the processes you start.
  - Seed:
    - the board's turkey bowls with its 8 lines, one unpriced and one with no amount;
    - a recipe with a 150-character title;
    - one with no photo;
    - one with a photo narrower than 320px;
    - one with no servings;
    - one with no times and no source;
    - one with a long description;
    - one planned tonight, one planned next week only, one on a repeat;
    - one never planned.
- [ ] **Step 2: Screenshot `/recipes/<id>`.**
  - Widths: 1280, 1000, 721, 719 and 390, in light and dark, with pricing on and off.
  - States: the More menu open, the Delete dialog, the Add to plan chooser (both weeks, a past day disabled), the breakdown open, a grocery-highlighted row (`?ing=`), and the stepper at 1 and at 12.
- [ ] **Step 3: Compare with `RecipeDetail.png` and `RecipeDetailPhone.png`, and fix what is off:**
  - alignment of the amount column, the cost column and the step numbers;
  - spacing between the hero, cards and columns;
  - wrapping of the meta line and the actions at 721 and 390;
  - the badge baseline;
  - the edge-to-edge photo and cards on a phone;
  - contrast of muted text, the accent circles and the badge in dark mode.
  The old app header stays until PR 8.
- [ ] **Step 4: Check the Recipes page** still opens a card into the page and the back link returns to the same search, and that Cook mode opens with the stepper's servings.
- [ ] **Step 5: Run the full gate.** Expected: everything passes.
- [ ] **Step 6: Commit the fixes**, one per finding. Do not push; the PR comes after the final whole-branch review.
