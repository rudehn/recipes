# 6. A recipe costs a share of a package, and the box is ranked without searching

Accepted, September 2026.

## Context

The grocery list prices whole packages, because that is what gets bought.
Cost per recipe (issue 11), cost per meal plan (issue 12) and price-aware recommendations (issue 13) need a different number: what a recipe consumes.
Two cups of a five pound bag of flour is eleven percent of the bag.

Issue 11 also warned that a price on every recipe card is thousands of Kroger calls per page view, against a 10,000 per day allowance.

## Decision

`units.share_of_package` prices the fraction of a package a recipe uses, through the same `comparable` bridge the grocery list and the cart use, so the three cannot disagree about what a cup of flour weighs.
A weight-sold rate is charged at the rate with no floor: a costing is not a purchase.

Where an amount cannot be related to its package, the line is costed as the whole package and carries `whole_package: true`.
An ingredient with no amount at all is not priced.

Coverage travels with every figure, in the shape "est. $8.40 · 3 of 4 ingredients priced", on the recipe page, the planner, and the suggestions.

A single recipe's page may search for ingredients nothing has matched yet.
Ranking the whole box may not: `matching.stored_picks` answers only from products already decided on, and a recipe nothing has priced is not ranked.
"Cheap" means below the median cost per serving across the recipes that are at least 80 percent priced, and only once three or more are.

## Why

**Whole-package is right for a bunch and wrong for a sprig, and nothing can tell them apart.**
"1 bunch parsley" against a bunch is exactly the package.
"2 sprigs" against the same bunch is ten times too much.
Both arrive as an amount in a unit the size parser does not know.
So the figure is shown with its reason in the row rather than folded silently into the total, and "salt, to taste" - no amount at all - is left unpriced, because a package of salt would be wrong by a thousand.

**The first visit to the recipes page must not be a search per ingredient in the box.**
Two hundred recipes is a few hundred distinct ingredients, and a search each would be slow and would spend the day's allowance on a page that is merely being read.
Using only remembered picks makes the suggestions a batched lookup at most, and means they improve as grocery lists are priced.

**Below the median across the box, never against a price history.**
Issue 13 records why: accumulating prices over time is prohibited by Kroger's acceptable use policy.
A median needs a distribution, so it is not offered for fewer than three costed recipes, where "below the median of two" is just "the cheaper one".

**The plan cost and the grocery total are shown together on purpose.**
Cooking prices the share of each package; shopping prices whole packages.
The gap is the pantry surplus the shopper is left holding, which is worth seeing rather than hiding.

## Consequences

- A recipe page costs one batched lookup, plus one search per ingredient the first time it is seen.
- The planner costs one batched lookup plus a grocery list build per view.
- The suggestions are empty for a recipe box that has never had a grocery list priced, and say nothing about it: an empty fold is not shown.

## Note, October 2026

The cheap fold, with its median cost per serving, and the suggestions endpoint behind it were removed when the Recipes page gained search.
What remains of ranking the box is the sale ribbon: a recipe is on sale when the offers take at least 15 percent off its regular cost, and only when at least 80 percent of its ingredient lines are priced.
It still uses only remembered picks, so listing the recipes searches for nothing.
Its prices are waited on for at most a second and a half, and past that the list is answered without sale data, so a slow Kroger never holds up finding a recipe.

## Note, December 2026

The share, the grocery list's cost, the cart's count and the ranking now all read one `units.Fit`, built once from a product and an amount, in place of the separate `share_of_package`, `cost_to_cover`, `packages_to_cover` and `comparable` functions.
The decision stands; the three answers still cannot disagree, and now cannot be called with different arguments either.
Every unit spelling is read by `services.amount`, so "2 quarts" is a share of a carton here exactly as "2 quart" was.

## Note, December 2026

Three causes of whole-package figures are gone.
A compound size is read part by part: "4 sticks / 16 oz" is four sticks and a pound, "8 ct / 20 oz" eight tortillas and twenty ounces, and a trailing "2 pk" doubles both.
The recipe's amount is fitted to whichever part its unit can use, so a stick of butter is a quarter of the box and two tablespoons an eighth of a stick.
Whether the weight beside a count is the whole package's or each piece's ("8 ct / 4 oz" of burger patties is eight four-ounce patties) is decided by what the ingredient's piece is known to weigh, and where nothing knows, the weight is not used.
A spoon of an ingredient is weighed as the food the owner chose for its nutrition, through `services.weights` (see ADR 8), so a teaspoon of cayenne is a share of the jar.
And a recipe that names one product on two lines is charged one package of it where neither amount relates, as the grocery list buys one: the second line says it is in the same package and costs nothing more.
Shares need no such care, since they add up on their own.
