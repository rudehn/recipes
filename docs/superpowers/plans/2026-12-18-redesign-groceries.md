# Groceries Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the grocery list first, in the order the store is walked, with the estimate, the cart and the less-used actions beside it, and give the phone a list made for the aisle.

**Architecture:** `src/groceries.ts` holds the rules as pure functions and `src/useGroceryTrip.ts` the list, its prices and its marks (issue #21).
`GroceryPage.tsx` lays out one component per part from `src/components/groceries/`.
One small backend fix: a staple set out of stock loses its old Have it mark (#55), or Need it would do nothing.

**Tech Stack:** React 18.3, react-router 6, Tailwind v4, `@rudehn/ui` 0.9.0, lucide-react, Vitest; FastAPI and SQLAlchemy.

**Spec:** `docs/superpowers/specs/2026-12-15-redesign-design.md`, "Groceries (PR 5)", with ADRs 4, 5, 6, 7 and 14.
Board frames: "Groceries: the list first" (1280) and "Groceries on a phone, later in the store" (390).

**Branch:** `redesign-groceries` in worktree `/Users/nathanrude/Development/recipes-redesign-groceries`, cut from `origin/main` at `064dc10`.
Never touch `/Users/nathanrude/Development/recipes`.

## Global Constraints

- Tokens only, no raw colour. `@rudehn/ui` components over local copies; never publish the design system or commit a local path.
- Preflight is off: every `p`, `ul`, heading sets its own margin and padding, and headings set `font-sans tracking-normal`.
- `phone:` means 720px and below. Structure that differs by width uses `useMediaQuery`, never two copies hidden by CSS.
- Touch targets at least 44px, touch control text at least 16px on coarse pointers.
- Have it is the only mark; a marked line keeps its place, dimmed, with its button at full strength (ADR 14).
- Nothing reaches Kroger without the review on screen, and the app never says what is in the cart (ADR 4).
- The list never waits on its prices, and a total always shows what it covers (ADRs 6 and 7).
- Never the em dash. Never run a formatter; lines wrap at about 100 columns. Commit subjects are plain sentences, no prefix, no Co-Authored-By line.
- Gate: `cd frontend && npm test && npm run lint && npm run build`, and `cd backend && uv run pytest && uv run ruff check`.

## Decisions taken without asking

The owner asked for no check-ins on this PR, so these are listed for correction afterwards.

1. **Phone and tablet order.** The board draws only the top of the phone. At 1140px and below the estimate, staples and result stack under the list, and the header's menu also holds Review and send to cart and Change dates, so neither needs a long scroll.
2. **Delivery stays the default**, though the board draws Pickup pressed: the code says it is how this household orders.
3. **The review and the paste box open in a dialog.** The result of a send stays on the page, above the list, until Done: it is worked through on kroger.com.
4. **Find cheaper products** opens a dialog with every cheaper product found. The $ marks on the lines stay, loaded by themselves as now.
5. **Staples to restock join the list** in aisle order, saying "Staple, out of stock" where other lines name recipes.
6. **Start a new trip asks first.** It clears every mark and the record of what was sent, and cannot be undone.
7. **By aisle is the default.** The old setting was written on every visit whether chosen or not, so it is dropped for one written only on a choice.
8. **On the phone**, the recipes a line is for move into the product dialog.

## Review Focus

1. A mark made just before the prices land must reach the line tapped, though the list re-sorts under the thumb (Task 3 test).
2. Changing the dates while marks, prices or an old response are in flight must never show one week's list under another's dates (Task 2 test).
3. A list with every line marked: "0 left", no "$0.00", no "All 0 products" (Task 1 and 4 tests).
4. A staple marked Have it, then set aside next trip, then Need it: it is on the list to buy (Task 1 backend test).
5. Long names, long Kroger descriptions and three-unit amounts at 390px: the price and Have it stay on screen (Task 6 browser check).

---

### Task 1: The rules, and the staple's old mark

**Files:**
- Create: `frontend/src/groceries.ts`; Test: `frontend/src/groceries.test.ts`
- Modify: `backend/app/routes/pantry.py`; Test: `backend/tests/test_meal_plan_and_grocery.py`

**Interfaces (produces):**
- `type Group = { heading: string | null; items: GroceryItem[] }`
- `allLines(list: GroceryList): GroceryItem[]` - items and restock, A to Z by name.
- `walk(lines: GroceryItem[]): Group[]` - Produce, Meat, Dairy, numbered aisles in order, other departments A to Z, "Kroger gives no aisle" last.
- `tableOf(aisle: string): string | null` - "PRODUCE TABLE 6" gives "table 6".
- `counts(lines): { toBuy: number; have: number; total: number }`
- `coverage(pricing: GroceryPricing, lines: GroceryItem[]): string`
- `lineTotal(item): number | null`; `shelfPrice(price): { now: number; was: number | null }`
- `problem(item): { label: string; detail: string | null; fix: "product" | "recipe" } | null`

- [ ] **Step 1: Failing tests.**
  - `walk` on `AISLE 16, DAIRY, PRODUCE TABLE 3, "", AISLE 4, BAKERY, MEAT, PRODUCE` gives headings `Produce, Meat, Dairy, Aisle 4, Aisle 16, Bakery, Kroger gives no aisle`, both produce lines in the first.
  - `coverage`: "All 26 products priced"; "24 of 26 products priced, 1 with no match, 1 needs a look"; "1 product priced" for one line.
  - `problem`: unsized gives "Can't size", "1 head against a 1 ct product, priced as 1."; out of stock gives "Out of stock", "at this store today."; no match gives "No match"; the three recipe reasons give `fix: "recipe"`; none on a marked line.
  - `counts` on a fully marked list gives 0 to buy.
  - Backend: mark a staple have, start no new trip, `PUT /pantry/{id}` `in_stock: false`; the list has it `to_buy`. The same through `POST /pantry` with `in_stock: false`. Setting it in stock leaves other marks alone.
- [ ] **Step 2: Run, fail. Step 3: Implement. Step 4: Run, pass.**
- [ ] **Step 5: Commit** "Order the grocery list the way the store is walked" and, apart, "Clear a staple's old Have it mark when it goes out of stock".

### Task 2: The trip

**Files:** Create `frontend/src/useGroceryTrip.ts`; Test `frontend/src/useGroceryTrip.test.tsx`

**Interfaces (produces):** `useGroceryTrip(start, end)` returning `{ list, error, pricesPending, cheaper, canPrice, unsaved, saving, mark(item, status), saveUnsaved, needIt(item), newTrip, reload, signature, actionError }`.
The bodies move from `GroceryPage.tsx`; list, prices and cheaper each belong to the range they were asked for.

- [ ] **Step 1: Failing tests:** a list for week A never shows once the range is week B, whichever answers last; a mark the server refused survives a reload and is sent by `saveUnsaved`; `needIt` puts the staple out of stock and reloads.
- [ ] **Steps 2-4: fail, implement, pass. Step 5: Commit** "Pull the grocery trip out of the Grocery page".

### Task 3: The list

**Files:** Create `frontend/src/components/groceries/{ListHeader,GroceryGroups,GroceryLine,ChangeDates,Toast,styles}.tsx`; rewrite `frontend/src/pages/GroceryPage.tsx`; Modify `ProductPicker.tsx` (takes `intro`); Test `GroceryPage.test.tsx`, `GroceryPricing.test.tsx`

Rules:
- Wide header: "Groceries", "24 to buy, 22 marked Have it · for meals Dec 14 - 20 · Change dates", and By aisle / A to Z once a line has an aisle.
- Phone header: "17 left to buy · 29 of 46 lines marked Have it", a progress bar named "Marked Have it", and, when the list was sent for this week, "Sent to your Kroger cart Sun Dec 13. Shopping in store instead? Mark each line Have it as it goes in your basket."
- Group headings count "12 lines" wide and "6 left" on a phone. A to Z has no headings.
- Wide line: name and amount; "for X, Y" or "for X and 2 more", the rest opening in place; the problem; product image, description, size and shelf price, a struck-through old price; the line total, blank when marked; Have it.
- Phone line: image, name and amount, "product, size" cut short with the price after it never cut, the problem, Have it.
- The product opens `ProductPickerModal`. Fix goes there, or to the recipe line when the recipe is at fault. See other products goes there too.
- Have it is one toggle button named "Have it: carrots". Marking shows "Marked carrots Have it" with Undo, in a live region that is always there, above the tab bar on a phone.
- Notes, the pick mark and the $ mark stay beside what they are about.

- [ ] **Step 1: Failing tests** for each rule, old tests rewritten to the new names, none dropped without its behaviour covered elsewhere. Include marking a line, then letting the prices land: the mark is on that line.
- [ ] **Steps 2-4: fail, implement, pass. Step 5: Commit** "Put the grocery list first, in walk order, with a phone layout for the aisle".

### Task 4: The estimate, the cart and the rest

**Files:** Create `frontend/src/components/groceries/{EstimateCard,CartReview,CartOutcome,StaplesCard,CheaperDialog,ListTools}.tsx`; Modify `PasteToCart.tsx`, `CartStepper.tsx`; Test `GroceryCart.test.tsx`, `GroceryPaste.test.tsx`, `GroceryPricing.test.tsx`

Rules:
- Estimate card: "Estimate", the total, "$6.03 off with offers", `coverage` then " at <store>", Change store to `/settings`, Pickup / Delivery, Review and send to cart (the page's one primary button), "Last sent Sun Dec 13. Kroger's cart can't be read back, so the review shows everything that will be added."
  No total when nothing is priced or left to buy. Not connected: "Connect your account" in place of the send. Not configured: no cart part.
- The review keeps every behaviour of today's, and says "A list was last sent ... Sending again adds to that cart rather than replacing it."
- Staples card: "Staples in stock, set aside", the names, "Each has a Need it button if you run low.", Show N; open when there is nothing to buy.
- Tools: Find cheaper products (a store is set), Paste a list for the cart (connected), Start a new trip. A list of buttons above 1140px, the header's menu at and below it.

- [ ] **Step 1: Failing tests** for each rule, the old cart and paste tests kept on the new controls.
- [ ] **Steps 2-4: fail, implement, pass. Step 5: Commit** "Set the estimate, the cart and the list's tools beside the list".

### Task 5: The old styles

- [ ] Delete every Groceries rule in `styles.css` with no other user, add the stylesheet test that they are gone and a `GroceriesStyles.test.tsx` for sizes, no old class and no browser margins. Commit "Drop the old grocery styles".

### Task 6: Browser check, review, docs

- [ ] Run on a scratch database with the fake Kroger, seeded with this week's real aisles and names. Screenshot at 1280, 1141, 1140, 721, 720 and 390, light and dark: the board's case, no store, not connected, prices pending, all marked, nothing to buy, server down, long names.
- [ ] Use it: mark and undo, change dates, fix a product, review and send, paste, cheaper, new trip, Need it. No console errors, no sideways scroll.
- [ ] One fresh whole-branch review; fix what it finds. Update the spec with the decisions above. Gate, push once, PR, merge, watch it deploy, check it live.
