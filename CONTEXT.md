# Rude Food

The words this codebase uses for its domain, and what they mean here.

## Ingredients

**Ingredient**: what a recipe line or a staple stands for, identified by its key after merges (`services.identity`).
"2 large eggs" and "eggs, beaten" are one ingredient, `egg`.
A word that is preparation in one name can be the item in another: "hot water" is `water`, while "hot sauce" is `hot-sauce`.
Avoid: item, product (a product is what a store sells).

**Staple**: an ingredient the household keeps in stock, recorded as a pantry item with an in-stock flag.
An ingredient is one staple at most, so a name that already means a staple's ingredient is refused.
Avoid: pantry item, in user-facing text.

**Merge**: the owner saying two names are one ingredient, stored apart from recipe text and reversible (ADR 10).

**Suggested merge**: a pair the app thinks might be one ingredient, offered for the owner to merge or turn down, never applied by itself.

## Plan

**Repeat**: a meal planned for chosen weekdays of every week, from a day on, stored once and worked out for whatever days are read.
It ends when the owner stops it, and a single day can be skipped without ending it.
Avoid: recurring meal, series, schedule.

**One-off meal**: a meal planned for one day, a stored row of its own.
Avoid: single meal, standalone.

**Skip**: a day a repeat does not happen on although its weekday says it would.
Avoid: exception, removed day.

**Meal (of a recipe)**: which of the plan's slots a recipe is for (breakfast, lunch, dinner, snack), set by the owner on the recipe and stored apart from its tags.
A recipe can be for several meals or none; only recipes for dinner are suggested for a week.
Avoid: course, category, and tag, which is free text for search.

**Suggestion**: a pick the app chose for a week's open night, open to replacement until it is on the plan.
Picking it by hand makes it the owner's; turning it down keeps it out of that week's suggestions.
Suggesting again passes over the open suggestions: each pass counts against a recipe for the rest of that week, so suggesting moves on through the box.
Avoid: recommendation.

**Label**: a marker the owner puts on planned meals ("Dad", "Kids", "Guests"), made and named by them.
A meal carries any number of labels, and a repeat carries its labels to every day it falls on.
Names are unique ignoring case.
Avoid: tag, which is the recipe's search tag and belongs to the recipe, not to a meal on the plan.

## Shopping

**Send**: one press of "Send to cart", stored under an id before Kroger is asked.
It records, for each line, the planned meals it was for and how much each needed.
It says only what this app asked of Kroger, never what is in the cart or that anything was received (ADR 4, ADR 15).
Avoid: order, trip, checkout, "in your cart".

**Covered**: a meal's need of an ingredient that sends already account for.
A line is **sent** when every meal on the list that needs it is covered, and a meal keeps what was sent for it when it moves.
When a meal needs more than was sent, only the rest is to buy, less what the sent packages leave over in the same calendar week.
Avoid: bought, received, in the cart, ticked.

**Uncertain send**: a send Kroger did not answer, so it may or may not have landed.
Its lines are held back as sent, and the shopper is asked whether they arrived.
An answer settles it once; a later, stale answer changes nothing.
Avoid: failed send, pending send in user-facing text.

