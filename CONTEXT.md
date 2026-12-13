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

## Planner

**Repeat**: a meal planned for chosen weekdays of every week, from a day on, stored once and worked out for whatever days are read.
It ends when the owner stops it, and a single day can be skipped without ending it.
Avoid: recurring meal, series, schedule.

**One-off meal**: a meal planned for one day, a stored row of its own.
Avoid: single meal, standalone.

**Skip**: a day a repeat does not happen on although its weekday says it would.
Avoid: exception, removed day.

**Meal (of a recipe)**: which of the Planner's slots a recipe is for (breakfast, lunch, dinner, snack), set by the owner on the recipe and stored apart from its tags.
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
