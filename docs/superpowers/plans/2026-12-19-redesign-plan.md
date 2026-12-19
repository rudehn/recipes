# Plan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Plan page a dinner-first week with its totals and its next suggestion at the top, and on a phone an agenda that opens at today and fills open nights in place.

**Architecture:** `components/planner/week.ts` holds the new rules as pure functions, and `useWeekPicks.ts` owns the week's picks and suggestions, which the panel, the suggestion card and the phone's open nights all read.
One set of meal controls (`MealControls`) opens in a popover beside a meal, or in a sheet on a phone, in place of two sets that did the same things differently.
`PlannerPage.tsx` keeps the week, the writes and what is being placed.

**Tech Stack:** React 18.3, react-router 6, Tailwind v4, `@rudehn/ui` 0.9.0, lucide-react, Vitest. No backend change.

**Spec:** `docs/superpowers/specs/2026-12-15-redesign-design.md`, "Plan (PR 6)", with ADRs 6, 11 and 13.
Board frames: "Plan: dinner-first week" (1280) and "Plan on a phone" (390).

**Branch:** `redesign-plan`, cut from `origin/main` at `14371e8`.

## Global Constraints

- Tokens only, no raw colour. `@rudehn/ui` components over local copies; never publish the design system or commit a local path.
- Preflight is off: every `p`, `ul` and heading sets its own margin and padding, and headings set `font-sans tracking-normal`.
- `phone:` means 720px and below. Structure that differs by width uses `useMediaQuery`, never two copies hidden by CSS.
- Touch targets at least 44px, touch control text at least 16px on coarse pointers.
- A suggestion is never tied to a night by the app (ADR 13). A total always shows what it covers (ADR 6).
- Never the em dash. Never run a formatter. Commit subjects are plain sentences, no prefix, no Co-Authored-By line.
- Gate: in `frontend`, `npm run lint`, `npm test`, `npm run build`; in `backend`, `uv run ruff check`, `uv run pytest -q`.

## Decisions taken without asking

1. **The Picks panel never folds.** With no label column the seven days fit beside it from 1141px, as the board draws at 1280, and it fits beside the agenda on a tablet. The folded strip and its toggle go.
2. **One set of meal controls.** The menu's separate Labels, Repeat and servings views become the phone sheet's controls, in a popover. A repeated meal's changes are asked about once, as it closes.
3. **A card shows Serves N; the stepper moves into its controls**, as the board draws. The meal's own cost is there too, and on the agenda's line.
4. **Add another** for a night with more dinners is in the meal's controls, since the board's filled days have no add button.
5. **Waiting suggestions leave the picks list.** The card shows them one at a time; the list is the owner's picks and what is planned. It starts folded, and open when a pick of the owner's waits to be placed.
6. **Another fills the same place.** The replacement takes the turned-down suggestion's position, so on a phone only that night changes.
7. **Dinner view says when other meals are planned** ("Breakfast, lunch and snacks: 2 planned this week"), so nothing planned is invisible. Putting a meal in a slot the view hides turns All meals on for the visit, without changing the remembered choice.
8. **Earlier days fold only in the week that holds today.** A past week shows its days.
9. **On the phone** Today appears only when another week is shown, and the picks open from a row under the week. The scroll to today goes: folded days leave it near the top.
10. **Photos are on dinners only.** All meals would otherwise be four rows of photos.

## Review Focus

1. Changing week while meals, costs or picks are in flight must never show one week's under another's dates, nor call an unloaded night open (Task 2 and 5 tests).
2. The label filter hides a dinner: its night is still planned, not open, and takes no suggestion (Task 1 test).
3. Two presses of Another or Add in quick succession act once (Task 4 test).
4. A dinner moved to a hidden slot or a folded day must not vanish (Task 5 and 6 tests).
5. Long titles, two dinners on a night, three labels and a repeat mark in a 112px column (browser check).

### Task 1: The rules

**Files:** Create `frontend/src/components/planner/week.ts`, test beside it.

**Produces:** `openNights(days, meals, today): string[]`; `waitingPicks(picks, meals): PlanPick[]` (Home's count uses it); `pairNights(open, waiting): Map<string, PlanPick>`; `otherMealsLine(meals): string`; `foldedLine(meals): string`; `replacePick(before, after, goneId): PlanPick[]`; `type View = "dinner" | "all"`, `storedView()`, `storeView(view)`.

- [ ] Failing tests for each, with a past night, today, a filtered-out dinner, more nights than suggestions, and a turned-down pick with and without a replacement. Implement. Commit.

### Task 2: The week's data

**Files:** Create `useWeekPicks.ts`; modify `useLoadFor.ts` (add `setData` for the key it is asked with); tests beside them.

- [ ] Failing tests: suggestions, turn down, add and remove as the panel does them now; one week's picks never under another's; a second Another while one is out does nothing. Implement. Commit.

### Task 3: Meal controls

**Files:** Create `MealControls.tsx`; rewrite `MealMenu.tsx` (popover) and `MealSheet.tsx` (sheet) around it; remove `LabelChecklist`, `ServingsStepper` and `useServingsStepper`.

- [ ] Move the menu's page tests onto the popover: servings, labels, repeat, move, copy, remove, each asking once for a repeated meal. Implement. Commit.

### Task 4: The panel and its suggestion

**Files:** Create `SuggestionCard.tsx`; rewrite `PicksPanel.tsx`; remove `PicksDock.tsx`.

- [ ] Failing tests: one open night adds at once, several start placing with those nights marked, Another shows the next, nothing for a past week. Implement. Commit.

### Task 5: The week and its header

**Files:** Create `PlanHeader.tsx`, `ViewBar.tsx`, `MealCard.tsx`; rewrite `WeekGrid.tsx`, `PlanCell.tsx`, `LabelFilter.tsx`, `PlannerPage.tsx`.

- [ ] Failing tests: totals and coverage, Dinner and All meals remembered, Open and cost on each day, the labels menu. Implement. Commit.

### Task 6: The agenda

**Files:** Create `NightSuggestion.tsx`; rewrite `DayAgenda.tsx`.

- [ ] Failing tests: earlier days folded, an open night's suggestion with Add to Sunday, Another and Pick myself, focus kept after adding. Implement. Commit.

### Task 7: The old rules

- [ ] `PlannerStyles.test.tsx` and "no rule left" tests; remove the old rules and tokens; check every removed class name against the app. Commit.

### Task 8: Check

- [ ] Browser at 1280, 1141, 1140, 721, 720 and 390, light and dark, with the edge states in Review Focus. Independent review, fixes, the full gate, and the spec updated with what was settled.
