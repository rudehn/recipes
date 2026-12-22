# Rude Food redesign

## Intent

The owner had the UI critiqued, then approved a board of redesigned screens.
The board went through three adversarial reviews (flows, feasibility against the code, visual and accessibility) and was rebuilt from live data.
This work builds that board into the app.

The critique found the same few problems on most screens:
- The thing you came for is not first. Fixes sit below staples, the grocery list sits below the controls, and the plan's totals sit below the grid.
- Too many buttons have the same weight, so no screen has one obvious next step.
- Costs and coverage are scattered or missing where a choice is made, for example on the recipe cards.
- Phone screens are the desktop layout squeezed down, not laid out for a phone.

The board answers each screen with a layout, and the owner approved it as drawn.
The board is the reference: Design canvas "Rude Food: proposed redesigns", https://claude.ai/artifact/QsUKv1h4iizCwfTsMDZBEL.
Its build-note stickies are part of the design and are restated per screen below.

## How it relates to the design-system migration

The migration (`2026-12-13-design-system-migration-design.md`) moves each screen onto `@rudehn/tokens` and `@rudehn/ui`, one screen per release.
Phases 0 to 3 are merged: groundwork, shared controls, Settings, and Ingredients with the ingredient page.
The owner chose to fold the redesign into the remaining phases.
Each remaining screen is ported once, straight to the board's design, not ported like-for-like and then redesigned.
Ingredients was already ported like-for-like in Phase 3, so its redesign is a delta on top of that port.

So this work supersedes two of the migration spec's non-goals for the screens below:
- "No change to what any screen does" becomes: no feature is lost, but layouts, ordering, wording and a few small features change as the board shows.
- "Not redesigning layouts" becomes: each screen's layout is the board's.

The migration spec's other parts still hold: tokens only, no raw colour, `@rudehn/ui` components over local copies, preflight off until cleanup, Cook mode at comfortable density, the phone behaviours it pins, and its verification steps.
Its non-goals section gets a pointer to this doc in the first PR.

## Goals

- Every screen on the board matches the board, at the widths the board draws, built from tokens and `@rudehn/ui`.
- The data the board shows is real data: every number on the board has a source in the API, new where needed.
- No behaviour of today's app is lost unless this doc says so.
- The app stays shippable after every PR.

## Non-goals

- No new screens beyond Home.
- Screens the board does not draw (Recipe form, Recipe search's compare view, Settings) are ported like-for-like as the migration spec says, only picking up the new shell and shared patterns.
- No Swap meal action on Home (no endpoint, and the board dropped it).
- No sending to the Kroger cart from anywhere but the review on Groceries (ADR 4).
- No sale badges on recipe cards: `on_sale` reflects today's offers on stored picks only, which is too weak to badge.
- No theme switch, no density switch, no new fonts or icon set.

## Anti-goals

- A number without its coverage. Every cost keeps its "N of M priced" or equivalent next to it (ADR 6).
- Recipe text changed for display. Lines and steps render verbatim (ADR 10); highlighting and matching never rewrite them.
- A second grocery mark. Have it is the only mark; marked lines stay in place, dimmed, with undo (ADR 14).
- A suggestion tied to a named night. Suggestions fill the week's open nights (ADR 13); "Add to Sunday" on the phone plan only means "put this suggestion on the open night shown".
- Re-creating a design-system component locally, or raw values copied from the board's inline styles.
  The board was drawn with the design system's tokens; translate its values to tokens and Tailwind classes, never to literal pixels or hex.

## Constraints

- Everything in the migration spec's Constraints section.
- The phone breakpoints in `src/layout.ts` and their tests stay the source of truth for phone vs desktop.
- Touch control text stays at least 16px on coarse pointers.
- Domain words from `CONTEXT.md` in all user-facing text: staple (not pantry item), suggestion (not recommendation), label (not tag, on the plan), Have it.
- Backend changes are additive to existing responses where possible; the frontend and backend ship together in one image, so a field may change shape if both sides change in the same PR.
- Tests query roles and labels, not class names.
- The board's frames are 1280px wide on desktop and 390px on phone; the tablet cook frame is landscape.

## Approaches

1. **Fold the redesign into the remaining migration phases (chosen by the owner).**
   Each screen is ported once, straight to the board, one screen per PR, in the migration's order, with that screen's backend changes in the same PR.
   Trade-off: each PR is larger than a like-for-like port, but no screen is styled twice.
2. Finish the like-for-like migration first, then redesign screen by screen.
   Rejected: every screen would be rebuilt twice, and the second rebuild throws away most of the first.
3. One redesign branch for everything, released at once.
   Rejected: very large to review, drifts from main, and the app would not ship in between.

## The order of PRs

1. Ingredients and the ingredient page: the delta from the Phase 3 port to the board, plus "This week" on Needs a look (backend).
2. Recipes list (cards, filters, Add recipe menu) with recipe search ported like-for-like; per-card cost, Meal and time filters (backend).
3. Recipe detail, desktop and phone.
4. Recipe form, like-for-like port.
5. Groceries, desktop and phone, with the walk order.
6. Plan, desktop week and phone agenda.
7. Cook, phone and tablet, with In this step and Set a timer.
8. The app shell and Home: new nav, phone tab bar with More, Home at `/`.
9. Cleanup, as the migration spec says.

Home comes with the shell because it changes where the app opens and what the nav holds.
The app shell and Home went ahead of Groceries, Plan and Cook, by the owner's choice on 2026-12-18.
Those three sit on the new ground, the design system's page background, with their old controls until their own PRs.
Screen PRs that sit in the shell before PR 8 are drawn without the board's header; they must look right in today's shell and need no rework when the shell changes.

## The screens

Each screen below says what the board shows, where its data comes from, and what is new.
Where the board text and this doc differ, this doc wins; where neither says, the board's layout wins.

### Shell and nav (PR 8)

- Desktop header: the brand "Rude Food" with its pot mark, then Home, Plan, Recipes, Groceries, Ingredients.
  Settings moves out of the section list into a settings icon button at the right of the header (my call: the board draws five sections and no Settings; Settings must stay one tap away because labels are managed there).
- "Planner" is renamed "Plan" everywhere in the UI, and its route moves to `/plan` (owner's call).
  `/planner` redirects to `/plan`, keeping its query string, the way `/pantry` redirects to `/ingredients`, so bookmarks and links keep working.
  Every in-app link, test and doc mention moves to `/plan`.
- Phone tab bar: Home, Plan, Recipes, Groceries, More, with lucide icons instead of emoji.
  More opens a menu (design-system Menu) holding Ingredients and Settings.
  The More tab shows as current when the route is one of its items.
- `/` goes to Home instead of redirecting to `/recipes`.
- The page frame has 1120px of content, as the board's frames do; the Plan page stays wider for its Picks panel.
- The brand keeps the app's own colour pot rather than the board's line-drawn one.
- Cook mode stays outside the shell.

### Home (PR 8, new)

The board's "Home: tonight first".
- **Tonight**: today's date, the meal slot, and today's dinner from the plan (first dinner if several, my call), with its photo, time, servings, and cost a serving with coverage.
  There is no More button on Tonight (owner): Open the plan moves a meal to another night or takes it off, and PR 6 rebuilds the controls such a button would share.
  "Still to get for tonight": the lines on this week's grocery list used by tonight's recipe that are not marked Have it, worked out in the client from the grocery list and its uses.
  Actions: Start cooking (primary), View recipe, Open the list.
  With nothing planned tonight, the card says so and offers Open the plan (my call; the board draws only the planned case).
- **Groceries card**: count to buy for this week's range, the estimate with offers saved, the store, and the last-sent line ("Sent to your Kroger cart Sun Dec 13. Anything added since is not in the cart."). Only Open the list; no send button (ADR 4).
  The last-sent line speaks only of the grocery list, never of a pasted one, and only of a send no more than seven days before the week's Monday; a new trip clears it.
  This is the one backend change Home needs: the cart status gains `list_sent_at`.
- **This week**: seven days, Mon to Sun, today marked "tonight", each the day's dinner title linking to the recipe.
  Above 1140px they are photo cards, as the board draws them; at 1140px and below they are rows (owner).
  A night with more dinners shows the first and says "And 1 more".
  An open night says "Open night" and, when a suggestion is waiting, "1 suggestion waiting on the plan" with See it linking to the plan.
- **Staples out**: "Out at home, already on the list:" with the names of the staples the grocery list has to buy, read from the list itself, so one marked Have it is not named.
- **Needs a look**: the count, and how many are in this week's meals with their names and why, linking to Ingredients.
- A card with nothing to say (no store, nothing out, nothing to look at) is left out, not shown empty (my call).
- The board draws no phone Home, so its layout there is the owner's: one column, Tonight with its photo on top, then Groceries, This week and the notes.
- Home asks for its data again when it is looked at, if the last ask was over a minute ago, and every five minutes while it is open and visible.
  What is on screen stays up meanwhile, and a refresh that fails keeps the last answer without saying so.
- A plan that failed to load is reported once, in Tonight, and not again in the cards beside it.
  Try again, there or on the groceries card, asks again for everything on Home that failed.

### Ingredients (PR 1)

The board's "Ingredients: fixes first, staples compact".
Today's page has three views (Staples, All, Needs a look) in a toggle; the board makes it one page in this order:
- **Search ingredients** at the top, searching every ingredient.
  Browsing stays: "Show all N ingredients" at the foot of the page opens today's All list (every ingredient with its staple switch and note badge), so nothing the All view did is lost (my call).
- **Needs a look** with its count, By ingredient / By recipe (kept from today), and filter chips: All, No Kroger product, No nutrition food, each with a count.
  Only problems the service yields: `no_match`, `no_food`, and merges appear under Might be the same, not here. Merge-only problems stay out of the count, as today.
  Order: this week's meals first, then by how many recipes use it.
  "This week" badge on an ingredient used by a meal on this week's plan. This needs the plan joined in (new, backend): the attention response gains, per ingredient, whether it is used this week.
  Each row: name, one line saying what is wrong and what it breaks ("No nutrition food, so Burger Bowls has no calories"), the recipe count, and one action: Pick a food, Find a product, or Fix both.
  Six rows, then Show N more.
- **Might be the same** with its count and the explainer line; each pair with Merge and Not the same.
- **Staples**: the one-line explainer; "Out of stock, on the list" first with each item's In stock button; then "In stock" with its count, shown compact (names in columns), ten then Show all N; "New staple" with Add.
  "In stock" and "Out of stock" are the words, never Bought.
- The per-device view memory goes away with the views; the By ingredient / By recipe memory stays.

### One ingredient (PR 1)

The board's "One ingredient: every control in reach" and "One ingredient that needs a fix".
- Header: back to Ingredients (or to Needs a look when that is where you came from), the name, "Also called ..." for merges with Unmerge.
- **Staple state** first when it is a staple: "Staple, out of stock, on the grocery list" with the In stock toggle.
- **Used in N recipes** with Re-read all N lines, and each recipe's line verbatim with Edit line.
- **Priced as**: the product, size, price and offer price, who picked it, with Change product, Don't price this, Back to automatic.
- **Counted as**: the food, source, kcal per 100 g, whether it is the default, with Change food and It doesn't count.
- **Note** with its explainer and Add a note.
- At the foot: Same as another ingredient… and Stop keeping it as a staple.
- **The fix state**, when the ingredient has a problem: the problem is the page's first card.
  For no Kroger product: the store has nothing by that name, a search field in your own words, results from the app's own product search with size, price, aisle and Use this, then "Or:" Same as <likely ingredient> and Don't price this.
  The used-in and counted-as cards follow.
  For no nutrition food, the same pattern with the food search (my call: the board draws only the product case).
- Every control today's page has stays reachable.

### Recipes (PR 2)

The board's "Recipes: cards that help you choose" and "Add recipe menu open".
- Header: Recipes with the count, and Add recipe as the page's one primary button.
  Add recipe opens a menu: Paste a link (first), Search the web, Paste text, Start blank, each with a one-line description.
- The search box as today (Combobox rebuild from the migration), Sort (Recently added, A to Z, Recently cooked, Biggest sale).
- Filter chips: Dinner, 30 min or less, On sale today, Tags. Below them the result count ("40 dinners").
- **Cards**: photo, title clamped to three lines, time, servings, and cost a serving with coverage when not fully priced ("$1.24 a serving, 7 of 8 priced").
  "On the plan · Tue" badge for a recipe on this week's plan, "Suggested" for a recipe that is an open suggestion this week.
- **New backend**:
  - Cost a serving with its coverage on each summary, computed like `sale_percentages` from stored picks, prompt or absent; absent says nothing, not zero.
  - A `meal` filter on the list (Dinner chip), using the recipe's meals, not tags.
  - A time filter (`max_minutes`, prep plus cook; recipes with no time are left out when it is on, my call).
- The plan and suggestion badges come from this week's plan and picks; whether the list response carries them or the page joins them is the builder's call.
- Recipe search (compare a dozen versions) is ported like-for-like.

### Recipe detail (PR 3)

The board's "Recipe detail" and "Recipe detail on a phone, whole scroll".
- Title, "Prep 10 min · cook 10 min · serves 6 · from <source>", and "On the plan, Tue Dec 15, tonight" when planned.
- Actions: Start cooking (primary), Add to plan, Edit. Delete and Duplicate move into a More menu.
  Add to plan (new) opens a small chooser: this week's days and next week's, and the meal slot, dinner by default.
  It puts a one-off meal straight on the plan at the recipe's servings; the header then reads "On the plan, Thu" (or the nearest planned day).
  On the phone, Start cooking is full width and first, Edit becomes an icon button.
- **Cost card**: cost a serving, total for N, coverage naming what is not priced, at the store.
- **Per serving**: kcal, protein, fat, carbs, sodium, and what is not counted and why. Breakdown opens today's detail.
- **Ingredients** with the Serves stepper; each line verbatim with its amount in its own column (no wrapping), and a muted per-line cost or "Not priced".
  On the phone the per-line cost sits under each name.
- **Steps** numbered, verbatim. Tags at the foot.
- The photo is shown at a size its file supports; a small file is not stretched blurry (my call: cap the rendered size by the image's natural width).

### Recipe form (PR 4)

Not on the board; ported like-for-like with TagInput replaced by Combobox, as the migration spec says.

### Groceries (PR 5)

The board's "Groceries: the list first" and "Groceries on a phone, later in the store".
- Header: Groceries, "24 to buy, 22 marked Have it", "for meals Dec 14 - 20" with Change dates.
- By aisle / A to Z.
- **Desktop** two columns: the list on the left, the estimate and cart on the right.
- **The list** in aisle groups, each with a heading and line count.
  Each line: Kroger product image (kept, as today), name, amount (never wrapping), which recipes it is for, the product with size and price, the line total, and Have it.
  Problems inline under the line: "Can't size" with why and Fix, "Out of stock at this store today" with See other products.
  Sale prices show the old price struck through.
  Have it dims the line's text and image but not its button, keeps it in place, and shows a toast with Undo.
- **Walk order** (new, approved on the board): Produce, Meat, Dairy, then numbered aisles in order, then other departments; "Produce table N" folds into Produce.
  "Kroger gives no aisle" last. Before prices load there are no aisles, so the list shows A to Z.
- **Estimate card**: the total, offers saved, coverage ("All 26 products priced at <store>"), Change store, Pickup / Delivery, Review and send to cart, and the last-sent line explaining the cart cannot be read back.
- **Staples set aside**: the names in a line, "Each has a Need it button if you run low", Show N.
- **Less-used actions** in a menu: Find cheaper products, Paste a list for the cart, Start a new trip (clears Have it).
- **Phone**: "N left to buy", "M of T lines marked Have it" with a progress bar of Have it marks only (the cart cannot be read, ADR 4), the last-sent line with the in-store hint.
  Groups say "N left". Lines are compact: name, amount, product and size on one line, price, Have it.
  The menu holds Review and send to cart, A to Z, Change dates, cheaper products, paste a list, start a new trip.

Settled while building (my calls, 2026-12-18):
- At 1140px and below the estimate and the staples stack under the list, and the tools move into the header's menu with Review and send to cart among them.
- Delivery is the default, though the board draws Pickup pressed: it is how this household orders.
- The cart review, the pasted list and the cheaper products each open in a dialog.
  The review keeps to the dates it was opened for, and names them.
  What a send did stays on the page, above the list, until Done.
- Staples to restock are in the list in aisle order, saying "Staple, out of stock" where other lines name recipes.
- Start a new trip asks first, since it clears every mark and the record of what was sent.
- By aisle is the default; a choice of A to Z is remembered on the device.
- A line's product opens the same dialog as elsewhere.
  It says which recipes the line is for, what is wrong with it, and whether the product was the shopper's own choice, which the list no longer marks with an (!).
- The review waits for a mark still being saved before it works out the order.
  A mark the server refused is tried again first, and while one is still not saved nothing can be sent.
- New dates take effect on Done.
- The estimate is left out when nothing is priced or nothing is left to buy.

### Plan (PR 6)

The board's "Plan: dinner-first week" and "Plan on a phone".
- Header: Plan, Today, the week range with previous and next.
  The totals together: "est. $67.59 to cook, 69 of 72 lines priced" and "$89.53 to shop, in whole packages", then Grocery list (ADR 6).
- Find a recipe to add (the picks search as today).
- **Suggestion card** for the week's open nights: "Suggestion for N open nights", the recipe, its estimate, why (shared ingredient, offers), Add to plan, Another (ADR 13).
  The card shows one suggestion at a time; Another turns it down and shows the next (`POST /picks/{id}/turn-down`).
  Add to plan with one open night puts it on that night.
  With several open nights it starts the existing press-then-day placing, with the open nights highlighted, so a suggestion is never tied to a night by the app (ADR 13).
  The phone agenda and Home pair each open night shown with the next waiting suggestion in order; that pairing is presentation only, and "Add to <day>" places the suggestion on the night it is shown on.
- **This week's picks** with the count planned and Suggest a different week.
- **Dinner / All meals** toggle, remembered per device. Dinner shows one row per day; All meals shows all four slots (breakfast, lunch, dinner, snack) on every day, as the app does now.
  When Dinner is on and nothing else is planned, a line says so ("Breakfast, lunch and snacks: nothing planned this week").
- Labels filter as today.
- **The week**: seven day columns with the date, today marked, the day's cost, and a "+" marking a day whose lines are not all priced. Each meal card: title, Serves N, its menu.
  Each meal's menu holds servings, move, copy, repeat, label, remove. Drag and press-then-day placing stay.
- **Phone**: an agenda opened at today, earlier days folded to one line each.
  Each day: day and date, the meal, Serves N, cost with the "+".
  An open night carries the suggestion: "Suggested for the open night", the recipe, estimate, why, then Add to <day>, Another, Pick myself.

Settled while building (my calls, 2026-12-19):
- The panel never folds away.
  Without a column of meal names the seven days fit beside it from 1141px, and it stays beside the agenda on a tablet.
- A meal's menu is one set of controls: a popover beside the meal, and the sheet on a phone.
  Servings and labels change there, and a card says only "Serves N".
  A repeated meal's changes are asked about once, as the controls close.
- Add another, for a night with two dinners, is in those controls.
- This week's picks is folded, and open while a pick of the owner's still waits for a day.
  A waiting suggestion is not in that list; the card shows it.
- Another fills the same place, so on a phone only that night changes.
- The Dinner view counts other meals it leaves out ("Breakfast, lunch and snacks: 2 planned this week").
  Moving a meal to one of them shows all meals for that visit, and leaves the remembered choice alone.
- Photos are on dinners only.
- Labels are behind a Labels button, which names the label chosen; it appears once a label exists.
  On a phone the button is an icon, and a line under it names the label.
- An earlier day whose meals the view or the labels leave out says "2 meals not shown".
- While a repeated meal has changes, the press that closes its controls does nothing else on the page, so its question is always asked.
- Earlier days fold only in the week that holds today, and the phone no longer scrolls to today by itself.
- On a phone, Today appears when another week is shown, and the picks open from a row under the week.
- An open night on a phone with no suggestion offers Suggest dinners, once, and Add dinner.
- The store's name is no longer beside the totals; it is in Settings.

### Cook (PR 7)

The board's "Cook on a phone" and "Cook on a tablet, timer running".
Comfortable density on every device, as the migration says.
- Top bar: Exit, the full title on up to two lines, and a sun icon saying the screen stays on (wake lock).
- **Phone**: Steps / Ingredients tabs, the ingredients tab showing "N of M ready".
  "Step 2 of 4", the step text verbatim in large type, then **In this step**: the recipe's ingredient lines named in the step text, with their amounts.
  Back and Next step are 56px tall, for wet hands.
- **Tablet** (landscape, wide enough for both): ingredients checklist on the left with "N of M ready" and servings; the step on the right with In this step, timers and Back / Next.
  Checked lines dim but stay readable, no strikethrough. The quantity column is wide enough that amounts never wrap.
- **In this step** (new): matched on the client by the ingredient's name (and its merged names) appearing in the step text; the text itself is never changed (ADR 10).
- **Set a timer** (new): for a step that gives no time, a control to start a timer by hand, with the hint "Timers start from a time in the text, like 12 minutes." Timers from a time in the text work as today.
- Running timers show label, total and remaining, and +1 min. Several can run; they survive a reload, as today.
- Finish still only clears progress.

Settled while building (my calls, 2026-12-21):
- Both columns show from 961px; below that, a tablet held upright has the phone's Steps and Ingredients tabs, since beside each other the names wrapped a word to a line.
- In this step finds a line by its whole key in the step's words, or, for a key of two words or more, by its last word when that is four letters or longer: "your turkey" finds the ground turkey, "oil" alone finds nothing.
  A chip names the line without what is in brackets or after a comma; the checklist keeps the full line.
- Set a timer shows only for a step whose text gives no time, and opens a minutes stepper (1 to 180, starting at 5) with Start; its timer reads "Step N · M min".
- On a phone the wake mark is the sun alone, named for a screen reader; on a tablet it says "Screen stays on" or "Screen may sleep".
- The board's progress segments stay buttons to each step.
- An unknown address shows a "Nothing here" page in the shell, and the Styleguide page is gone.

## Verification

Everything in the migration spec's verification section, plus:
- Each screen is checked in a real browser against its board frame, at the board's widths (1280 desktop, 390 phone, landscape tablet for Cook) and at the layout breakpoints, in light and dark.
  The owner wants pixel care: alignment, spacing, wrapping, truncation and contrast are fixed before the PR, not after.
- Each screen is checked with live-shaped data (long titles, unpriced lines, no store, nothing planned, empty lists), not only the board's happy case.
- New backend fields have API tests; new client logic (walk order, In this step matching, Home's still-to-get) has unit tests.
- Pricing paths are exercised end to end with the fake Kroger (`e2e-with-fake-kroger`).

## Decided by the owner

- Build the board as approved, including its two later rounds (phone Plan, phone Recipe detail, Cook phone and tablet).
- Keep the Kroger product images on the grocery list.
- Fold the redesign into the remaining migration phases, one screen per PR, backend changes in that screen's PR.
- Phase 3 (Ingredients like-for-like) was finished and merged first; Ingredients' redesign is a delta on top.
- "Planner" becomes "Plan", and its route `/plan`, with `/planner` redirecting.
- The app shell and Home go ahead of Groceries, Plan and Cook (2026-12-18).
- Home's This week is photo cards above 1140px and rows at 1140px and below.
- Tonight has no More button; Open the plan does what it would.
- The page background becomes the design system's now, everywhere, so Groceries, Plan and Cook sit on it with their old controls until their own PRs.
- Recipe 55's 2 tbsp brown sugar is correct; the board's note calling it a bug was wrong.

## Calls made by the designer (open to correction)

- Settings becomes a header icon on desktop and a More item on the phone.
- Ingredients' All view becomes search plus a "Show all N ingredients" list at the foot.
- With several dinners tonight, Home shows the first.
- Cards with nothing to say are left out of Home.
- The no-food fix state mirrors the drawn no-product one.
- The time filter leaves out recipes with no time.
- Photos are not rendered larger than their file.

## Open questions

None left. The builder check raised four; the owner answered two, the designer settled two:
- Suggestion placing on the Plan (owner): one open night places directly, several start press-then-day placing; one suggestion shown at a time.
- Add to plan on Recipe detail (owner): a day and meal chooser for this week and next, dinner by default, adding a one-off meal.
- Ingredients' All view (designer): kept as "Show all N ingredients".
- All meals on the Plan (designer): four slots on every day.

## Left to the builder

- Exact Tailwind classes per screen, within the tokens, matching the board.
- Endpoint and field shapes for the new data, within the constraints above.
- Whether plan and suggestion badges on recipe cards come from the list response or a client join.
- How Home's still-to-get is computed (client join or a small endpoint).
- Component boundaries and file layout.
