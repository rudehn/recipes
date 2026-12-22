# Sends cover meals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Nothing is left out of a Kroger order because of an old send, and nothing already sent still reads as "to buy".

**Architecture:** A pure module, `services/coverage.py`, decides from stored sends and the plan what each grocery line still needs. The list, its prices, the cart review and the send all read that one answer. The frontend shows it as a third status, `sent`.

**Tech Stack:** FastAPI, SQLAlchemy async, Alembic, React 18, `@rudehn/ui`, Vitest, pytest.

**Spec:** `docs/adr/0015-a-send-covers-meals-not-a-trip.md`

## Global Constraints

- Plain dash only, never an em dash, in code, copy and commits. One sentence per line in long Markdown.
- Commit subjects are plain sentences, no prefix, no Co-Authored-By line. Never push. Never run a formatter.
- Never commit a local path. Never touch `backend/data/recipes.db` or the live server.
- The list endpoint makes no Kroger call (ADR 7).
- User text says "Sent to Kroger", never "in your cart" or "received".
- Migrations run on Postgres and sqlite; `tests/test_migrations.py` must pass.
- New UI uses `@rudehn/ui` parts and token classes; works at 390 px and 1440 px, light and dark, with 44 px touch targets on a phone.
- Docstrings and comments keep the codebase's voice: why, not what. Remove text that still describes trips.

## Review Focus

- Shopping on Friday for next week while this weekend is uncooked: neither list changes the other.
- A list whose range crosses a Monday: nothing is ordered twice from either week's list afterwards.
- An out-of-stock staple sent once: not on next week's list, and back on it when it runs out again.
- A timed-out send: its lines are held, and neither answer to "did these arrive?" orders twice or loses a line.
- Two sends at once: the second sends nothing the first did.

---

### Task 1: Marks belong to days

**Files:** `backend/app/models.py`, new Alembic revision, `routes/grocery.py`, `routes/pantry.py`, `services/grocery.py`, `services/merges.py`, `schemas.py`, tests.

- Replace `GroceryCheck` with `GroceryMarkRow` (`grocery_marks`: `id`, `key` indexed, `status`, `start`, `end`, `updated_at`). No uniqueness: duplicates are harmless.
- `GroceryMark` gains required `start: date`, `end: date` (422 when end < start). `have` inserts unless a mark for the key already contains the range. `to_buy` deletes every mark for the key that overlaps the range. The staple's `in_stock` flips as today.
- `build_grocery_list` reads marks overlapping its range. `_forget_mark` deletes every mark for the key. A merge re-keys every row.
- `POST /grocery-list/new-trip` is removed.
- Migration: let D be the date of the newest `cart_sent_lines.sent_at`. Marks updated before D are dropped; the rest get the range of the shopped week W (below). With no sends, all are dropped.
- W: the Monday to Sunday week containing D, or the following week when D is a Friday, Saturday or Sunday.

Tests: a mark on Fri-Sun does not reach Mon-Sun after it; a mark on Mon-Sun shows on Wed-Sun of that week and unmarking there clears it; a range crossing Monday reaches both weeks; a staple set out of stock loses all its marks; a merge moves every mark; the migration drops and keeps as above on a Sunday D and a Wednesday D.

### Task 2: Coverage

**Files:** create `backend/app/services/coverage.py`, `backend/tests/test_coverage.py`; modify `models.py`, new Alembic revision, `services/plan.py`, `services/repeats.py`, `services/grocery.py`, `schemas.py`, `services/merges.py`.

Tables:
- `cart_sends`: `id` String(36) PK, `start`, `end`, `modality`, `state` (`pending` | `sent`), `sent_at`, `result` Text null.
- `cart_sent_lines` (rebuilt): `id` int PK, `send_id` FK cascade, `key` indexed, `upc`, `description`, `quantity`, `received` bool default true, `restocked` bool default false, `spare_dimension` String null, `spare_base` Float null.
- `cart_sent_uses`: `id` PK, `line_id` FK cascade, `meal_key` String(40), `plan_date`, `recipe_id` int (no FK), `unit` null, `quantity` null.

`PlannedMeal.cover_key`: `e<id>` for a one-off; `r<origin repeat id>-<date>` for a repeat's day, whether or not it has a linked row. `move_day` and `_keep_as_one_off` re-key sent uses from the repeat's day to the entry's `e<id>`.

`GroceryRecipeUse` gains `plan_date` and `meal_key`.

`coverage.py` is pure functions over dataclasses; `grocery.py` loads the rows. Rules, per ingredient key, over lines with `received`:
1. A sent use covers the planned use with its `meal_key`, up to the amount sent in the same unit. An unmeasured sent use covers it whole; so does a changed unit.
2. A sent use whose meal no longer exists covers the nearest uncovered planned use of the same recipe within 7 days, once.
3. What remains is less the spare of sent lines having a use (or orphaned use) in the same Monday-Sunday week as the remaining use. Spare is compared only in the same dimension as `pricing.needed` of the remainder. A sent use left orphaned after rule 2, when measured, adds its amount to its line's spare.
4. A sent line with no uses covers the key on every list overlapping its send's range.
5. An out-of-stock staple is never covered. An in-stock staple with any covering sent line is `sent`.

`GroceryStatus` becomes `"to_buy" | "have" | "sent"`; `have` wins over `sent`. `GroceryItem` gains `sent: SentInfo | null` (`line_ids`, `description`, `quantity` total, `sent_at` latest, `uncertain` bool) and `still: list[str]`, the amounts left when partly covered, else empty. The remaining `Measure` and uses travel on the item, excluded from output. `GroceryMark.status` stays `to_buy | have`. `GroceryList` gains `sent_at: datetime | null`, the latest among its lines. A sent staple stays in `items` or `pantry_restock` as a marked one does.

Migration: only lines sent on day D are kept, as one send with range W, no uses, null spare. A staple whose name lowercased equals a kept key is set in stock.

Tests: each rule by name; Review Focus 1 to 3; sent chicken for Monday does not cover chicken for next Monday; 3 lb sent for 1 lb covers a need of 2.5 lb that week and not next week; servings doubled leaves half; an unmeasured extra meal leaves the line to buy at one; a repeat's day covered, then moved, stays covered; a repeat changed "from this day on" stays covered; deleted and replanned within 7 days covered, after 8 not.

### Task 3: Sending

**Files:** `services/kroger/{cart,client,pricing,products,units}.py`, `routes/cart.py`, `schemas.py`, tests.

- `pricing.to_buy` keeps only `to_buy` lines. One helper, `pricing.to_cover(line, ingredient)`, answers what a line still needs; the estimate, `/cheaper` and the cart all use it.
- `CartRequest` gains `send_id: UUID` (required) and `skip: list[str]`. `resend` stays: a resent line orders for its whole need.
- `add` runs under one `asyncio.Lock`: plan, store the send `pending` with its lines and uses and restock its staples, commit, PUT, set `sent`, store the result.
- `client.put` raises `KrogerUncertain(KrogerError)` for a read or write timeout, a dropped connection, or a 5xx; a refused connection, a connect timeout or a 4xx stays `KrogerError`.
- Definite failure: delete the send, undo its restocks, 502 as today. Uncertain: leave it `pending` and answer 200.
- `CartResult` gains `outcome: "sent" | "nothing" | "uncertain"`, `send_id`, `sent: list[SentLine]` on every path, including nothing sent. A repeated `send_id` returns the stored result, or `uncertain` while pending, and never PUTs.
- `POST /api/cart/sends/{id}/arrived {arrived: bool}`: true makes it `sent`; false deletes it and undoes its restocks. 404 when unknown.
- `POST /api/cart/lines/received {ids, received}`: sets it; a line that restocked a staple moves that staple's `in_stock` with it.
- `CartStatus.uncertain: list[{id, sent_at, names}]`; `list_sent_at` is removed.
- `Product.pickup` and `Product.delivery`: `bool | None` from `items[0].fulfillment.curbside` and `.delivery`. `CartLine` and `PastedLine` gain `unavailable: list[Modality]`, modes known to be false. A warning only: the line still goes.
- `parse_size` reads "net wt 16 oz (1 lb)": the prefix is dropped, and a bracketed second reading is accepted when it agrees within 2 percent. A stalk against "1 ct" stays unsized.

Tests: Review Focus 4 and 5 (concurrent requests through the API); failure undoes a restock; repeated `send_id` PUTs once; `skip`; result names sent lines when nothing goes; unavailable modes; the size.

### Task 4: Groceries page

**Files:** `frontend/src/api.ts`, `useGroceryTrip.ts` (renamed `useGroceryList.ts`), `groceries.ts`, `pages/GroceryPage.tsx`, `components/groceries/*`, `components/PasteToCart.tsx`, new `groceryDates.ts`, tests.

- `groceryDates.ts`: `listRange(monday, today)` is Monday to Sunday, starting today when today falls in that week. `openingWeek(today, thisWeekList)` answers next week only from Friday to Sunday, when this week has no `to_buy` line with uses and next week has meals.
- With no dates in the URL the page settles them once, by `replace`. Marks send the list's dates.
- Header: a "This week / Next week" `ToggleGroup` with each week's to-buy count; neither pressed on custom dates; "Change dates" stays.
- Groups: aisles hold `to_buy` lines and lines marked in this visit. Below, folded: "Sent to Kroger (n)", then "Have it (n)" with lines already marked when the list first loaded.
- A sent line reads "Sent Sun Dec 20" with a button "I didn't get this", with an Undo toast. A partly covered line reads "1 sent Sun Dec 20, still ½ lb".
- Counts and progress: `to_buy` left, of all; sent and have both count as done. The phone's "mark each line Have it" banner goes, as does NewTripDialog.
- An uncertain send shows an Alert above the list: "Kroger did not answer when 14 items were sent Sun Dec 20. Check your Kroger cart: did they arrive?" with "They arrived" and "They did not".
- Phone: a button fixed above the tab bar, "Review and send 14", shown when there is something to send and the cart is connected; the page keeps room for it.
- CartReview: each line has "Leave out" / "Put back"; sent lines sit folded under "Already sent for these meals (n)"; a line unavailable in the chosen mode says "Kroger may not offer this for delivery"; `send_id` is made once per opened review.
- CartOutcome: uncertain has its own message; sent lines are named in one line, "Already sent, so not added again: ...".
- Headings: Vegetables and Fruit join Produce; "Front-other" and "Rolling fixtures" become "Other displays".

### Task 5: Home and Plan

**Files:** `home.ts`, `pages/HomePage.tsx`, `components/home/*`, `components/planner/PlanHeader.tsx` and the plan's shop figure, tests.

- Home's list is `listRange(this Monday, today)`. "Still to get for tonight" names `to_buy` lines only, and adds "Sent to Kroger Sun Dec 20: ..." for sent ones.
- GroceriesCard: this week's to-buy count; "Everything has been sent to Kroger" when none is left and some were sent; one line "Next week: 12 to buy" linking to that list, when next week has meals. The Tonight card and the strip never leave this week.
- The plan's Grocery list link and "to shop" figure use `listRange`. The figure reads "left to shop".
- `sentForWeek` goes.

### Task 6: Prove it

- CONTEXT.md gains **Send**, **Covered**, **Uncertain send**; ADR 4, 5 and 14 point at 15; README if it mentions trips.
- End to end with a fake Kroger: reproduce the Oct 18 case on `main` first, then show it fixed; every Review Focus line; a timeout; screenshots at 390 and 1440, light and dark.
- Full backend and frontend suites, both linters, the build.
