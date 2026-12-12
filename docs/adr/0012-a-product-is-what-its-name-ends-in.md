# 12. A product is what its name ends in

Accepted, December 2026.

## Context

The matcher pins one Kroger product to each ingredient, and its rule was coverage: every word of the ingredient appears in the description, and no word from a list of derivatives ("oil", "sauce", "flavored") appears that the ingredient does not have.
Coverage held for every one of these automatic picks at the Beavercreek store, and each was wrong:

- onion -> "Green Onions", sugar -> "Kroger Dark Brown Sugar"
- buttermilk -> "Eggo Buttermilk Waffles", egg white -> egg-white wraps
- fresh cracked black pepper -> turkey lunchmeat with cracked pepper
- sriracha -> dolmas, gochujang -> almonds, lemongrass -> a seltzer, horseradish -> wasabi

The derivative list failed the other way too.
"Worcestershire" never matched "Worcestershire Sauce", nor oyster sauce "Oyster Flavored Sauce", because "sauce" and "flavored" were on it.
And "cornstarch" never matched "Corn Starch".

A list of the cases would fix these and miss the next.

## Decision

**A product description is read as a noun phrase, and the product is its head.**
The brand comes off the front (Kroger's `brand` field, or anything before a ® or ™).
Whatever follows the name comes off the end: a comma, a dash, a bracket, "with", "in", "for", "made".
What is left has to end in the ingredient, give or take words about the package ("Tray", "Shaker", "Pint", "BIG DEAL!").
"Buttermilk Waffles" ends in waffles and "Turkey Breast with Cracked Pepper" in turkey breast, so neither is the ingredient, whatever words they carry.
This replaces the derivative list: avocado oil is refused because it ends in oil, not because "oil" is listed.

**The nutrition table says what kind of food an ingredient is, and which words make it another food.**
`nutrition/defaults.py` already maps about 300 ingredient names to USDA foods by hand (ADR 8), and USDA names foods general-first.
- A name may also end in the ingredient's kind: USDA files Worcestershire and sriracha under "Sauce", so "Worcestershire Sauce" is Worcestershire. It files avocados under avocados, so avocado oil is still not an avocado.
- Words in front that make a different food are refused: "green onion" and "brown sugar" are foods of their own there, while "yellow onion" and "kosher salt" are onion and salt.
- A modifier that is a food of its own in USDA's tables ("Wasabi Horseradish", "Peanut Butter") is not refused - "Tomato Ketchup" and "Beef Flank Steak" are what they say - but is chosen only when nothing plainer is on the shelf.

**A taste or a mix is not the ingredient.**
A flavour word refuses the product unless the flavour is the ingredient's own ("Oyster Flavored Sauce" is oyster sauce, "Garlic Flavored Olive Oil" is not olive oil).
A name joining another food with "and" is a mix ("Parmesan Cheese and Red Pepper Flakes").

**A word written whole or in two is one word.**
Adjacent words are joined where the other side has them as one, so "Corn Starch" is "cornstarch" both ways.

**Out of stock is a preference, not a veto, and not permanent.**
An in-stock product is always chosen over one the store is out of, but when only an out-of-stock product is the ingredient, it is pinned and shown as out of stock, rather than recorded as "no match" for good.
An automatic pick whose product is out of stock, or no longer carried, is searched for again once the remembered price has expired (ten minutes), so it does not outlast the gap on the shelf.
Hand picks are never searched for again; the grocery list and the recipe page say "out of stock today" beside them.

`MATCHER_VERSION` is 3, so every automatic pick made under the old rules is searched again on its next use.

## Why

**A missing match is visible and a wrong one is not.**
Every rule here refuses more than it did, and an ingredient nothing passes is shown as "no match", with the alternatives a click away.
Gochujang, lemongrass and scallion have no automatic match at Beavercreek under these rules; each was a wrong one before.

**Grammar generalises where a list does not.**
The vocabulary the rules need is closed: package words, flavour words, and the nutrition table, which is curated for its own reasons and gets better for both uses at once.

**Borrowing nutrition's identity, narrowly.**
ADR 8 departs from ADR 2 because "the same thing to eat" and "the same thing to buy" differ for cooked food.
The matcher uses the nutrition table only to say what kind of thing an ingredient is and whether two names are different foods, never to treat two names as the same ingredient: red pepper flakes and cayenne share a USDA food and are still different things to buy.

## Consequences

- Kroger descriptions that end in an unlisted word after the food ("Potato Russet Tray") are refused; the package word list in `kroger/naming.py` is where to add one.
- Synonyms are still not the matcher's business: "scallion" does not find "Green Onions". A merge (ADR 10) is the fix.
- An ingredient without a nutrition default gets no kind, so "Gochujang Korean Hot Pepper Paste" is refused for gochujang. Adding a default fixes both nutrition and matching.
