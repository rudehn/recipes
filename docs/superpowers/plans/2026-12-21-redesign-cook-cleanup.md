# Cook and cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cook mode as the board draws it on a phone and a tablet, with In this step and Set a timer; then the migration's last phase, which deletes `styles.css` and turns Tailwind's preflight on.

**Architecture:** Cook keeps its progress, timers, alarm and wake lock as they are; `CookPage.tsx` is split into a page and small components under `components/cook/`, with the new matching in `inThisStep.ts` as a pure function.
The cleanup moves every remaining use of `styles.css` to Tailwind on tokens, deletes the stylesheet, its token check and the Styleguide page, and turns preflight on, checked by screenshots of every screen before and after.

**Tech Stack:** React 18.3, react-router 6, Tailwind v4, `@rudehn/ui` 0.9.0, lucide-react, Vitest. No backend change.

**Spec:** `docs/superpowers/specs/2026-12-15-redesign-design.md`, "Cook (PR 7)"; `docs/superpowers/specs/2026-12-13-design-system-migration-design.md`, "Last phase: cleanup".
Board frames: "Cook on a phone" (390) and "Cook on a tablet, timer running" (1280 landscape).
The owner chose to ship both as one PR (2026-12-21).

**Branch:** `redesign-cook`, cut from `origin/main` at `e4d04bd`.

## Global Constraints

- Tokens only, no raw colour. `@rudehn/ui` components over local copies; never publish the design system or commit a local path.
- Until preflight is on (Task 4), every `p`, `ul` and heading sets its own margin and padding.
- `phone:` means 720px and below. Structure that differs by width uses `useMediaQuery`, never two copies hidden by CSS.
- Touch targets at least 44px, touch control text at least 16px on coarse pointers. Cook's Back and Next are 56px tall.
- Step and ingredient text is shown verbatim (ADR 10).
- Never the em dash. Never run a formatter. Commit subjects are plain sentences, no prefix, no Co-Authored-By line.
- Gate: in `frontend`, `npm run lint`, `npm test`, `npm run build`; in `backend`, `uv run ruff check`, `uv run pytest -q`.

## Decisions taken without asking

1. **In this step matches by the ingredient's key.** A line is in a step when its whole key appears in the step's words, its last word allowing a plural; or, for a key of two words or more, when its last word does and is four letters or longer ("your turkey" finds the ground turkey, "your sauce" the soy sauce, "oil" alone finds nothing). Lines with no key use their name's key-like form. Merged names are not on a recipe's lines, and the key is what merges leave.
2. **Set a timer opens a small chooser**: minutes in a stepper (1 to 180, starting at 5) and Start. It shows only for a step whose text gives no time, as the spec says; a step with a time keeps its buttons in the text.
3. **A timer started by hand is labelled "Step N · M min"**, like one from the text, and is kept, restored and rung the same way.
4. **The phone's Ingredients tab says "N of M ready"** and the tablet's checklist "N of M ready · serves S", as the board draws; scaled servings show there.
5. **Checked lines dim, no strikethrough** (spec), and the amount column is wide enough for "2 tablespoons" without wrapping.
6. **The wake lock is a sun icon on the phone** (its name in a tooltip and to a screen reader) and "Screen stays on" beside it on a tablet; when the browser refuses, the icon is struck through and says "Screen may sleep".
7. **The board's step-dots become segments**, each still a button to that step.
8. **Cleanup's Styleguide page goes**, with its route and the virtual token module it read; `/styleguide` falls to the unknown-address page.
9. **An unknown address shows a page of its own** ("Nothing here", with a way Home) inside the shell, instead of a blank page.
10. **Preflight on is checked by screenshots** of every screen at 1280 and 390, light, before and after, compared side by side; any difference that is not an improvement is fixed.

## Review Focus

1. A recipe with no steps, no ingredients, or one step: no In this step, no Back, Finish at once.
2. A step naming no ingredient: no In this step heading at all.
3. Timers surviving a reload, ringing while another step shows, and a hand-set timer among text timers.
4. The tablet at 721 to 900px, where both columns must still fit without the amounts wrapping.
5. Preflight changing lists, headings, buttons and images on screens this PR does not otherwise touch.

---

### Task 1: In this step

**Files:** Create `frontend/src/inThisStep.ts`, `frontend/src/inThisStep.test.ts`.

- `inThisStep(step: string, lines: Ingredient[]): Ingredient[]`, in the recipe's order.
- Tests: the board's turkey bowls (step 2 finds coconut oil and the turkey; step 3 finds soy sauce and the turkey); "olive oil" does not find coconut oil; "eggs" finds a line keyed "egg"; a step naming nothing finds nothing; a line with no key matches by its name.

### Task 2: Cook on the board

**Files:** Rewrite `pages/CookPage.tsx`; create `components/cook/` (`CookHeader`, `Checklist`, `StepView`, `TimerChooser`, `TimerTray`); adapt `pages/CookPage.test.tsx`; delete the `.cook*` rules.

- Phone: header (Exit, title on two lines, sun), Steps and Ingredients tabs, "Step N of M", segments, the step in large type with its time buttons, In this step chips, Set a timer, the timers, and a footer of Back and Next step 56px tall.
- Tablet: the checklist card on the left, the step on the right, the timers above the footer at the right.
- Kept: resume line and Start over, arrow keys, confirm on leaving with timers, Finish clears progress, the empty states.
- Tests by role and label for each of those, and for Set a timer.

### Task 3: Move the rest off styles.css

**Files:** `NoteMark`, `CheaperMark`, `MergeDialog`, `Nutrition`, `ProductPicker`, `RecipeBits`, `InstallHint`, `ProductImage`, `TagInput`, the four pages with `page-header`, `Shell`, `App` (`list-status`), `PlannerPage` (`planner-page`), and every `var(--legacy-*)` in a component.

- Each looks as it does now, checked against a screenshot taken before.

### Task 4: Delete styles.css and turn preflight on

**Files:** delete `src/styles.css`, `src/styles.test.ts`, `scripts/check-tokens.mjs`, `pages/StyleguidePage.tsx` and its test, the virtual tokens module in `vite.config.ts`; `package.json` lint; the app's CSS entry; a `NotFound` route.

- Screenshot every screen before and after, fix what preflight exposes.

### Task 5: Browser pass, review and gate

- Compare Cook with both frames at 390, 375, 720, 721, 1024 and 1280, light and dark; live-shaped data (a long title, a line with no amount, many timers).
- An independent review of the branch; fix, re-review, full gate.
