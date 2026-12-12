# Ingredient Notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One free-text note per ingredient, written on its page and marked with a yellow (!) on every recipe, cook, grocery and ingredients-list line that is that ingredient.

**Architecture:** A new `ingredient_notes` table keyed by the ingredient key after merges (the key products and grocery lines use).
A small service reads notes for a set of keys and writes one; every response that shows an ingredient line carries its `note`.
The frontend has one `NoteMark` component used everywhere a line is shown.

**Tech Stack:** FastAPI, SQLAlchemy async, Alembic, pytest; React + TypeScript, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-12-ingredient-notes-design.md`

## Global Constraints

- A note is keyed by `Identity.resolve(canonical_key(name))`, never by `canonical_key` alone (`tests/test_merged_names.py` enforces this).
- Empty or whitespace-only text deletes the note; stored text is stripped. Max length 2000.
- Plain text; line breaks are kept on display (`white-space: pre-line`), no Markdown.
- The mark is a yellow (!) in a circle: a warm amber token added to the palette, distinct from the rust `.issue-tag`, with contrast of at least 3:1 against the surface.
- User-facing copy never uses the em dash.

## Review Focus

- A recipe line merged into another ingredient shows the survivor's note: covered in Task 2 (`test_line_note_follows_merge`).
- Saving a note on a merged-away key (a page opened before the merge) stores it on the survivor: Task 1 (`test_note_on_merged_away_key_lands_on_target`).
- Merging when both ingredients have notes keeps both texts: Task 1 (`test_merge_appends_both_notes`).
- On the Cook page the mark sits inside a checklist row; tapping it must not tick the ingredient: Task 3 (`does not tick the ingredient when the note is opened`).
- A long note wraps inside the popover on a phone width and Escape or an outside click closes it: Task 3 (`closes on Escape`).

---

### Task 1: Notes are stored, written, and moved by merges

**Files:**
- Modify: `backend/app/models.py` (add `IngredientNote` after `IngredientFoodMatch`)
- Create: `backend/alembic/versions/20261212_a8c3e5f7b9d1_ingredients_can_have_notes.py` (revises the current head)
- Create: `backend/app/services/notes.py`
- Modify: `backend/app/services/merges.py` (`merge` calls `notes.move`)
- Modify: `backend/app/routes/ingredients.py` (PUT `/{key}/note`, declared before `GET /{key}`)
- Modify: `backend/app/schemas.py` (`NoteIn`; `IngredientSummary.note`)
- Modify: `backend/app/services/ingredients.py` (summaries carry the note)
- Test: `backend/tests/test_ingredient_notes.py`

**Interfaces:**
- Produces:
  - `IngredientNote(key: str PK String(300), text: Text, updated_at)`
  - `notes.notes_for(session, keys: Iterable[str]) -> dict[str, str]` (keys already resolved)
  - `notes.set_note(session, key: str, text: str) -> None` (resolves through `Identity`, strips, deletes when empty, commits)
  - `notes.move(session, from_key: str, to_key: str) -> None` (no commit; the merge commits)
  - `PUT /api/ingredients/{key}/note` body `{"text": str}` returns 204
  - `IngredientSummary.note: str | None = None` (so `IngredientDetail` has it too)

- [ ] **Step 1: Write the failing tests** in `test_ingredient_notes.py`:
  - `test_note_shows_on_the_ingredient`: create a recipe with "soba noodles"; PUT `/api/ingredients/soba-noodle/note` `{"text": "  Check the label  "}` is 204; GET `/api/ingredients/soba-noodle` has `note == "Check the label"`, and `/api/ingredients` lists it with the same note.
  - `test_empty_text_removes_the_note`: set, then PUT `{"text": "  "}`; `note is None` and no `IngredientNote` row remains.
  - `test_note_on_merged_away_key_lands_on_target`: merge `ground-cumin` into `cumin`, then PUT on `ground-cumin`; the row is under `cumin`.
  - `test_merge_moves_the_note`: note on `ground-cumin` only; merge into `cumin`; `cumin` has it, `ground-cumin` row gone.
  - `test_merge_appends_both_notes`: notes "A" on `ground-cumin` and "B" on `cumin`; after merge `cumin` note is `"B\n\nA"`.
  (Use the keys the app actually computes; confirm with `canonical_key` in the test rather than hard-coding when unsure.)
- [ ] **Step 2: Run** `cd backend && uv run pytest tests/test_ingredient_notes.py -q`; expect failures (404 / attribute errors).
- [ ] **Step 3: Implement** the model, migration (create table only; downgrade drops it), service, schema field, route and merge call. Summaries read notes once per list with `notes_for` over all keys.
- [ ] **Step 4: Run** the new tests plus `tests/test_migrations.py tests/test_merges.py tests/test_ingredients_api.py tests/test_merged_names.py`; all pass.
- [ ] **Step 5: Commit** "Keep a note on an ingredient, and carry it through a merge".

### Task 2: Recipe and grocery lines carry their ingredient's note

**Files:**
- Modify: `backend/app/schemas.py` (`IngredientOut.note: str | None = None`; `GroceryItem.note: str | None = None`)
- Modify: `backend/app/routes/recipes.py` (every `RecipeOut` response goes through one helper)
- Modify: `backend/app/services/grocery.py` (items get notes by key)
- Test: `backend/tests/test_ingredient_notes.py`

**Interfaces:**
- Consumes: `notes.notes_for`, `notes.set_note`.
- Produces: `async def recipe_out(session, recipe: Recipe) -> RecipeOut` in `routes/recipes.py`, used by create, get, update and the three image routes; `IngredientOut.note`, `GroceryItem.note`.

- [ ] **Step 1: Write the failing tests:**
  - `test_recipe_lines_carry_the_note`: recipe with "6 oz soba noodles" and "1 tsp salt"; note on soba; GET recipe: soba line `note` set, salt line `note is None`. POST and PUT responses carry it too.
  - `test_line_note_follows_merge`: recipe line "ground cumin", note on `cumin`, merge `ground-cumin` into `cumin`; the line's `note` is the cumin note.
  - `test_grocery_line_carries_the_note`: plan the recipe for a day; the grocery list item for soba has the note.
- [ ] **Step 2: Run** them; expect failures.
- [ ] **Step 3: Implement** `recipe_out` (validate with `RecipeOut.model_validate`, then set each line's note from `notes_for` keyed by `identity.key(line.name)`), switch the routes to it, and fill `GroceryItem.note` from one `notes_for` call over the list's keys.
- [ ] **Step 4: Run** the whole backend suite `uv run pytest -q`; all pass. Run `uv run ruff check . && uv run ruff format --check .` if the project uses ruff.
- [ ] **Step 5: Commit** "Show an ingredient's note on every line that is that ingredient".

### Task 3: The (!) mark and its popover

**Files:**
- Create: `frontend/src/components/NoteMark.tsx`, `frontend/src/components/NoteMark.test.tsx`
- Modify: `frontend/src/api.ts` (`Ingredient.note?`, `IngredientSummary.note?`, `GroceryItem.note?`, `api.setIngredientNote`)
- Modify: `frontend/src/styles.css` (amber token in light and dark themes; `.note-mark`, `.note-popover`)
- Modify: `frontend/src/pages/RecipeDetailPage.tsx`, `CookPage.tsx`, `GroceryPage.tsx` (`ItemName`), `IngredientsPage.tsx` (row)
- Test: the touched pages' existing test files get one case each

**Interfaces:**
- Produces: `NoteMark({ note, ingredientKey?, name }: { note: string; ingredientKey?: string; name: string })`; `api.setIngredientNote(key: string, text: string): Promise<void>` (PUT, body `{text}`).
- Recipe lines don't carry their key; the popover's "Edit note" link uses `ingredientKey` when given, and on recipe and cook pages links to the ingredient page via the existing `recipeIngredientPath`-style helper only if the key is available. Backend adds `IngredientOut.key: str | None` if needed for the link; decide in implementation and keep it one field.

- [ ] **Step 1: Write the failing tests** in `NoteMark.test.tsx`:
  - renders a button named `Note about {name}` with `aria-expanded="false"`;
  - clicking shows the note text (line breaks kept) and an "Edit note" link to `/ingredients/{key}`;
  - `closes on Escape` and on an outside click, returning focus to the button;
  - in `CookPage` test: `does not tick the ingredient when the note is opened`.
- [ ] **Step 2: Run** `cd frontend && npx vitest run src/components/NoteMark.test.tsx`; expect failure.
- [ ] **Step 3: Implement** `NoteMark` (button + absolutely positioned bubble in a `position: relative` wrapper, flipping to stay inside the viewport is not needed; max-width `min(20rem, 80vw)`), then place it after the name on each page. On the Cook page it sits outside the `<label>`.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit && npm run lint` (whichever scripts exist); all pass.
- [ ] **Step 5: Commit** "Mark a line whose ingredient has a note, and show it on a tap".

### Task 4: Write the note on the ingredient's page

**Files:**
- Modify: `frontend/src/pages/IngredientPage.tsx` (a "Note" panel first, above Pantry)
- Test: `frontend/src/pages/IngredientPage.test.tsx`

**Interfaces:**
- Consumes: `api.setIngredientNote`, `IngredientDetail.note`.

- [ ] **Step 1: Write the failing test:** the page shows the note in an auto-growing textarea labelled "Note"; editing and pressing Save calls `api.setIngredientNote(key, text)` and reloads; Save is disabled while the text is unchanged.
- [ ] **Step 2: Run** it; expect failure.
- [ ] **Step 3: Implement** with the page's existing `change(...)` action helper and `useAutoGrow`. Placeholder: "Advice for every recipe that uses this, like what to look for on the label."
- [ ] **Step 4: Run** the frontend suite; all pass.
- [ ] **Step 5: Commit** "Write an ingredient's note on its page".

### Task 5: End-to-end check and data

- [ ] Run the app locally against a scratch database (see the project's run instructions), add a note to soba on its page, and confirm the (!) on the Recipe, Cook, Grocery and Ingredients pages at desktop and phone widths, light and dark. Fix anything that looks off.
- [ ] After deploy, move the general tips out of the ramen lines (recipes 60 and 61) into notes on their ingredients via the API.
