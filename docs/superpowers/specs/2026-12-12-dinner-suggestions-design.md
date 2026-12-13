# Dinner suggestions: plan a week of dinners that go together

## Intent

Nate wants Mise to suggest a whole week of dinners at once.
The week should avoid what the household had recently, lean on what Kroger has on sale, stay cheap overall, and share fresh ingredients across nights so a bag of limes or a bunch of green onions is used up rather than thrown out.
Suggestions land in the week's Picks tray, the shortlist the Planner already has, and Nate places them on days himself.

A throwaway spike against the live box (Dec 12, 2026; 29 priced dinners, real prices and history) showed the point of planning the week together.
Choosing each night on its own threw out about $17.60 of perishables and bought $105 of groceries.
Choosing the week as a whole threw out about $4.80 and bought $90.

## Goals

- One press fills the Picks tray with dinners for the nights of a week that have none.
- Dinners already on the plan for that week, and picks Nate added himself, stay put and are planned around: they count for shared ingredients, variety and cost.
- "Suggest a different week" replaces only the suggestions not yet placed, and offers a different set.
- Each suggestion says briefly why it was chosen and what it costs.
- Suggesting never searches Kroger.

## Non-goals

- Breakfast, lunch and snacks.
  Dinner only for now; the others follow different rules (people repeat the same few) and are a later project.
- Per-person suggestions or labels.
- A healthy filter.
  Every recipe in the box is fair game.
- Showing waste.
  No dollars thrown out, no leftover list, no perishable flag on the Ingredients page.
  Sharing ingredients is how the engine chooses, not something it reports.
- Learning from behaviour, ratings or favorites.
  Favorites were offered and are not needed for this.
- Writing to the plan.
  Suggestions are picks; only Nate places them.
- Price history.
  Kroger's terms forbid keeping it (ADR 6), so "on sale" means today's offer against today's regular price.

## Anti-goals

- A suggestion that is already on the plan that week, or was just turned down.
- Three chicken nights in a row because chicken was cheapest.
- A press that takes long enough to wonder whether it worked.
- Reasons that are not true of the week as it now stands.

## Approaches considered

1. **Score whole weeks and improve by swapping one night at a time (chosen).**
   A week gets one score; the engine starts from random weeks and keeps any single-night swap that improves it, then keeps the best of several starts.
   Fast at this size, reasons fall straight out of the score's terms, and a different random start is "a different week" for free.
   It finds a very good week rather than a proven best one, which nobody would notice.
2. **An optimization solver** (OR-Tools or similar) finds the proven best week.
   A heavy dependency, awkward to ask for "a different but still good week", and reasons would have to be derived separately.
3. **Rank recipes one by one with a sharing bonus.**
   Simplest, but it plans night by night, which is what the spike showed wastes about three and a half times as much.

Nate chose 1.

## How it behaves

### The tray

The Picks panel (and the phone's picks sheet) gains a **Suggest dinners** button for the week on screen.
It adds one suggestion for each open night (defined below), as picks marked as suggested.
A suggested pick looks like any pick and is placed the same way (press then press a cell, or drag), and shows the days it is on once placed.
Beneath its title it shows its estimated cost and up to three short reasons, for example:

- "green onion, also in Beef Ramen" (sharing)
- "ground beef 15% off" (sale)
- "last had 8 weeks ago" or "not planned before" (freshness)

Once suggestions exist the button reads **Suggest a different week**.
When there are no open nights it is disabled and says why ("Every night has a dinner").

The ✕ on a suggestion turns it down for that week: it is removed, the next best recipe for the remaining week takes its place, and the turned-down recipe is not suggested again for that week.
The ✕ on a hand-added pick removes it, as today.

The tray is left alone between presses; reading it never changes it.
If Nate plans a night by hand after suggesting, the tray may briefly hold more open suggestions than open nights; the next press recounts and suggests for the open nights only.
So ✕ on an open suggestion brings a replacement only while open nights outnumber the open suggestions left after the removal; otherwise it just removes it.
✕ on a placed suggestion removes the pick only, as for a hand pick: its plan entries are untouched, nothing replaces it, and it is not recorded as turned down.

### Fixed and open

For a week, the **fixed** dinners are:

- every meal in the dinner slot on the plan in that week, one-off or repeat, at its planned servings, whatever recipe it is;
- every pick Nate added himself that is not on the plan anywhere that week and is marked for Dinner, at its own servings.

A hand pick of a recipe not marked for Dinner (a side, a breakfast) is not a dinner: it neither fills a night nor enters the score.
A pick placed in another slot (a suggestion put at lunch, say) is not a dinner either; it is simply placed.
Meals in other slots are not part of the score.

A suggestion not on the plan anywhere that week is **open** to replacement; once on the plan in any slot it is placed and stays.

The **open nights** are the days of the week with no dinner on the plan, minus one for each unplaced hand pick counted as fixed above (each stands for a night).
For the current week only today and later days count; for a past week the button is not offered.
"Today" is the owner's, sent by the page, as the Recipes page's "cooked" sort already does (the server may be on UTC).

**Suggest a different week** deletes the open suggestions, then suggests for the open nights again with every fixed dinner in the calculation.
It avoids the recipes just replaced where the box allows, so the new set differs; recipes turned down with ✕ are never offered again that week.

### Which recipes are candidates

Any recipe marked for **Dinner** (see "A recipe's meals" below) and not already fixed in that week.
A recipe with no meals marked is never suggested.
A recipe planned within 14 days either side of the week (outside it) is not excluded but is scored down hard (see freshness), so it only appears when nothing else is left.

## A recipe's meals

Nate chose a dedicated field over reusing search tags.
The `dinner` tag exists but is free text, on only 18 of about 40 dinners, and one deleted or mistyped tag would silently drop a recipe from suggestions; the planner depends on meals the way it depends on servings, so they are data, not a tag.

- Each recipe carries a set of **meals**: any of Breakfast, Lunch, Dinner, Snack, the Planner's four slots.
  A recipe can have several (a soup for lunch and dinner) or none.
- Stored apart from tags (a table of recipe and meal, like `recipe_tags`), returned on the recipe and its summary, and written with the recipe.
- The recipe form has a Meals row of four checkboxes; the recipe page shows the marked meals near its servings and times.
- Tags are left exactly as they are: they still drive search.
- The migration fills meals from existing tags: `breakfast` gives Breakfast; `dinner` and `main course` give Dinner; `lunch` gives Lunch; `snack` gives Snack.
- The importer fills meals the same way from the source's `recipeCategory` (Dinner, Main Course, Main Dish, Entree give Dinner; Breakfast and Brunch give Breakfast; Lunch gives Lunch; Snack and Appetizer give Snack), alongside the tags it already makes from it.
  The form shows them before saving, so Nate can correct them.
- The find-recipes skill's `save` sets meals the same way.
- After deploy, the recipes left with no meal are listed for Nate with a proposed meal for each, and set through the API once he confirms.

Not in this project: filtering the Recipes page by meal, and ordering the Planner's "+ Add" picker by the slot it was opened from.
Both are natural follow-ups.

## The score

The engine minimises one number for the whole week: fixed dinners plus the candidates filling the open nights.
All terms are in dollars so they trade off directly.
Constants are starting values from the spike and are expected to be tuned by eye.

**Cost of what is cooked.**
For each ingredient line, its share of the package times the package's current price (sale price where there is one), using the same `units.Fit` costing as the recipe page (ADR 6).
Fixed dinners count at their planned servings; candidates at the recipe's own servings.
Ingredients that are in-stock staples cost nothing and take no part in sharing.
A whole-package line counts as a share of one.

**Thrown-out perishables, weighted 1.5.**
For each perishable ingredient, the shares across the week are added up, rounded up to whole packages, and the unused part of the last package is valued at its price.
Non-perishable leftovers (a bag of rice, a bottle of soy sauce) cost nothing: they keep.
Whether an ingredient is perishable is a built-in guess from its key: fresh produce, herbs, fresh meat and fish, dairy and similar match; anything that reads as juice, broth, stock, powder, sauce, dried, paste or canned does not.
This guess is internal and never shown; a wrong guess only makes a week slightly less clever.

**Freshness, a bonus of up to $4 per candidate.**
Scaled by weeks since the recipe was last planned, reaching the full bonus at 8 weeks or never planned.
A recipe planned within 14 days either side of the week is a penalty of $8 instead.
Fixed dinners take no freshness term: they are chosen.

**Variety.**
$6 for each dinner past the second with the same main protein, and $4 for each past the second of the same cuisine.
Main protein is read from the title, then from ingredient keys (salmon, shrimp, fish, turkey, beef, pork, chicken, tofu, lentil, else vegetarian), ignoring broths and stocks.
Cuisine is the recipe's first cuisine tag (thai, greek, japanese, korean, chinese, mexican, indian, american), with asian as the last resort and none otherwise.

**Recipes that cannot be priced.**
A recipe with under 80 percent of its lines priced (the ADR 6 coverage rule) is charged the median cost of the priced candidates, so it neither wins nor loses on price and competes on freshness and variety.
When pricing is off or Kroger is unreachable, every recipe is in that position and the engine still suggests, on freshness and variety alone.

**Search.**
Start from a random fill of the open nights, apply single-night swaps from the candidates while any improves the score, repeat from several random starts, keep the best.
The random source is seedable, so tests are deterministic.
Target: a response under one second for a box of 200 recipes.

## Reasons

Computed for each suggestion against the week as it stands when the tray is read, so they stay true as dinners are placed, moved or removed.
In order of preference, at most three:

1. Sharing: a perishable it uses that another dinner in the week also uses, where together they leave less than half a package over.
   Names the other dinner briefly (its title without parentheses and leading words like "Easy" or "Slow Cooker").
2. Sale: its biggest ingredient discount of at least 8 percent.
3. Freshness: "last had N weeks ago" or "not planned before".

The cost shown is the recipe's estimated cost at its own servings, only when it is at least 80 percent priced, worded like the recipe page's estimate.

## Storage

- `plan_picks` gains a `suggested` flag.
  A hand-added pick is not suggested; adding a recipe by hand that is already a suggestion makes it a hand pick.
- A new table records the recipes shown and the recipes turned down for each week (Monday), so "a different week" can avoid the last set and ✕ is remembered.
  Like picks, it belongs to one week and is not carried over.
- Reasons and costs are not stored.

## Interfaces (the builder's to shape)

Endpoints to suggest for a week (with the owner's today), to turn a suggestion down, and to read reasons and costs for the week's suggestions, either on the existing picks read or alongside it.
Pricing reads must use stored product picks only (`resolve=False` in `services.kroger.costing`) and the prompt lookup used by the sale ribbon, so a slow Kroger cannot hold up the Planner; past the wait, suggest without prices.

## Docs

- An ADR recording that dinners are suggested as a week, with the waste term kept internal, and why the score-and-swap search was chosen.
- `CONTEXT.md` gains **Suggestion**: a pick the app chose, open to replacement until it is placed; and **Meal (of a recipe)**: which of the Planner's slots a recipe is for, set by the owner, distinct from a tag and from a planned meal's slot.

## Left to the builder

- The exact perishable and protein keyword lists.
- Number of random starts and any precomputation, within the time target.
- How reasons and costs travel to the panel.
- Copy beyond what is quoted here, in the app's existing voice.
- The panel's layout details for reasons, matching the existing pick rows in light and dark, desktop and phone.
