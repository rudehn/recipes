# App shell and Home Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open the app on a Home page that answers "what is tonight, and what is left to get", inside the board's new header and phone tab bar, with Planner renamed Plan at `/plan`.

**Architecture:** Frontend only; every figure comes from endpoints that exist.
`src/home.ts` holds the rules as pure functions, `HomePage.tsx` loads the data, and one component per card draws it.
The shell moves out of `App.tsx` into `components/shell/`, on `@rudehn/ui` and Tailwind.

**Tech Stack:** React 18.3, react-router 6, Tailwind v4, `@rudehn/ui` 0.9.0 (Button, Card, Menu, TextLink), `@rudehn/tokens` `resolveColor`, lucide-react, Vitest and Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-15-redesign-design.md`, "Shell and nav (PR 8)" and "Home (PR 8, new)".
The migration spec `docs/superpowers/specs/2026-12-13-design-system-migration-design.md` still binds, its PWA colours rule included.
Board frame: "Home: tonight first" at 1280. There is no phone frame for Home.

**Branch:** `redesign-home` in worktree `/Users/nathanrude/Development/recipes-redesign-home`, cut from `redesign-form` (PR 4, not merged yet).
Once PR 4 is merged, rebase onto `origin/main` before opening this PR.
Never touch `/Users/nathanrude/Development/recipes`.

## Global Constraints

- Tokens only, no raw colour. `@rudehn/ui` components over local copies. If the design system lacks something, stop and report it; never publish or commit a local path.
- Preflight is off: every `p`, `ul`, `ol`, heading sets its own margin and padding, and headings set `font-sans` and `tracking-normal`.
- `phone:` means 720px and below (`src/layout.ts` PHONE). Text or structure that differs by width uses `useMediaQuery`, never two copies hidden by CSS.
- Touch control text at least 16px on coarse pointers, tab bar labels excepted; touch targets at least 44px.
- Words from `CONTEXT.md`: staple, suggestion, label, Have it.
- Never a send button (ADR 4), never Swap meal. A cost always shows its coverage when partial (ADR 6). A suggestion is never tied to a night (ADR 13).
- Tests query roles and labels; class checks live only in `*Styles.test.tsx` and the stylesheet tests.
- Never the em dash in code, copy, comments or commits; use "-". Never run a formatter; lines wrap at about 100 columns.
- Commit subjects are plain sentences, no prefix, no Co-Authored-By line.
- Gate: `cd frontend && npm test && npm run lint && npm run build`. The backend is untouched, so its suite is not part of this gate.

## Choices to confirm

1. **This week.** The spec says seven rows; the board draws seven photo cards. Cards when the window is wider than 1140px, rows at 1140px and below, the phone included.
2. **The More button on Tonight** ("move to another night, take off the plan") is on the board but not in the spec's actions. Left out: Open the plan does both, and PR 6 rebuilds the controls it would share.
3. **Phone Home** has no frame. One column: Tonight with its photo on top, Groceries, This week as rows, then the two notes.
4. **The cream ground goes now, everywhere.** The page background becomes the design system's, so Groceries, Plan and Cook sit on it with their old controls until their own PRs.

## What changes for the cook

- The app opens on Home, and the logo goes there.
- Planner is called Plan. Old `/planner` links still work.
- Settings is a gear at the right of the header. On a phone, Ingredients and Settings are under More.
- A recipe opened from Home goes back to Home.

## Review Focus

1. The app left open overnight: Tonight and This week move to the new day when it is next looked at (Task 2 test).
2. The server cannot be reached: Home never says "Nothing planned tonight" or "Nothing to buy"; it says it could not load (Task 3 tests).
3. Tonight's dinner planned for other than the recipe's servings: the servings shown and Start cooking both use the planned number (Task 3 test).
4. Pricing off, no store, or nothing priced: no cost, estimate or store text, and no "$0.00" (Task 3 tests).
5. A 100-character title, a recipe with no photo, and no times: nothing overflows at 390 or in a card (Task 5 browser check).

---

### Task 1: Planner becomes Plan at /plan

**Files:**
- Modify: `frontend/src/App.tsx`, `frontend/src/pages/PlannerPage.tsx` (title "Plan"), `CONTEXT.md` (the "Planner" heading and its one use become "Plan"), and comments naming "the Planner" in `frontend/src` and `backend/app`
- Test: `frontend/src/App.test.tsx`; `/planner` becomes `/plan` in the `Planner*.test.tsx` and `RecipeDetailPage.test.tsx` routes

**Interfaces:**
- Produces: route `/plan`; `RedirectKeepingSearch({ to }: { to: string })` in `App.tsx`, used by `/planner`.
- File, component and folder names (`PlannerPage`, `components/planner`) stay: PR 6 rewrites them.

- [ ] **Step 1: Write the failing test** in `App.test.tsx`: `"sends the planner's old address to the plan, query and all"` renders `/planner?label=3` and expects the heading "Plan" and `listLabels`' label 3 chosen in the filter.
- [ ] **Step 2: Run it.** `npx vitest run src/App.test.tsx` - FAIL.
- [ ] **Step 3: Implement**, then change the test routes and the words.
- [ ] **Step 4: Run** `npx vitest run src/App.test.tsx src/pages src/components/planner` - PASS. `git grep -nE '"/planner|Planner' -- . ':!docs/superpowers'` finds only the redirect, its test, and file or component names.
- [ ] **Step 5: Commit** "Call the planner Plan and move it to /plan".

### Task 2: What Home says

**Files:**
- Create: `frontend/src/home.ts`, `frontend/src/useToday.ts`
- Test: `frontend/src/home.test.ts`, `frontend/src/useToday.test.ts`

**Interfaces:**
- Produces, in `home.ts`:
  - `tonightsDinner(meals: PlannedMeal[], today: string): PlannedMeal | null` - the first dinner today, in the order given.
  - `stillToGet(list: GroceryList, recipeId: number): string[]` - names of `items` with status `to_buy` and a use by that recipe. `in_pantry` is not read.
  - `toBuyCount(list: GroceryList): number` - `items` and `pantry_restock` with status `to_buy`.
  - `type Night = { date: string; state: "past" | "tonight" | "ahead"; dinner: PlannedMeal | null; more: number }`
  - `weekNights(meals: PlannedMeal[], today: string): Night[]` - Monday to Sunday; `more` counts the dinners after the first.
  - `waitingSuggestions(picks: PlanPick[], meals: PlannedMeal[]): number` - suggested picks whose recipe is not planned that week.
  - `tonightMeta(meal: PlannedMeal, cost: RecipeCost | null): string` - "20 min · serves 6 · $1.24 a serving, 7 of 8 lines priced". A missing part is dropped; servings are `meal.servings ?? recipe.servings`; the cost part needs `priced > 0` and a `per_serving`, and drops the coverage when every line is priced.
  - `cookPath(meal: PlannedMeal): string` - `/recipes/:id/cook`, with `?servings=N` only when the planned number differs from the recipe's.
  - `namesLine(names: string[], max: number): string` - joined with " · ", then " and N more".
  - `lookLine(items: IngredientSummary[]): string | null` - see Step 1.
- Produces, in `useToday.ts`: `useToday(): string`, the ISO date, read again on `visibilitychange`, window `focus`, and at the next midnight.

- [ ] **Step 1: Write the failing tests**, one per rule above, and for `lookLine`:
  - none need a look: `null`.
  - 18, none planned: "18 ingredients need a look."
  - 18, two planned with the same one problem: "18 ingredients need a look. 2 are in this week's meals (burger seasoning, ranch seasoning mix have no nutrition food)."
  - The other shared reasons: "have no Kroger product", "have a recipe line to fix"; one name takes "has". Mixed reasons give the names alone, and past three names "and N more".
  - One in all: "1 ingredient needs a look."
  - Two dinners tonight gives the first; a lunch tonight gives `null`.
  - `useToday`: set the clock to 23:00 on Dec 18, render, move it to 07:00 on Dec 19, fire `visibilitychange`, expect `2026-12-19`.
- [ ] **Step 2: Run** `npx vitest run src/home.test.ts src/useToday.test.ts` - FAIL.
- [ ] **Step 3: Implement.** Reuse `thisWeek`, `needsLook`, `money`, `timeLine`'s minutes rule.
- [ ] **Step 4: Run again** - PASS.
- [ ] **Step 5: Commit** "Work out what Home says from the plan, the list and the ingredients".

### Task 3: The Home page

**Files:**
- Create: `frontend/src/pages/HomePage.tsx`, `frontend/src/components/home/{TonightCard,GroceriesCard,WeekStrip,HomeNotes}.tsx`
- Modify: `frontend/src/App.tsx` (`/` is Home), `frontend/src/pages/RecipeDetailPage.tsx` (`backTo` also takes `/`, and the link then reads "Home")
- Test: `frontend/src/pages/HomePage.test.tsx`, `RecipeDetailPage.test.tsx`

**Interfaces:**
- Consumes: everything Task 2 produces.
- Loads, for `thisWeek()` of `useToday()`: `listMealPlan` and `groceryList` first. Alongside and never waited on: `groceryPrices`, `cartStatus`, `listPicks`, `listPantry`, `listIngredients(range)`, and `recipeCost` once tonight's recipe is known.

Copy and rules:
- The page has a visually hidden `h1` "Home"; the board draws no page title.
- **Tonight:** "Tonight, Tuesday Dec 15 · dinner", the title, `tonightMeta`, the box, then Start cooking (primary) and View recipe.
  The box: "Still to get for tonight", `namesLine(names, 6)`, "From the grocery list: lines for this recipe not marked Have it.", and "Open the list". With none left it says "Nothing left to get for tonight." and drops the explanation. With the list not loaded the box is absent.
  With two or more dinners, a line says "And 1 more dinner tonight" linking to `/plan`.
  Nothing planned: "Nothing planned tonight" and Open the plan (primary).
- **Groceries:** "24 to buy for Dec 14 - 20" (both months when they differ), "About $89.53 at Kroger Marketplace Beavercreek, $6.03 off with offers", and, when not every line is priced, "20 of 24 priced".
  Then, when a list was sent, "Sent to your Kroger cart Sun Dec 13. Anything added since is not in the cart." and Open the list. Nothing to buy reads "Nothing to buy for Dec 14 - 20".
- **This week:** heading and Open the plan. Past nights are muted, tonight is outlined and reads "Tue Dec 15 · tonight".
  A past night with no dinner says "No dinner planned"; one ahead says "Open night".
  The first open night from today on also says "1 suggestion waiting on the plan" with See it; later ones do not repeat it.
- **Notes:** "Out at home, already on the list:" and the out-of-stock staples; `lookLine` with "Review them" to `/ingredients`. Each is left out when it has nothing to say, and the rule above them goes when both do.
- **Failures:** the plan or the list failing shows `LoadFailure` (`inCard`) in the cards that need it, "your plan" or "your grocery list". Any other load failing leaves its line out.
- Links to a recipe carry `state={{ from: "/" }}`.

- [ ] **Step 1: Write the failing tests** on a fixed Tuesday, Dec 15 2026, one per rule above, plus:
  - a pending plan shows neither "Nothing planned tonight" nor "Open night";
  - planned servings 4 of a recipe for 6 shows "serves 4" and links Start cooking to `/recipes/55/cook?servings=4`;
  - no button or link on the page matches `/send|swap/i`;
  - a recipe opened from Home has a back link named "Home" to `/`.
- [ ] **Step 2: Run** `npx vitest run src/pages/HomePage.test.tsx` - FAIL.
- [ ] **Step 3: Implement** to the board: Tonight and Groceries two to one above 1140px and stacked below it, the photo 340px wide beside the text (on top at phone width, 200px tall). `WeekStrip` picks cards or rows with `useMediaQuery(below(WEEK_GRID))`.
- [ ] **Step 4: Run** `npx vitest run src/pages src/App.test.tsx` - PASS.
- [ ] **Step 5: Commit** "Open the app on Home: tonight, the groceries and the week".

### Task 4: The header, the tab bar and the ground

**Files:**
- Create: `frontend/src/components/shell/{Shell,HeaderNav,TabBar}.tsx`, `frontend/src/components/shell/sections.ts`
- Modify: `frontend/src/App.tsx`, `frontend/src/styles.css`, `frontend/vite.config.ts`, `frontend/index.html`
- Test: `frontend/src/App.test.tsx`, `frontend/src/components/shell/ShellStyles.test.tsx`, `frontend/src/styles.test.ts`, `frontend/src/appCss.test.ts`, `frontend/src/layout.test.ts`

**Interfaces:**
- Consumes: route `/` from Task 3, `/plan` from Task 1.
- Produces: `SECTIONS: { to: string; label: string; icon: LucideIcon }[]` - Home, Plan, Recipes, Groceries, Ingredients; `SETTINGS` in the same shape.

Rules:
- Header: the brand linking to `/`, the five sections at the left after it, and a Settings icon link (named "Settings") at the right. Home is current only at `/` exactly.
- Phone: the brand alone in the header; the tab bar is Home, Plan, Recipes, Groceries, More, icon over label. More is a `Menu` opening upwards with Ingredients and Settings as `MenuLinkItem`s. It is drawn as current on `/ingredients`, `/ingredients/:key` and `/settings`, and says so to a screen reader.
- The tab bar stays outside the header, fixed, with the home-indicator inset. `--legacy-tabbar`, `--legacy-topbar-clearance` and the page gutters keep their names and values; other screens read them.
- The ground: `--legacy-bg` becomes `var(--background)`, its dark copy goes, and the header and tab bar are `bg-card` with a `border-border` edge.
- `theme-color` and the manifest colours come from `resolveColor` on the `background` token, light and dark, at build time; the two regex readers in `vite.config.ts` go.
- The Plan page's wider top bar (`.shell:has(.planner-page)`) keeps working, so the brand lines up with the page under it.

- [ ] **Step 1: Update the tests.** Sections are the five above with Settings apart; the phone's five tabs; `"opens Ingredients and Settings from More"`; `"marks More as current on Settings"`; `"marks Home only on Home"`; a style test that the tab bar is fixed and clears the home indicator; stylesheet tests that `.topbar`, `.brand`, `.nav` and `.tabbar` have no rule left, and that the built manifest colour equals the token.
- [ ] **Step 2: Run** `npx vitest run src/App.test.tsx src/components/shell src/styles.test.ts src/appCss.test.ts` - FAIL.
- [ ] **Step 3: Implement.** Delete each old rule once `grep -rn` finds no other user.
- [ ] **Step 4: Run the gate** - PASS.
- [ ] **Step 5: Commit** "Move the shell to the board's header and a phone tab bar with More".

### Task 5: Browser check and docs

**Files:**
- Modify: whatever the check finds; `README.md` where it names the first screen or the planner; `docs/superpowers/specs/2026-12-15-redesign-design.md` (the order actually taken, and the four choices as confirmed)

- [ ] **Step 1: Run the app** on a scratch SQLite database with the fake Kroger, never `backend/data/recipes.db` or the live server.
- [ ] **Step 2: Screenshot Home** at 1280, 1141, 1140, 721, 720 and 390, light and dark: the board's case beside its frame, nothing planned, an open night with a suggestion, pricing off, an empty list, no photo, a long title, two dinners, the server down.
- [ ] **Step 3: Screenshot every other screen** at 1280 and 390, light and dark, on the new ground. Groceries, Plan and Cook are not ported: fix anything unreadable or misaligned there, and leave the rest for their PRs.
- [ ] **Step 4: Use it:** every link on Home, the More menu by touch and by keyboard, `/planner?label=N`, back from a recipe to Home, and the tab bar with the install hint showing. No console errors and no sideways scroll.
- [ ] **Step 5: Run the gate**, then commit "Fix what the browser check of Home and the shell found" and the docs.
