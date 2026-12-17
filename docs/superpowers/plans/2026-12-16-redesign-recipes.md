# Recipes list redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the board's Recipes screen ("Recipes: cards that help you choose" and "Add recipe menu open") into the app, with cost a serving, Meal and time filters from the backend, the search box rebuilt on the design system's Combobox, and recipe search ported like-for-like.

**Architecture:** The backend adds a serving cost with its coverage to each recipe summary, worked out in the same prompt price lookup as the sale percentages, and `meal` and `max_minutes` filters that run through `_restricted`, so the list, facets and suggestions agree.
The page joins this week's planned meals and picks on the client for the card badges, and adds a pick for "Add to this week".
Each component the page owns moves from `styles.css` to Tailwind classes built from tokens, and its rules leave the stylesheet.

**Tech Stack:** FastAPI, SQLAlchemy async, pytest; React 18.3, react-router 6, Tailwind v4, `@rudehn/ui` 0.6.0 (Combobox, Menu, Popover, Select, Badge, Button), lucide-react, Vitest and Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-15-redesign-design.md`, section "Recipes (PR 2)", read with its Goals, Anti-goals, Constraints and Verification.
The migration spec `docs/superpowers/specs/2026-12-13-design-system-migration-design.md` still binds (tokens only, `@rudehn/ui` over local copies, preflight off).
Board: https://claude.ai/artifact/QsUKv1h4iizCwfTsMDZBEL, frames "Recipes - cards that help you choose" and "Recipes - Add recipe menu open".
PNG copies: `/private/tmp/claude-503/s/244286462801/scratchpad/review/Recipes.png` and `AddRecipeMenu.png`.

**Branch:** `redesign-recipes` in worktree `/Users/nathanrude/Development/recipes-redesign-recipes`, cut from `redesign` (PR 1, #48, not yet merged).
The PR targets `main` once #48 is merged (rebase onto `main` first); until then it waits.

## Global Constraints

- Tokens only, no raw colour, no literal pixel or hex copied from the board; translate the board's values to tokens and Tailwind classes.
- `@rudehn/ui` components over local copies; never re-create a design-system component locally.
- Preflight is off: every `p`, `ul`, `h1`-`h3` sets its own margin (`m-0` or a spacing class).
- The `phone:` variant means below 720px (`src/layout.ts` PHONE); the breakpoints and their tests stay the source of truth.
- Touch control text at least 16px on coarse pointers; touch targets at least 44px.
- Domain words from `CONTEXT.md`: suggestion (not recommendation), staple, label; a pick is "a recipe chosen for a week".
- Tests query roles and labels, never class names; class checks live only in a `*Styles.test.tsx` file.
- A cost always carries its coverage when not fully priced (ADR 6): "$1.24 a serving, 7 of 8 priced"; fully priced reads "$3.92 a serving".
- Absent cost data says nothing, never "$0.00".
- No sale badge or ribbon on cards (spec non-goal); the On sale today filter and Biggest sale sort stay.
- Never the em dash in code, copy, comments or commits; use "-".
- Never run a formatter over files (the repo has no Prettier config; lines wrap at about 100).
- Backend changes are additive; the frontend and backend ship together.
- Gate: `cd frontend && npm test && npm run lint && npm run build`; `cd backend && uv run pytest -q && uv run ruff check .`.

## Review Focus

1. Pricing off, or no store chosen: no cost line on any card, no On sale today chip, no Biggest sale sort, and the cards keep their height and alignment (Task 1 and Task 5 tests).
2. A recipe with no servings, no time, or both: the time line drops the missing part ("serves 4", "20 min", or nothing), cost a serving is absent without servings, and "30 min or less" leaves out a recipe with no time (Task 2, Task 3, Task 5 tests).
3. A recipe planned twice this week, only earlier this week, or today: the badge names the next planned day from today ("On the plan · today", "On the plan · Thu"), else the last one before today (Task 3 test).
4. Add to this week tapped twice fast, or failing: one pick is made, the button shows the state the server answered, and a failure says so in the status line and leaves the button as it was (Task 6 tests).
5. A long title (clamped at three lines), a recipe with no photo, and a filter that leaves nothing: the card still lines up and No matches offers to drop the Meal and time filters as well as the tokens (Task 3 and Task 5 tests).

---

### Task 1: Cost a serving on each recipe summary

**Files:**
- Modify: `backend/app/services/kroger/costing.py` (`sale_percentages` and a new shared pass)
- Modify: `backend/app/schemas.py` (`RecipeSummary`, new `ServingCost`)
- Modify: `backend/app/routes/recipes.py` (`_restricted`, `list_recipes`)
- Test: `backend/tests/test_recipe_serving_cost.py` (new)

**Interfaces:**
- Produces: `ServingCost(BaseModel)` with `per_serving: float` (cents-rounded with `to_cents`), `priced: int`, `total_lines: int`; `RecipeSummary.serving_cost: ServingCost | None = None`, set on the recipe list only.
- Produces: `costing.box_prices(session) -> BoxPrices | None`, a frozen dataclass with `sales: dict[int, int]` (what `sale_percentages` returns today) and `serving_costs: dict[int, ServingCost]`. `None` keeps today's meaning: no price data.
- `sale_percentages` stays as a thin wrapper over `box_prices` (other callers keep working) or its callers move to `box_prices`; either way one request makes at most one `products.by_ids_promptly` call.

- [ ] **Step 1: Write the failing tests** in `backend/tests/test_recipe_serving_cost.py`, using the fake price setup the sale percentage tests use (find it with `grep -rn "sale_percent" backend/tests`):
  - `test_fully_priced_recipe_has_serving_cost`: a recipe of 4 servings with every line priced totalling $8.00 lists `serving_cost == {"per_serving": 2.0, "priced": N, "total_lines": N}`.
  - `test_partly_priced_recipe_carries_coverage`: 7 of 8 lines priced gives `priced == 7`, `total_lines == 8`, and `per_serving` is the priced lines' total over servings.
  - `test_no_servings_has_no_serving_cost`: `servings=None` lists `serving_cost is None`.
  - `test_nothing_priced_has_no_serving_cost`: no line priced lists `serving_cost is None`.
  - `test_pricing_off_has_no_serving_cost`: with pricing disabled or no store, every item has `serving_cost is None` and the list still loads.
  - `test_one_price_lookup_per_list`: patch `products.by_ids_promptly` with a counting wrapper; `GET /api/recipes?on_sale=true&sort=sale` calls it once.
- [ ] **Step 2: Run them to verify they fail.** Run: `cd backend && uv run pytest tests/test_recipe_serving_cost.py -q`. Expected: FAIL (no `serving_cost` key).
- [ ] **Step 3: Implement.** Cost each recipe once at today's prices over the stored picks (the `_cost_lines(..., lambda p: p.price, ...)` pass `sale_percentages` already runs), at factor 1.0. Serving cost is the priced lines' total over `recipe.servings`, and it is set only when servings is above 0 and at least one line is priced. `_restricted` returns `BoxPrices | None` in place of the sales mapping, and `list_recipes` sets `sale_percent` and `serving_cost` from it.
- [ ] **Step 4: Run the new tests and the existing recipe and sale tests.** Run: `uv run pytest tests/test_recipe_serving_cost.py tests -q -k "recipe or sale or facet or suggest"`. Expected: PASS.
- [ ] **Step 5: Commit** "Add cost a serving with its coverage to the recipe list".

### Task 2: Meal and time filters

**Files:**
- Modify: `backend/app/routes/recipes.py` (`_filtered_recipes`, `_restricted`, `list_recipes`, `facets`, `suggest`)
- Test: `backend/tests/test_recipe_filters.py` (new, or the existing list filter test file if there is one)

**Interfaces:**
- Produces: query params on `GET /api/recipes`, `/api/recipes/facets` and `/api/recipes/suggest`: `meal: Meal | None = None` (one of breakfast, lunch, dinner, snack) and `max_minutes: int | None = Query(default=None, ge=1, le=1440)`.
- Meal matches the recipe's `meals`, never its tags.
- Time is `coalesce(prep_minutes, 0) + coalesce(cook_minutes, 0)`; with `max_minutes` set a recipe matches when that total is above 0 and at most `max_minutes`. So a recipe with no time is left out.

- [ ] **Step 1: Write the failing tests:**
  - `test_meal_filter_uses_meals_not_tags`: recipe A has meals `["dinner"]`; recipe B is tagged "dinner" with meals `["lunch"]`. `?meal=dinner` lists A only, and its `total` is 1.
  - `test_max_minutes_counts_prep_and_cook`: prep 10 + cook 15 is listed for `max_minutes=30`; prep 20 + cook 15 is not; prep None + cook 25 is listed.
  - `test_max_minutes_leaves_out_recipes_with_no_time`: prep and cook both None is not listed for `max_minutes=30`, but is listed without it.
  - `test_filters_agree_across_list_and_facets`: with `meal=dinner&max_minutes=30`, a tag's facet count equals the list total with that tag added.
  - `test_meal_must_be_a_meal`: `?meal=brunch` is 422.
- [ ] **Step 2: Run them to verify they fail.** Run: `uv run pytest tests/test_recipe_filters.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement** as WHERE clauses in `_filtered_recipes`, passed through `_restricted`, so every endpoint that counts uses the same filter.
- [ ] **Step 4: Run the recipe tests.** Run: `uv run pytest tests -q -k "recipe or facet or suggest"`. Expected: PASS.
- [ ] **Step 5: Commit** "Filter the recipe list by meal and by time".

### Task 3: The client model: filters, card lines and week badges

**Files:**
- Modify: `frontend/src/api.ts` (`RecipeSummary.serving_cost`, `ServingCost`, `RecipeFilters.meal` and `maxMinutes`, `listRecipes`, `recipeFacets` and suggest query strings)
- Modify: `frontend/src/recipeSearch.ts` (`Search`, `EMPTY_SEARCH`, `searchFromParams`, `writeParams`, `toFilters`, `isEmpty`)
- Modify: `frontend/src/dates.ts` (move `thisWeek` from `IngredientsPage.tsx` here as `thisWeek(today?: Date): { start: string; end: string }`, Monday to Sunday; IngredientsPage imports it)
- Create: `frontend/src/recipeCards.ts`
- Test: `frontend/src/recipeCards.test.ts`, `frontend/src/recipeSearch.test.ts`, the api fixtures (`serving_cost: null` by default)

**Interfaces:**
- `Search` gains `meal: Meal | null` and `maxMinutes: number | null` (`EMPTY_SEARCH` has both null). They are filters, not tokens: `tokensOf` does not list them, and `toInput` (search history) leaves them out.
- URL: `meal=<meal>` and `time=<minutes>`; `writeParams` deletes and writes both; `searchFromParams` ignores a meal that is not one of the four and a time that is not a positive whole number.
- `QUICK_MINUTES = 30` is the time filter the chip sets.
- `timeLine(r: Pick<RecipeSummary, "prep_minutes" | "cook_minutes" | "servings">): string | null` gives "20 min · serves 6", "20 min", "serves 4" or null. Minutes are prep plus cook, the way `TimeChips` counts them.
- `costLine(c: ServingCost | null): string | null` gives "$1.24 a serving, 7 of 8 priced", "$3.92 a serving" when `priced === total_lines`, or null.
- `type WeekMark = { kind: "planned"; day: string } | { kind: "picked" } | { kind: "suggested" }`, where `day` is "today" or a short weekday ("Tue").
- `weekMarks(meals: PlannedMeal[], picks: PlanPick[], today: string): Map<number, WeekMark>`, keyed by recipe id.
  - Planned wins over a pick. The day is the earliest planned date on or after today, else the latest before today.
  - An owner pick (`suggested: false`) not on the plan is "picked"; a suggested pick not on the plan is "suggested".
- `resultCount(total: number, meal: Meal | null): string` gives "40 dinners", "1 dinner", "12 breakfasts", "3 lunches", "5 snacks" or, with no meal, "60 recipes".

- [ ] **Step 1: Write the failing tests.**
  - In `recipeCards.test.ts`: the `timeLine` and `costLine` strings above, including null servings, no time, both missing and a fully priced cost; `resultCount` for each meal and for one.
  - `weekMarks` cases:
    - planned Tue and Thu with today Wed gives Thu;
    - planned today gives "today";
    - planned only Mon with today Wed gives Mon;
    - a recipe both picked and planned gives planned;
    - a suggested pick gives "suggested";
    - an owner pick gives "picked".
  - In `recipeSearch.test.ts`: the `meal` and `time` round trip through the params; a bad `meal=brunch` or `time=abc` reads as null; `toFilters` passes `meal` and `maxMinutes`; `isEmpty` is false with only a meal set.
- [ ] **Step 2: Run them to verify they fail.** Run: `cd frontend && npx vitest run src/recipeCards.test.ts src/recipeSearch.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the functions and types above. Use the money formatter the cost pages use (`grep -rn "function money" src`) rather than a new one.
- [ ] **Step 4: Run them, then the whole frontend suite.** Run: `npx vitest run src/recipeCards.test.ts src/recipeSearch.test.ts && npm test`. Expected: PASS.
- [ ] **Step 5: Commit** "Add the Recipes card lines, week marks and the meal and time filters to the client".

### Task 4: The search box on Combobox

**Files:**
- Modify: `frontend/src/components/RecipeSearchBox.tsx` (rebuilt on `@rudehn/ui` `Combobox`, `multiple`)
- Modify: `frontend/src/styles.css` (delete the search box's rules)
- Test: the existing RecipeSearchBox behaviour tests (`grep -rln "RecipeSearchBox\|Search recipes" src --include=*.test.tsx`) keep passing unchanged except where they query classes or the old DOM; a `RecipeSearchBoxStyles.test.tsx` for any layout class pinned.

**Interfaces:**
- Props stay as they are (`search`, `onChange`, `draft`, `onDraft`, `onChooseRecipe`, and the ref handle), so `RecipesPage` and `PicksPanel` keep working.
- The tokens (tags, ingredients, on sale, text) are the Combobox's chips, each removable by its chip's button and by Backspace in an empty field.
- The list keeps today's groups, labels and order:
  - an empty field offers recent searches, each forgettable;
  - typing offers the grouped suggestions from `api.suggest` (`filter={null}`, since the server has filtered them);
  - choosing a recipe calls `onChooseRecipe`.
- Enter with nothing highlighted turns the typing into the text token (`onCreate`).
- The field's placeholder is "Search by name or ingredient" and its accessible name "Search recipes".

- [ ] **Step 1: List the current behaviour tests**, and add any of these that are missing, run against today's box so they pass first:
  - Enter makes a text token;
  - Backspace in an empty field removes the last token;
  - arrow keys move through the list and Enter takes the highlighted option;
  - an empty focus shows recent searches;
  - choosing a recipe navigates.
- [ ] **Step 2: Rebuild the box on Combobox** until those tests pass. Remove the local listbox, highlight and keyboard code that Combobox now owns.
- [ ] **Step 3: Delete the box's rules from `styles.css`.** Check that `PicksPanel`'s box still looks right (Task 8 screenshots).
- [ ] **Step 4: Run the suite and lint.** Run: `npm test && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** "Rebuild the recipe search box on the design system's Combobox".

### Task 5: The Recipes page layout

**Files:**
- Modify: `frontend/src/pages/RecipesPage.tsx`
- Create: `frontend/src/components/RecipeCard.tsx`, `frontend/src/components/RecipeFilters.tsx`, `frontend/src/components/AddRecipeMenu.tsx`
- Delete: `frontend/src/components/QuickRow.tsx` and its tests (its tags move into the Tags menu)
- Modify: `frontend/src/components/RecipeBits.tsx` (`RecipePhoto` on Tailwind; `RecipeDetailPage` still uses it and must look the same)
- Modify: `frontend/src/components/NoMatches.tsx` (Tailwind; it also offers to drop the meal and time filters)
- Modify: `frontend/src/pages/RecipeFormPage.tsx` (reads `?import=link|text` once on mount: that import mode is chosen and its field focused)
- Modify: `frontend/src/styles.css` (delete `.recipe-grid`, `.recipe-card`, `.recipes-*`, `.load-more*`, `.sale-ribbon`, `.quick-row*` and the photo rules once nothing uses them)
- Test: `frontend/src/pages/RecipesPage.test.tsx`, new `frontend/src/pages/RecipesStyles.test.tsx`, `RecipeFormPage.test.tsx`

**Interfaces:**
- Consumes: Task 3's `timeLine`, `costLine`, `resultCount`, `Search.meal` and `Search.maxMinutes`, `QUICK_MINUTES`; Task 4's box.
- `RecipeCard({ recipe, mark, onOpen, action }: { recipe: RecipeSummary; mark?: WeekMark; onOpen: () => void; action?: ReactNode })`. Task 6 passes the Add to this week button as `action`.

The layout follows the board frame.

**Header row:**
- An h1 "Recipes" with the box's count beside it in muted 14px: "60 recipes", from `useSavedCount`.
- Add recipe as the page's only primary button, at the end, with a chevron.
- It opens a `Menu` of four items, each a title with a muted one-line description:
  - "Paste a link" - "From any recipe site": goes to `/recipes/new?import=link`;
  - "Search the web" - "Compare a dozen versions": goes to `/recipes/search`;
  - "Paste text" - "From an email or a note": goes to `/recipes/new?import=text`;
  - "Start blank" - "Type it in yourself": goes to `/recipes/new`.
- Icons: Link, Globe, FileText, PenLine.
- "Find online" and "New recipe" leave the header.

**Search row:**
- The search box (flex 1), then "Sort" with a `Select`.
- The Select's options in this order: Recently added (`newest`), A to Z (`title`), Recently cooked (`cooked`), Biggest sale (`sale`, only while sales are known).
- The default sort stays A to Z.

**Filter row:**
- A `role="group"` named "Filters" holds pill buttons, each 44px high, rounded-full, outline, and accent while on (`aria-pressed`).
- "Meal" with a chevron is a Menu trigger. It reads the meal's name when one is chosen ("Dinner") and is pressed then. The menu items are Any meal, Breakfast, Lunch, Dinner, Snack.
- "30 min or less" sets `maxMinutes` to `QUICK_MINUTES`.
- "On sale today" toggles `search.onSale`, and shows only while `facets.on_sale !== null`.
- "Tags" with a chevron is a `Popover` titled "Tags".
  - It lists every tag, in the facets' order (most searched first), with its count.
  - Each tag is a checkbox that adds the tag to the search or removes it.
  - The trigger reads "Tags · 2" and is pressed while tags are chosen.
- At the end of the row is the `resultCount` of the results on screen, in muted 14px.

**Cards:**
- A grid of `repeat(auto-fill, minmax(--spacing(60), 1fr))` with a gap of 5, which gives 4 columns at 1280.
- Each card:
  - a photo 160px high, cropped (`RecipePhoto`, with its placeholder when there is no photo);
  - the title as the card's link, 16px semibold, clamped to 3 lines;
  - the `timeLine` and the `costLine`, muted 14px, each left out when null;
  - the mark badge: "On the plan · Tue" or "Picked for this week" (Badge info), or "Suggested" (Badge info).
- The card is not a link wrapper. The title link carries the click, and the whole card is a hover target through a stretched link, so the action button stays its own control.
- On a phone (below 720px) each card is a row: the photo is a 104px column beside the text and the action sits at the row's end, as today's phone list does.
- Results dim while the next search loads, as today.
- Load more and "Showing N of M" stay, ported to Tailwind.
- Loading, the empty box, the load failure and No matches stay.
  - The empty box's actions become the same four ways to add a recipe.
  - No matches also offers "Any meal" and "Any time" when those filters are on.

- [ ] **Step 1: Write the failing behaviour tests** in `RecipesPage.test.tsx`, by role and label:
  - the h1 and "60 recipes";
  - Add recipe opens a menu with the four items, and each goes where it should;
  - Meal: choosing Dinner sends `meal=dinner`, the trigger reads "Dinner", and the count reads "N dinners";
  - "30 min or less" sends `max_minutes=30`;
  - "On sale today" is absent when `on_sale` is null;
  - Tags: checking a tag adds it to the search, and the trigger reads "Tags · 1";
  - a card shows "20 min · serves 6" and "$1.24 a serving, 7 of 8 priced", and shows no cost with `serving_cost: null`;
  - no "% off" anywhere;
  - the URL carries `meal` and `time`, and a reload restores them;
  - No matches offers "Any meal".
- [ ] **Step 2: Write `RecipesStyles.test.tsx`** for the class-level checks: the title clamp, the grid template, and the 44px filter pills.
- [ ] **Step 3: Add a `RecipeFormPage` test:** `/recipes/new?import=text` opens with the text mode chosen and the text field focused.
- [ ] **Step 4: Run them to verify they fail.** Run: `npx vitest run src/pages/RecipesPage.test.tsx src/pages/RecipesStyles.test.tsx src/pages/RecipeFormPage.test.tsx`. Expected: FAIL.
- [ ] **Step 5: Implement** the components above, then delete `QuickRow` and the CSS rules nothing uses any more. Check with `grep -rn "<class>" src` before deleting each rule.
- [ ] **Step 6: Run the suite, lint and build.** Run: `npm test && npm run lint && npm run build`. Expected: PASS.
- [ ] **Step 7: Commit** in two parts: "Rebuild the Recipes page to the board" and "Open the recipe form on the import the Add recipe menu chose".

### Task 6: Add to this week and the week badges

**Files:**
- Modify: `frontend/src/pages/RecipesPage.tsx`
- Create: `frontend/src/components/AddToWeekButton.tsx`
- Test: `frontend/src/pages/RecipesPage.test.tsx`

**Interfaces:**
- Consumes: `api.listMealPlan(start, end)`, `api.listPicks(week)`, `api.addPick(week, recipeId)`, `api.removePick(id)`, `thisWeek()`, `toISODate`, and Task 3's `weekMarks`.
- The page loads this week's planned meals and picks once, beside the list. If they fail, the cards go without marks; the list never fails for them.
- `AddToWeekButton({ recipe, pick, onChange })`:
  - a 44px round outline button with the CalendarPlus icon (CalendarCheck while picked);
  - accessible name "Add <title> to this week" and `aria-pressed` set while the owner has picked it;
  - on the photo's bottom right edge on desktop, at the row's end on a phone.
- Pressing it while not picked calls `addPick`; that also takes over a suggested pick, which becomes the owner's. Pressing it while picked calls `removePick`.
- The button is disabled while its request is out, so a double tap makes one request.
- The answer updates the picks, and so the card's mark.
- One polite status line under the filter row says:
  - "Added <title> to this week." or "Took <title> off this week." on success;
  - "Couldn't change <title> this week. Try again." on failure, leaving the button as it was.

- [ ] **Step 1: Write the failing tests:**
  - the marks: a planned recipe shows "On the plan · Thu", a suggested pick shows "Suggested", an owner pick shows "Picked for this week";
  - pressing the button calls `addPick` with this week's Monday, then it is pressed and the card shows "Picked for this week";
  - pressing again calls `removePick`;
  - two fast clicks make one `addPick` call;
  - a failed `addPick` shows the failure line and leaves the button unpressed;
  - a failed `listPicks` still lists the recipes.
- [ ] **Step 2: Run them to verify they fail.** Run: `npx vitest run src/pages/RecipesPage.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the suite and lint.** Run: `npm test && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** "Add recipes to this week from their cards, and mark the ones already in it".

### Task 7: Recipe search ported like-for-like

**Files:**
- Modify: `frontend/src/pages/RecipeSearchPage.tsx` and any component only it uses
- Modify: `frontend/src/styles.css` (delete its rules)
- Test: its existing tests keep passing; add `RecipeSearchStyles.test.tsx` only for layout classes worth pinning

**Interfaces:** none new. The same behaviour, copy and layout, on tokens, Tailwind and `@rudehn/ui`. Its hand-built tablist becomes `Tabs`, as the migration spec says.

- [ ] **Step 1: Take before screenshots** of `/recipes/search` at 1280 and 390, in light and dark, with results, using the Task 8 setup.
- [ ] **Step 2: Port it.** Use Tabs for the tablist, and Button, Field, Input and Badge for the local controls.
- [ ] **Step 3: Delete its rules from `styles.css`.**
- [ ] **Step 4: Run its tests, the suite, lint and build.** Expected: PASS.
- [ ] **Step 5: Take after screenshots and compare them with the before set.** Any difference that is not the design system's look is a bug to fix.
- [ ] **Step 6: Commit** "Port recipe search to the design system".

### Task 8: Browser pass and gate

**Files:** any of the above, for fixes found here.

- [ ] **Step 1: Run the app against a scratch database with the fake Kroger.**
  - Follow the memory `e2e-with-fake-kroger` and PR 1's Task 8 scripts in `/private/tmp/claude-503/s/244286462801/scratchpad/task8/`.
  - Use a scratch backend on 127.0.0.1:8001, because a Docker dev backend holds :8000.
  - Never use `backend/data/recipes.db` or the live server.
  - Seed long titles, a recipe with no photo, one with no servings, one with no time, partly priced recipes, a planned recipe, a suggested pick and an owner pick.
- [ ] **Step 2: Screenshot `/recipes`.**
  - Widths: 1280, 1000, 721, 719 and 390, in light and dark, with pricing on and off.
  - States: the Add recipe menu open, the Meal menu open, the Tags popover open, No matches, and the empty box.
  - Also screenshot `/recipes/search`, the Plan page's picks panel (the rebuilt box), and the recipe detail page (`RecipePhoto`).
- [ ] **Step 3: Compare with `Recipes.png` and `AddRecipeMenu.png`, and fix what is off:**
  - alignment, spacing, wrapping and truncation;
  - the add button's overlap of the photo;
  - badge baselines;
  - contrast in dark mode.
  The old header stays until PR 8.
- [ ] **Step 4: Run the full gate.** Expected: everything passes.
- [ ] **Step 5: Commit the fixes**, one per finding. Do not push; the PR comes after the final whole-branch review.
