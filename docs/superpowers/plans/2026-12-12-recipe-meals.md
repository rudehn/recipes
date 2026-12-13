# A Recipe's Meals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each recipe carries a set of meals (breakfast, lunch, dinner, snack), set on the form, shown on the recipe page, filled from tags on migration and from the source's category on import.

**Architecture:** A `recipe_meals` table beside `recipe_tags`, exposed as `meals: list[Meal]` on the recipe read and write schemas and on the summary and draft.
The importer maps `recipeCategory` names to meals with one function; the migration maps existing tags with the same table of names.

**Tech Stack:** FastAPI, async SQLAlchemy, Alembic, React 18 + TypeScript, Vitest + Testing Library, pytest.

**Spec:** `docs/superpowers/specs/2026-12-12-dinner-suggestions-design.md`, section "A recipe's meals".

## Global Constraints

- Meals are exactly the Planner's four slots: `breakfast`, `lunch`, `dinner`, `snack` (`schemas.Meal`).
- Tags are left exactly as they are; meals are stored apart from them.
- Migration mapping from tags: `breakfast` → breakfast; `dinner`, `main course` → dinner; `lunch` → lunch; `snack` → snack.
- Import mapping from `recipeCategory`: dinner, main course, main dish, entree, entrée → dinner; breakfast, brunch → breakfast; lunch → lunch; snack, snacks, appetizer, appetizers → snack.
- Meals come back in slot order (breakfast, lunch, dinner, snack), without duplicates.
- No em dashes in copy or docs; one sentence per line in Markdown.

## Review Focus

1. A recipe saved without `meals` in the body (old clients, the find-recipes skill before this change) keeps none and does not error. Pinned in Task 1.
2. An edit that changes meals keeps the others without a unique-constraint collision (the `_sync_tags` trap). Pinned in Task 1.
3. A category in mixed case or with surrounding spaces ("Main Course ") still maps. Pinned in Task 2.
4. The migration on a recipe tagged both `dinner` and `main course` gives one dinner row. Pinned in Task 1.
5. The form posts meals the person unticked as absent, not as the draft's. Pinned in Task 3.

---

### Task 1: Store meals and carry them through the recipe API

**Files:**
- Modify: `backend/app/models.py` (new `RecipeMeal` after `RecipeTag`; `Recipe.meal_rows` relationship and `Recipe.meals` property)
- Create: `backend/alembic/versions/20261212_b4d6f8a0c2e3_recipes_have_meals.py` (revises `a8c3e5f7b9d1`)
- Modify: `backend/app/schemas.py` (`RecipeIn.meals`, `RecipeOut.meals`, `RecipeSummary.meals`, `RecipeDraft.meals`)
- Modify: `backend/app/routes/recipes.py` (create and update write meals)
- Test: `backend/tests/test_recipe_meals.py` (new), `backend/tests/test_migrations.py`

**Interfaces:**
- Produces: `RecipeMeal(recipe_id, meal)` table `recipe_meals`, unique on (recipe_id, meal), cascade on recipe delete.
  `Recipe.meals -> list[str]` in slot order.
  `RecipeIn.meals: list[Meal] = []` with `normalized_meals() -> list[Meal]` (deduped, slot order).
  `RecipeOut.meals: list[Meal]`, `RecipeSummary.meals: list[Meal] = []`, `RecipeDraft.meals: list[Meal] = []`.
  `MEAL_ORDER: tuple[Meal, ...] = ("breakfast", "lunch", "dinner", "snack")` in `schemas.py`.

- [ ] **Step 1: Write the failing API tests** in `test_recipe_meals.py`, using `make_recipe`-style posts to `/api/recipes`:
  - `test_a_recipe_keeps_the_meals_it_was_saved_with`: POST with `meals: ["dinner", "lunch", "dinner"]` → response and GET give `["lunch", "dinner"]`.
  - `test_a_recipe_saved_without_meals_has_none`: POST without the key → `meals == []`.
  - `test_an_edit_replaces_the_meals`: create with `["lunch", "dinner"]`, PUT with `["dinner", "snack"]` → `["dinner", "snack"]`; PUT again with the same body succeeds (no unique collision).
  - `test_the_recipe_list_carries_meals`: GET `/api/recipes` item has `meals`.
  - `test_an_unknown_meal_is_refused`: POST with `meals: ["brunch"]` → 422.
- [ ] **Step 2: Run** `cd backend && uv run pytest tests/test_recipe_meals.py -q`. Expected: FAIL (no `meals` key).
- [ ] **Step 3: Implement** the model, schemas, and route changes.
  Write meals with a `_sync_meals(recipe, wanted)` that touches only the difference, as `_sync_tags` does and for the same reason.
  `RecipeMeal` rows load with `lazy="selectin"` like tags.
- [ ] **Step 4: Write the migration** creating `recipe_meals` (id, recipe_id FK cascade + index, meal String(20), unique (recipe_id, meal)) and backfilling with one `INSERT ... SELECT DISTINCT` per meal from `recipe_tags` using the Global Constraints mapping; downgrade drops the table.
- [ ] **Step 5: Add migration test** `test_meals_are_read_from_tags` in `test_migrations.py`: upgrade to `a8c3e5f7b9d1`, seed recipe 1 tagged `dinner` and `main course`, recipe 2 tagged `breakfast`, recipe 3 tagged `thai`; upgrade to head; `recipe_meals` is `{(1, "dinner"), (2, "breakfast")}`.
- [ ] **Step 6: Run** `uv run pytest tests/test_recipe_meals.py tests/test_migrations.py tests/test_recipes.py -q` and `uv run alembic heads` (one head). Expected: PASS, one head `b4d6f8a0c2e3`.
- [ ] **Step 7: Commit** "Recipes carry their meals, filled from their tags".

### Task 2: The importer suggests meals from the source's category

**Files:**
- Modify: `backend/app/services/recipe_import.py` (new `meals_from_categories`, used where the draft is built from JSON-LD, and wherever a pasted "Category:" line becomes tags)
- Test: `backend/tests/test_import.py`

**Interfaces:**
- Produces: `meals_from_categories(names: list[str]) -> list[Meal]`, slot order, deduped; `names` are already `tag_names(...)` output.

- [ ] **Step 1: Write failing tests:**
  - `test_categories_map_to_meals`: `meals_from_categories(["main course", "dinner", "appetizers", "dessert"]) == ["dinner", "snack"]`.
  - `test_a_page_category_becomes_the_drafts_meals`: an imported JSON-LD page with `"recipeCategory": "Main Course "` gives `draft.meals == ["dinner"]` and keeps its tags as before.
  - `test_a_page_without_a_category_has_no_meals`: `draft.meals == []`.
- [ ] **Step 2: Run** `uv run pytest tests/test_import.py -q -k meal`. Expected: FAIL.
- [ ] **Step 3: Implement** with a module-level mapping dict; set `meals=meals_from_categories(tag_names(recipe.get("recipeCategory")))` on the draft (and the same for a pasted text's category if it has one).
- [ ] **Step 4: Run** `uv run pytest tests/test_import.py tests/test_recipe_text.py -q`. Expected: PASS.
- [ ] **Step 5: Commit** "An imported recipe suggests its meals from the page's category".

### Task 3: Meals on the form and the recipe page

**Files:**
- Modify: `frontend/src/api.ts` (`meals: Meal[]` on `Recipe`, `RecipeSummary` (optional), `RecipeDraft` (optional), the recipe write body)
- Modify: `frontend/src/pages/RecipeFormPage.tsx` (a "Meals" field of four checkboxes before Tags)
- Modify: `frontend/src/pages/RecipeDetailPage.tsx` (a chip per meal after "Serves N")
- Modify: `frontend/src/styles.css` (only if the checkbox row needs a rule; tokens only)
- Test: `frontend/src/pages/RecipeFormPage.test.tsx`, `frontend/src/pages/RecipeDetailPage.test.tsx`

**Interfaces:**
- Consumes: `meals` on recipe, summary and draft from Task 1 and 2.
- Produces: `MEAL_LABELS: Record<Meal, string>` = Breakfast, Lunch, Dinner, Snack (in `api.ts` beside `Meal` or in `components/planner/plan.ts` beside `MEALS`; reuse `MEALS` for order).

- [ ] **Step 1: Write failing tests:**
  - Form: editing a recipe with `meals: ["dinner"]` shows the Dinner checkbox checked and the others not; ticking Lunch and unticking Dinner then saving sends `meals: ["lunch"]`.
  - Form: a draft with `meals: ["breakfast"]` starts with Breakfast checked.
  - Detail: a recipe with `meals: ["lunch", "dinner"]` shows chips "Lunch" and "Dinner".
- [ ] **Step 2: Run** `cd frontend && npx vitest run src/pages/RecipeFormPage.test.tsx src/pages/RecipeDetailPage.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** The field is a `fieldset` with legend "Meals" and hint "Which meals this is for. Only dinners are suggested for the week."; checkboxes in slot order; state `meals: Meal[]` loaded from the recipe or draft, posted in slot order.
  Chips use the existing neutral `Chip` tone.
- [ ] **Step 4: Run** `npx vitest run && npm run lint && npx tsc -b`. Expected: all pass.
- [ ] **Step 5: E2E check** on a scratch DB (never `backend/data/recipes.db`): the form at 1280 and 390 px, light and dark; the recipe page chips. Fix anything that looks off.
- [ ] **Step 6: Commit** "Choose a recipe's meals on its form and see them on its page".

### Task 4: The skill and the glossary

**Files:**
- Modify: `.claude/skills/find-recipes/recipes.sh` (`show` prints a `Meals:` line; `save` keeps the draft's meals, already true since it only replaces `.tags`, and prints `meals` in its result)
- Modify: `.claude/skills/find-recipes/SKILL.md` (one line: meals come from the page and can be fixed on the recipe form)
- Modify: `CONTEXT.md` (**Meal (of a recipe)** under Planner)

- [ ] **Step 1:** Make the edits; run `bash -n .claude/skills/find-recipes/recipes.sh`. Expected: no output.
- [ ] **Step 2: Commit** "The find-recipes skill shows and keeps a draft's meals; name a recipe's meals".
