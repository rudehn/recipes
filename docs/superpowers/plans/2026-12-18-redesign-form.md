# Recipe form port Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the recipe form (new, edit, import, and a draft picked from search) onto `@rudehn/ui` and Tailwind like-for-like, with the local tag field rebuilt on the design system's Combobox and every rule the form owns gone from `styles.css`.

**Architecture:** Frontend only; no endpoint changes.
`TagInput` keeps its props and becomes a thin wrapper over `Combobox multiple`, holding only the tag rules.
`RecipeFormPage.tsx` keeps the state and the save, and its three large parts (import box, photo, ingredient rows) move to `components/form/`.

**Tech Stack:** React 18.3, react-router 6, Tailwind v4, `@rudehn/ui` 0.9.0 (Combobox, Checkbox, Textarea, Input, Field, Fieldset, Button, ToggleGroup, Alert), lucide-react, Vitest and Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-15-redesign-design.md`, "Recipe form (PR 4)": "Not on the board; ported like-for-like with TagInput replaced by Combobox, as the migration spec says."
The migration spec `docs/superpowers/specs/2026-12-13-design-system-migration-design.md` still binds.

**Branch:** `redesign-form` in worktree `/Users/nathanrude/Development/recipes-redesign-form`, cut from `origin/main` after #50.
Never touch `/Users/nathanrude/Development/recipes`.

## Global Constraints

- Like-for-like: the same fields, order, copy, defaults and save payload. The only intended differences are the ones under "What changes for the cook".
- Tokens only, no raw colour. `@rudehn/ui` components over local copies. If the design system lacks something, stop and report it; never publish or commit a local path.
- Preflight is off: every `p`, `ul`, `ol`, heading sets its own margin and padding.
- `phone:` means 720px and below (`src/layout.ts` PHONE). Text that differs by width uses `useMediaQuery`, never two copies hidden by CSS.
- Touch control text at least 16px on coarse pointers; touch targets at least 44px.
- Tests query roles and labels; class checks live only in `*Styles.test.tsx`.
- Never the em dash in code, copy, comments or commits; use "-". Never run a formatter; lines wrap at about 100 columns.
- Commit subjects are plain sentences, no prefix, no Co-Authored-By line.
- Delete a rule from `styles.css` only once `grep -rn` finds no other user. `.visually-hidden` and `.page-header` stay (other pages use them).
- Gate: `cd frontend && npm test && npm run lint && npm run build`. The backend is untouched, so its suite is not part of this gate.

## What changes for the cook

- The tag suggestions open in the design system's list, which places itself above the field when there is no room below. The page no longer scrolls to make room.
- Resting the mouse on a suggestion highlights it, so Enter then takes it. Today only the arrow keys highlight. This is how the app's search box already behaves.
- "Add another..." no longer shows once there is a tag; the Combobox hides its placeholder then.
- A tag's x gets the full 44px touch target (32px today), so tag rows sit further apart on a phone.
- If the recipe being edited fails to load, the form is not shown; the page offers Try again. Today it shows an empty form, and saving that would overwrite the recipe.

## Review Focus

1. Typing a tag and pressing Save without Enter: the tag is saved (Task 1 and Task 3 tests).
2. Enter in an empty tag field: the form is not submitted and nothing is saved (Task 1 test).
3. Typing "din" while "dinner" is suggested: Enter and leaving the field both give "din", never "dinner" (Task 1 tests).
4. A recipe that fails to load on edit: no Save button, and Try again loads it (Task 3 test).
5. Long content at 390: a 50-character tag, a long ingredient name and a long file name never make the page scroll sideways (Task 4 browser check).

---

### Task 1: The tag field on the Combobox

**Files:**
- Modify: `frontend/src/components/TagInput.tsx`, `frontend/src/styles.css`
- Modify: `frontend/src/designSystemMarkup.test.tsx` (its Chip test names `tag-input-token`; drop the test with the class), `frontend/src/styles.test.ts` (the `tag-input-token` block becomes "has no rule left" for `.tag-input*` and `.tag-suggestions`)
- Test: `frontend/src/components/TagInput.test.tsx`, `TagInputStyles.test.tsx`, the `tagChips` helper in `frontend/src/pages/RecipeFormPage.test.tsx`

**Interfaces:**
- Produces, unchanged: `TagInput({ label, tags, onChange, suggestions }: { label: string; tags: readonly string[]; onChange: (tags: string[]) => void; suggestions: readonly string[] })`.
- `normalizeTag`, `suggest`, `MAX_TAG_LENGTH` (50) and `MAX_SUGGESTIONS` (8) stay as they are.

How it uses `Combobox`:
- `multiple`, `value={tags}`, `items={suggest(typed, suggestions, tags)}`, `filter={null}`, `emptyMessage={null}`, `listLabel="Tags already in your recipe box"`, controlled `inputValue`, `keepInputOnClose`, `onCreate`, `createOnBlur`.
- `maxLength`, `autoCapitalize="none"`, `autoCorrect="off"`, `autoComplete="off"`, `spellCheck={false}`, `enterKeyHint="enter"` and `aria-label` pass through to the input.
- Commas are split in `onInputValueChange`; everything before the last comma becomes tags.
- The Combobox leaves two cases to us: Enter with nothing typed and nothing highlighted must not submit the form, and Tab or leaving the field with a suggestion highlighted must add that suggestion.
- `chipLabel` gives a span with `title={tag}`, so a cut-short tag can be read in full. The Chip already truncates.
- The polite status line stays ("Added quick", "Removed quick"), worked out from the old and new tags so every way of adding or removing is announced.
- The local list, the keyboard-reveal effect and `Highlighted` go.

- [ ] **Step 1: Update the tests.** Keep every existing `TagInput.test.tsx` test with its assertions except:
  - delete the two about scrolling the list from behind a phone's keyboard, since the popup places itself;
  - drop expectations of the "Add another..." placeholder.

  Add:
  - `adds what was typed, not the suggestion it matches, when focus leaves`: "din" with "dinner" suggested, then blur, gives `["din"]`;
  - `adds a suggestion moved to when focus leaves`;
  - `keeps what is typed when Escape closes the list`;
  - `shows the whole of a long tag in its title`.

  In `TagInputStyles.test.tsx`, replace the 32px reach test with: no class from the old stylesheet (`oldClassesIn`) with two tags and the list open.
- [ ] **Step 2: Run them to verify they fail.** Run: `cd frontend && npx vitest run src/components/TagInput.test.tsx src/components/TagInputStyles.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement**, then delete the `.tag-input*` and `.tag-suggestions` rules, phone block included.
- [ ] **Step 4: Run the suite and lint.** Run: `npm test && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** "Build the tag field on the design system's Combobox".

### Task 2: The import box

**Files:**
- Create: `frontend/src/components/form/ImportBox.tsx`
- Modify: `frontend/src/pages/RecipeFormPage.tsx`, `frontend/src/styles.css`, `frontend/src/styles.test.ts` (delete "the import switcher")
- Test: `frontend/src/pages/RecipeFormPage.test.tsx`, `frontend/src/pages/RecipeFormStyles.test.tsx` (new)

**Interfaces:**
- `ImportBox({ asked, savedRecipeId, stillMissing, onDraft }: { asked: ImportMode | null; savedRecipeId: number | null; stillMissing: RecipePart[]; onDraft: (draft: RecipeDraft, from: ImportMode, missing: RecipePart[]) => void })` owns the mode, link, pasted text, busy state and import error.
- `PrefilledNote({ draft, savedRecipeId }: { draft: RecipeDraft; savedRecipeId: number | null })`, in the same file, is the box shown for a draft picked from search.
- Also exported from it: `type ImportMode = "link" | "text"` and `askedImport(search: string): ImportMode | null`.
- The page keeps `applyDraft`, `missing` and the scroll to the title after text is read.

Looks:
- One box as today: card background, dashed `border-input`, rounded, the form's width, with a gap below.
- The switcher hugs its options; on a phone it fills the row and its options share it equally.
- Link and Import sit on one row; on a phone Import drops to a full-width row below.
- The pasted text is the design system's `Textarea`, with today's `rows` sum, at least 9rem tall, and resizable downwards. The hint and Read recipe share a row, stacking on a phone with a full-width button.

- [ ] **Step 1: Write `RecipeFormStyles.test.tsx`**, with `oldClassesIn` and `expectNoBrowserMargins` run on the import box for: link mode, text mode, a failed import, text with parts missing, an already saved recipe, and a draft picked from search. The existing import tests stay as they are.
- [ ] **Step 2: Run it to verify it fails.** Run: `npx vitest run src/pages/RecipeFormStyles.test.tsx`. Expected: FAIL, naming `import-box`.
- [ ] **Step 3: Implement**, then delete every `.import-*` rule, phone block included.
- [ ] **Step 4: Run the suite and lint.** Run: `npm test && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** "Move the recipe form's import box onto the design system".

### Task 3: The form's fields, photo and ingredient rows

**Files:**
- Create: `frontend/src/components/form/PhotoField.tsx`, `frontend/src/components/form/IngredientRows.tsx`
- Modify: `frontend/src/pages/RecipeFormPage.tsx`, `frontend/src/styles.css`, `frontend/src/styles.test.ts` (delete the `.image-drop-actions` and `.description-input` tests)
- Delete: `frontend/src/useAutoGrow.ts`, `frontend/src/useAutoGrow.test.tsx`, `frontend/src/components/ui/` (`FieldRow` has no other user)
- Test: `frontend/src/pages/RecipeFormPage.test.tsx`, `RecipeFormStyles.test.tsx`

**Interfaces:**
- `PhotoField({ file, url, onChoose, onRemove }: { file: File | null; url: string | null; onChoose: (file: File | null) => void; onRemove: () => void })`. `url` is the imported or stored photo. Choose, Replace and Remove show when they do today.
- `IngredientRows({ rows, onChange }: { rows: IngredientDraft[]; onChange: (update: (rows: IngredientDraft[]) => IngredientDraft[]) => void })`, also exporting `IngredientDraft`, `emptyRow()` and `toRows()`. It owns the drag, the moved announcement, and Add and Remove.
- `useDragReorder` is unchanged: the rows must stay the only children of its list element.

Details:
- The form is a column at today's width (760px, written as a Tailwind spacing class) with today's 24px gaps.
- Description: `Textarea autoGrow rows={2} maxRows={10}`. Instructions: `Textarea rows={8}`, as today.
- Prep, Cook and Servings share one row, even on a 360px phone.
- Meals: the design system's `Checkbox`, each 44px tall on a phone.
- Photo: the preview is 4:3, smaller on a phone, where the buttons may wrap below it. The file input is `sr-only` inside the button-shaped label and keeps the label's keyboard ring. `PhotoField` makes the preview's object URL once per file and revokes it; today every keystroke makes a new one.
- Ingredient rows, desktop: handle, quantity, unit, name, remove, on one line. Phone: the name and remove on the first line, quantity and unit on the second, the handle as tall as both.
- The three fields use `Input`, with `min-w-0`. The handle stays a ghost icon `Button` with `touch-none` and the six-dot svg, narrower than other icon buttons as today.
- The dragged row lifts with a background and shadow; the others slide only while a drag is on, and not under reduced motion.
- A field scrolled to on a phone stops clear of the tab bar; reuse the scroll margin in `components/detail/styles.ts` by exporting it there under its own name.
- Edit loads through `useLoad`. While loading, the form is not shown. On failure the page shows `LoadFailure` with `what="this recipe"`, `showing={false}` and a working retry.

- [ ] **Step 1: Write the failing tests.**

  In `RecipeFormPage.test.tsx`:
  - `saves a tag still being typed when Save is pressed`: type "quick" in Tags, click Create recipe, and the payload's tags are `["quick"]`;
  - `offers to try again when the recipe cannot be loaded`: `GET /api/recipes/:id` fails once; "Couldn't load this recipe" shows with no "Save changes" button; Try again fills the form;
  - `makes one preview for a chosen photo and lets it go`: choosing a file then typing a title calls `URL.createObjectURL` once; Remove photo revokes it.

  In `RecipeFormStyles.test.tsx`:
  - no old class and no browser margins across `main` for a new recipe, an edit with a photo, tags and five rows, a refused save, and a failed load;
  - the handle has `touch-none`, and the three number fields' row does not wrap.
- [ ] **Step 2: Run them to verify they fail.** Run: `npx vitest run src/pages/RecipeFormPage.test.tsx src/pages/RecipeFormStyles.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement**, then delete `.form*`, `.field-row`, `.meal-choices-row`, `.description-input`, `.ingredient-row*`, `.drag-handle*`, `.dragged` and `.image-drop*`, phone block included. In a rule shared with other selectors, remove only the form's.
- [ ] **Step 4: Run the gate.** Expected: PASS.
- [ ] **Step 5: Commit** "Move the recipe form's fields, photo and ingredient rows onto the design system".

### Task 4: Browser pass and gate

**Files:** any of the above, for fixes found here.

- [ ] **Step 1: Run the app on a scratch database** using the PR 3 scripts in `/private/tmp/claude-503/s/244286462801/scratchpad/pr3` (`run_backend.py`, `fake_kroger.py`, `seed.py`), with the backend on 8001. Never use `backend/data/recipes.db` or the live server. Stop exactly the processes you start.
- [ ] **Step 2: Take before and after screenshots** at 1280, 721, 720, 390 and 360, light and dark, of the same states. "Before" is `origin/main` served from a temporary worktree, removed afterwards. States:
  - a new recipe, with the link import and with the text import;
  - an edit with a photo, 12 ingredient rows, a 50-character tag and a long description;
  - a draft picked from search, and one already in the box;
  - a refused save, a failed import and a failed load;
  - the tag list open, near the top and near the bottom of the screen;
  - a row in mid-drag.
- [ ] **Step 3: Compare and fix** alignment, spacing, wrapping, contrast and sideways scrolling (`scrollWidth` equals `clientWidth` at every width). Differences not listed under "What changes for the cook" are bugs.
- [ ] **Step 4: Try it by hand** with touch emulation and with the keyboard:
  - drag a row by touch to both ends of a long list, and move one with the arrow keys;
  - add tags by typing, comma, tap and Tab;
  - import pasted text;
  - create a recipe and edit it, then check the saved recipe through the API.
- [ ] **Step 5: Run the full gate.** Expected: everything passes.
- [ ] **Step 6: Commit the fixes**, one per finding. Do not push; the final whole-branch review comes first, then the owner's go-ahead.
