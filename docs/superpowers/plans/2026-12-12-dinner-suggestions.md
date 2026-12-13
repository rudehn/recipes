# Dinner Suggestions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Suggest dinners" button in the Picks panel fills the week's open nights with dinners chosen together, around what is already planned, with short reasons and a cost on each.

**Architecture:** A pure scoring and search core (`services/suggestions/week.py`, `search.py`) over plain dataclasses, fed by one async gatherer that reads the box, the week, staples, recency and prices from stored product picks.
Suggestions are `PlanPick` rows flagged `suggested`; a `suggestions_shown` table remembers what each week has shown and turned down.
Reasons and costs are computed on read against the week as it stands.

**Tech Stack:** FastAPI, async SQLAlchemy, Alembic, React 18 + TypeScript, Vitest + Testing Library, pytest.

**Spec:** `docs/superpowers/specs/2026-12-12-dinner-suggestions-design.md`.
Depends on `docs/superpowers/plans/2026-12-12-recipe-meals.md` (a recipe's `meals`).

## Global Constraints

- Candidates: recipes whose meals include `dinner`, not fixed in the week.
- Fixed: every dinner-slot meal on the plan that week (one-offs and repeats, at planned servings, whatever recipe); every hand pick not on the plan anywhere that week whose recipe is marked dinner (own servings).
- Open suggestion: a suggested pick not on the plan anywhere that week.
- Open nights: days of the week (from the owner's today on, for the current week) with no dinner on the plan, minus the unplaced fixed hand picks; never below zero. A week ending before today offers nothing.
- Score terms in dollars: cost of what is cooked (share × today's price); thrown-out perishables × 1.5; freshness bonus up to $4 per candidate, full at 8 weeks or never planned, linear in days below that; a candidate planned within 14 days either side of the week (outside it) is +$8 instead; variety $6 per dinner past the second with one protein and $4 per dinner past the second of one cuisine.
- Staples in stock cost nothing and do not share. Loose (sold by weight) products leave no leftover. Whole-package lines count as a share of one; lines `in_package_of` another count zero.
- A recipe under 80% priced (`PRICED_COVERAGE`) is charged the median cost of the priced candidates; with no prices at all, cost and waste are zero for everyone.
- Prices only from stored product picks, fetched with `products.by_ids_promptly(..., SALE_LOOKUP_SECONDS)`; nothing searches Kroger.
- Reasons, at most three, in order: sharing ("green onion, also in Beef Ramen"), sale ("ground beef 15% off", at least 8%), freshness ("last had 8 weeks ago" / "not planned before").
- Cost shown only for a recipe at least 80% priced.
- The waste figure is never shown.
- Response target under one second for 200 recipes.
- Copy: "Suggest dinners", "Suggest a different week", "Every night has a dinner". No em dashes; one sentence per line in Markdown.

## Review Focus

1. A week whose open nights outnumber the candidates suggests what there is and does not loop or error. Pinned in Task 2.
2. Kroger slow or pricing off: suggesting still works on freshness and variety, quickly. Pinned in Task 4.
3. A recipe both hand-picked and suggested: adding it by hand turns the suggestion into a hand pick, and a later "different week" keeps it. Pinned in Task 4.
4. The current week on a Wednesday counts only Wednesday to Sunday; the owner's today, not the server's. Pinned in Task 4.
5. ✕ on the last open suggestion when no nights remain removes it without a replacement. Pinned in Task 4.

---

### Task 1: The week's score and reasons (pure)

**Files:**
- Create: `backend/app/services/suggestions/__init__.py` (empty for now), `backend/app/services/suggestions/week.py`
- Test: `backend/tests/test_suggestion_week.py`

**Interfaces:**
- Produces, in `week.py`:
  - `@dataclass(frozen=True) class Use: key: str; share: float; price: float; regular: float | None; loose: bool`
  - `@dataclass(frozen=True) class Dish: recipe_id: int; title: str; uses: tuple[Use, ...]; protein: str; cuisine: str | None; last: date | None; near: bool; priced: bool; fixed: bool`
    (`near`: planned within 14 days either side of the week, outside it.)
  - `perishable(key: str) -> bool`, `protein_of(title: str, keys: Iterable[str]) -> str`, `cuisine_of(tags: Iterable[str]) -> str | None`, `short_title(title: str) -> str`
  - `freshness(dish: Dish, week_start: date) -> float` (dollars; fixed dishes 0)
  - `score(dishes: Sequence[Dish], week_start: date, fill_cost: float) -> float` (`fill_cost` is charged for each unpriced dish)
  - `@dataclass(frozen=True) class Reason: kind: Literal["share", "sale", "fresh"]; text: str`
  - `reasons(dish: Dish, week: Sequence[Dish], week_start: date) -> list[Reason]`
  - `cost(dish: Dish) -> float` (sum of share × price)

- [ ] **Step 1: Write failing tests** (dates against `week_start = date(2026, 12, 14)`):
  - `test_shared_perishables_score_better_than_two_half_bags`: two dishes each using 0.5 of a $3 cilantro bunch score lower than one using 0.5 cilantro and one using 0.5 of a $3 parsley bunch (others equal).
  - `test_leftover_rice_is_not_waste`: a dish using 0.5 of a $5 bag of `rice` scores exactly its use cost (2.50) with no freshness (fixed).
  - `test_loose_produce_leaves_nothing_over`.
  - `test_a_third_chicken_dinner_costs_six`: three chicken dishes score 6.0 more than two chicken plus one beef (same costs).
  - `test_freshness_is_full_at_eight_weeks_and_for_never` and `test_a_recipe_planned_near_the_week_is_penalised` (+8).
  - `test_unpriced_dishes_pay_the_fill_cost`.
  - `test_perishable_reads_keys`: true for `lime`, `green-onion`, `chicken-breast`, `cherry-tomato`; false for `lemon-juice`, `chicken-broth`, `garlic-powder`, `soy-sauce`, `rice`.
  - `test_protein_prefers_the_title`: `protein_of("Rainbow Vegetarian Pad Thai", ["chicken-broth", "egg"]) == "vegetarian"`; `protein_of("Greek Chicken", []) == "chicken"`; `protein_of("Bowls", ["ground-beef"]) == "beef"`.
  - `test_cuisine_prefers_specific_tags`: `cuisine_of(["asian", "japanese"]) == "japanese"`; `cuisine_of(["dinner"]) is None`.
  - `test_reasons_name_the_dinner_that_shares`: two dishes sharing 0.5 + 0.4 green onion → first reason of each is `share` with text `"green onion, also in <short title>"`; `short_title("Slow Cooker Beef Ramen Noodles (Easy)") == "Beef Ramen Noodles"`.
  - `test_a_sale_reason_needs_eight_percent` and `test_at_most_three_reasons`.
- [ ] **Step 2: Run** `cd backend && uv run pytest tests/test_suggestion_week.py -q`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `week.py`.
  Waste per key: add shares over all dishes; for non-loose perishable keys, `(ceil(total - 1e-6) - total) * price`.
  Sharing reason: a perishable non-loose key the dish uses that another dish in the week also uses, where the week's leftover of it is under 0.5 of a package.
  Protein keyword order: salmon, shrimp, fish, turkey, beef, pork, chicken, tofu, lentil; "vegetarian" or "veggie" in the title wins; keys matching broth/stock are ignored; else "vegetarian".
  Cuisine order: thai, greek, japanese, korean, chinese, mexican, indian, american, then asian.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** "Score a week of dinners and say why each is in it".

### Task 2: Searching for the best fill (pure)

**Files:**
- Create: `backend/app/services/suggestions/search.py`
- Test: `backend/tests/test_suggestion_search.py`

**Interfaces:**
- Consumes: `Dish`, `score` from Task 1.
- Produces:
  - `fill(fixed: Sequence[Dish], candidates: Sequence[Dish], nights: int, week_start: date, fill_cost: float, rng: random.Random, avoid: frozenset[int] = frozenset(), starts: int = STARTS) -> list[Dish]`
    Picks `min(nights, len(candidates))` distinct candidates minimising `score(fixed + chosen)`; recipes in `avoid` are used only when the others run out.
  - `STARTS = 24` (tune within the time target).

- [ ] **Step 1: Write failing tests:**
  - `test_it_fills_the_nights_asked_for` (3 nights, 10 candidates → 3 distinct).
  - `test_it_shares_with_what_is_fixed`: fixed dish uses 0.5 cilantro; among otherwise equal candidates the one using 0.5 cilantro is chosen for 1 night.
  - `test_the_same_seed_gives_the_same_week`.
  - `test_avoided_recipes_come_last` (avoid one of 3 candidates, 2 nights → the other two; 3 nights → all three).
  - `test_more_nights_than_candidates_suggests_what_there_is` (5 nights, 2 candidates → 2).
  - `test_zero_nights_suggests_nothing`.
  - `test_two_hundred_recipes_take_under_a_second` (random dishes with 8 uses each over 150 keys, 7 nights; `time.perf_counter`).
- [ ] **Step 2: Run** `uv run pytest tests/test_suggestion_search.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement**: random starts, then repeated single-slot swaps from the candidate pool while any lowers the score; keep the best start.
  Avoided recipes enter the pool only when the rest cannot fill the nights.
  Precompute per-dish data so one swap's score is cheap (the 200-recipe test is the gate).
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** "Find a good week by swapping one night at a time".

### Task 3: What each recipe uses, from stored prices

**Files:**
- Modify: `backend/app/services/kroger/costing.py` (new public function)
- Test: `backend/tests/test_grocery_pricing.py` (new section, reusing `catalog`, `seed`, `make_recipe`)

**Interfaces:**
- Produces: `async def recipe_uses(session: AsyncSession, recipes: list[Recipe], factors: dict[int, float] | None = None) -> dict[int, RecipeUses] | None`
  with `@dataclass(frozen=True) class RecipeUses: uses: tuple[Use, ...]; priced: int; total_lines: int`.
  `None` when pricing is off, there is no store, or Kroger did not answer within `SALE_LOOKUP_SECONDS`.
  Each priced line gives one `Use(key, share, price=product.price, regular=product.regular, loose=product.sold_by == "WEIGHT")`, where share is `cost / price` for a sized line, 1.0 for a whole-package line, and the line is dropped when `in_package_of` is set.
  `factors` scales a recipe's amounts (planned servings / recipe servings), default 1.0.
  Staples are not filtered here.

- [ ] **Step 1: Write failing tests:**
  - `test_recipe_uses_are_shares_of_stored_products`: after `fetch(client)` remembers picks, a recipe of 2 cups flour gives one `Use` with key `flour`, share ≈ 0.11, price 2.59, `loose` False; `priced == total_lines == 1`.
  - `test_recipe_uses_search_for_nothing`: a recipe with an unseen ingredient (`jalapeno` never fetched) makes no search (`catalog.searches` has no `filter.term`) and counts it unpriced.
  - `test_recipe_uses_scale_with_the_factor`.
  - `test_recipe_uses_are_none_when_kroger_is_down` (`catalog.error = True`).
- [ ] **Step 2: Run** `uv run pytest tests/test_grocery_pricing.py -q -k recipe_uses`. Expected: FAIL.
- [ ] **Step 3: Implement** with `_picks_for(..., resolve=False)`, `products.by_ids_promptly`, `_picks_of`, `_cost_lines` at `lambda p: p.price`.
- [ ] **Step 4: Run** `uv run pytest tests/test_grocery_pricing.py -q`. Expected: PASS.
- [ ] **Step 5: Commit** "Say what each recipe uses of its packages, from stored prices only".

### Task 4: Suggestions stored, served and turned down

**Files:**
- Modify: `backend/app/models.py` (`PlanPick.suggested: bool = False`; new `SuggestionShown(week_start, recipe_id, turned_down)` table `suggestions_shown`, PK (week_start, recipe_id), recipe FK cascade)
- Create: `backend/alembic/versions/20261212_c5e7a9b1d3f4_weeks_have_suggestions.py` (revises `b4d6f8a0c2e3`)
- Modify: `backend/app/services/suggestions/__init__.py` (the async service)
- Modify: `backend/app/schemas.py` (`PickOut.suggested`, `SuggestIn`, `SuggestionNote`, `SuggestionsOut`)
- Modify: `backend/app/routes/meal_plan.py` (three endpoints; `add_pick` turns a suggestion into a hand pick)
- Modify: `backend/app/routes/recipes.py` delete cascade if needed for SQLite (as it does for picks)
- Create: `docs/adr/0013-dinners-are-suggested-as-a-week.md`; Modify: `CONTEXT.md` (**Suggestion**)
- Test: `backend/tests/test_suggestions.py`

**Interfaces:**
- Consumes: Tasks 1-3; `plan.planned_meals`, `plan.last_planned`; `Recipe.meals` (recipe-meals plan); pantry in-stock staples resolved through `Identity`.
- Produces (HTTP):
  - `POST /api/meal-plan/suggestions` body `SuggestIn {week_start: date, today: date}` → `list[PickOut]` (the week's picks after). Deletes the week's open suggestions (recording them as shown), then suggests for the open nights avoiding the just-replaced and never using turned-down recipes; records new ones as shown.
  - `POST /api/meal-plan/picks/{pick_id}/turn-down` body `{today: date}` → `list[PickOut]`. Open suggestion: delete, mark turned down, add the next best only while open nights exceed the open suggestions left. Placed suggestion or hand pick: delete only (no turned-down mark).
  - `GET /api/meal-plan/suggestions?week=&today=` → `SuggestionsOut {open_nights: int, offered: bool, notes: dict[int, SuggestionNote]}` where `SuggestionNote {cost: float | None, reasons: list[{kind, text}]}` keyed by pick id, for suggested picks only. `offered` is false for a week that ended before today.
  - `PickOut.suggested: bool`.
- Produces (Python, `services/suggestions/__init__.py`): `async def suggest(session, week_start: date, today: date, rng: random.Random | None = None) -> None`, `async def turn_down(session, pick: PlanPick, today: date) -> None`, `async def notes(session, week_start: date, today: date) -> SuggestionsOut`.
  One internal `async def _gather(session, week_start, today) -> _Week` builds fixed dishes, candidates, open nights, `fill_cost`, staples, with one `recipe_uses` call for all recipes involved.

- [ ] **Step 1: Write failing tests** in `test_suggestions.py` (recipes via the API with `meals`, plan entries via the API; pricing off unless the `catalog` fixture is used; seeded `rng` through a module-level hook or by passing `rng` in service tests):
  - `test_suggesting_fills_each_open_night`: 2 of 7 nights planned, 10 dinner recipes → 5 suggested picks, none already planned, all `suggested: true`.
  - `test_only_dinners_are_suggested`: a breakfast-only and an unmarked recipe never appear.
  - `test_hand_picks_hold_a_night_and_are_kept`: one hand-picked dinner unplaced → 4 suggestions for 5 open nights; "different week" keeps the hand pick.
  - `test_a_hand_picked_side_holds_no_night`.
  - `test_a_different_week_keeps_placed_suggestions_and_replaces_the_rest`: place one suggestion on Tuesday dinner, suggest again → it stays; the others are replaced by recipes not in the previous set (box of 15).
  - `test_turning_down_brings_the_next_best_and_it_never_returns`.
  - `test_turning_down_with_no_night_left_brings_nothing`.
  - `test_turning_down_a_placed_suggestion_only_removes_the_pick` (plan entry still there).
  - `test_picking_a_suggestion_by_hand_makes_it_yours`.
  - `test_the_current_week_counts_from_today`: today Wednesday 2026-12-16, nothing planned → 5 open nights; a past week → `offered: false` and POST suggests nothing.
  - `test_suggestions_work_without_prices` and `test_suggestions_work_when_kroger_is_down` (with `catalog.error = True`, answered, notes have `cost: None`).
  - `test_notes_explain_each_suggestion` (with `catalog`): a suggestion's note has a cost and a `fresh` reason "not planned before"; a hand pick has no note.
  - `test_a_recent_dinner_is_suggested_last`: a recipe planned 5 days before the week is not suggested while 7 others are available.
- [ ] **Step 2: Run** `uv run pytest tests/test_suggestions.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement** the migration (add column with server default false; create table), models, schemas, service, routes.
  The week's days for "on the plan" come from `planned_meals(session, week_start, week_start + 6 days)`.
  `near` uses planned dates in the 14 days before the week and after it.
  Recency uses `last_planned(session, today)`.
  `fill_cost` is the median of `cost(dish)` over priced candidates (0 with none).
- [ ] **Step 4: Write ADR 0013 and the CONTEXT.md entry** from the spec (score-and-swap chosen; waste internal; prices from stored picks only).
- [ ] **Step 5: Run** `uv run pytest -q` (whole suite) and `uv run alembic heads`. Expected: all pass, one head.
- [ ] **Step 6: Commit** "Suggest a week of dinners into the Picks tray".

### Task 5: The Picks panel suggests

**Files:**
- Modify: `frontend/src/api.ts` (`PlanPick.suggested`; `api.suggestDinners(week, today)`, `api.turnDownPick(id, today)`, `api.suggestionNotes(week, today)`; types `SuggestionNote`, `SuggestionNotes`)
- Modify: `frontend/src/components/planner/PicksPanel.tsx`
- Modify: `frontend/src/styles.css` (reason lines under a pick; tokens only)
- Test: `frontend/src/components/planner/PicksPanel.test.tsx`

**Interfaces:**
- Consumes: Task 4's endpoints; `toISODate(new Date())` from `dates.ts` for today.

- [ ] **Step 1: Write failing tests:**
  - The button reads "Suggest dinners" with no suggestions, "Suggest a different week" with one, and is disabled with "Every night has a dinner" when `open_nights` is 0; absent when `offered` is false.
  - Pressing it calls `suggestDinners(week, today)` and shows the returned picks.
  - A suggested pick shows its cost ("est. $8.94") and reasons; a hand pick shows neither.
  - ✕ on a suggested pick calls `turnDownPick`; on a hand pick still calls `removePick`.
  - Notes reload when the week's meals change (placing a suggestion).
- [ ] **Step 2: Run** `cd frontend && npx vitest run src/components/planner/PicksPanel.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Notes load with `useLoad` keyed on week, picks and meals; a failed notes load hides reasons rather than erroring the panel.
- [ ] **Step 4: Run** `npx vitest run && npm run lint && npx tsc -b`. Expected: all pass.
- [ ] **Step 5: E2E** on a scratch DB with the fake Kroger (memory: e2e-with-fake-kroger) or pricing off: Planner at 1280 and 390 px (the phone picks sheet), light and dark; suggest, place by drag and by press, ✕, different week. Fix anything off.
- [ ] **Step 6: Commit** "Suggest dinners from the Picks panel".
