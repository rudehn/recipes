# 13. Dinners are suggested as a week, and the waste behind them is never shown

Accepted, December 2026.

## Context

The owner wants a whole week of dinners suggested at once: not what was had recently, leaning on what Kroger has on sale, cheap overall, and sharing fresh food across nights so a bag of limes is used up rather than thrown out.

A throwaway spike against the live box (29 priced dinners) measured the difference planning the week together makes.
Choosing each night on its own threw out about $17.60 of perishables and bought $105 of groceries; choosing the week as a whole threw out about $4.80 and bought $90.

## Decision

A week is scored as one number in dollars (`services/suggestions/week.py`): the share of each package cooked, plus the unfinished part of each perishable package weighted by 1.5, minus a freshness bonus, plus a price on a third dinner of one protein or one cuisine.
A good week is found by starting from several weeks and swapping one night at a time while that improves the score (`search.py`).
The first start is the dinners that look best on their own, so the week found is never worse than choosing night by night; the others are random, which is what makes "a different week" different.

Suggestions are picks flagged `suggested`, shown one at a time beside the week (on a phone, one on each open night) and placed by the owner like any other pick.
Everything the owner decided is planned around rather than replaced: dinners on the plan that week, and dinners picked by hand.
Only recipes marked for dinner (their meals, not their tags) are candidates.

Prices come only from stored product picks, waited on briefly, as the sale ribbon's do (ADR 6).

Pressing "Suggest dinners" again replaces the open suggestions, and each one replaced is passed over.
It is left out of that press where the box allows, and pays $5 in the score for every press that has passed it over that week, so pressing again moves on through the box instead of trading back and forth between the two weeks that fit best.
Every press also gives each candidate a random amount of up to $4, so a dinner that fits the week a little worse can come up.
The chance stays below the price of a pass, so it never brings back a passed-over dinner ahead of one that was not.

## Why

**A week, not a ranking.**
Ranking recipes one by one cannot see that two dinners share a bunch of cilantro; only a score of the whole week can.
An optimization solver would find the proven best week, but it is a heavy dependency, awkward to ask for "a different but still good week", and its reasons would have to be worked out separately.
At the size of a household's recipe box the swap search is fast (a fifth of a second for 200 recipes) and its reasons fall straight out of the score's terms.

**Waste is how it chooses, not something it reports.**
Whether an ingredient goes off is a guess read from its key.
Shown, a wrong guess would be a number to argue with; hidden, it only makes a week slightly less clever.
So there is no waste figure, no leftover list, and no perishable flag to maintain.

**Nothing searches Kroger.**
Suggesting reads the whole box; a search per unseen ingredient would spend the day's allowance on one press.
A recipe too little of which is priced is charged the median priced dinner, so it neither wins nor loses on price.

## Consequences

- Suggesting works with pricing off or Kroger down, on freshness and variety alone.
- The constants (the 1.5, the $4 bonus at eight weeks, the $8 for a dinner within 14 days of the week, $6 and $4 for sameness, $5 a pass and up to $4 of chance) are starting values, to be tuned by eye.
- Breakfast and lunch are not suggested; they follow different rules (people repeat the same few) and would be a project of their own.
