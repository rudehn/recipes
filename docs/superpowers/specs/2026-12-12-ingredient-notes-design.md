# Ingredient notes

Short design, agreed with the owner on 2026-12-12.

## Why

Recipe lines carry advice in parentheses that crowds the line and has to be repeated in every recipe.
"brown rice ramen noodles (or whole-wheat ramen, or soba; for soba, check the label says 100% buckwheat, as many brands are mostly wheat flour)" is one line today.
The owner wants that kind of advice written once, in one place, and pointed to from the line.
It must stay very easy to understand: a note, and a mark that says there is one.

## Goals

- An ingredient (the identity on the Ingredients page, after merges) can have one free-text note.
- Every recipe line identified as that ingredient shows a yellow (!) beside its name, and tapping it shows the note.
- A note is written once and appears in every recipe that uses the ingredient, including recipes added later.

## Non-goals

- Notes on a single recipe line. Advice that only fits one recipe ("lemon juice (or vinegar)") stays in parentheses on the line, as today.
- An "optional" flag. "(optional)" stays text in the line, and the grocery list is unchanged.
- Alternatives as real choices that the grocery list, pricing or nutrition follow.
- The importer writing notes. Notes are written by hand.

## Approaches

- **A. Notes on the ingredient (chosen).** One note per ingredient, kept beside its product and nutrition picks, shown on every line identified as it.
  Simplest to understand and to keep up: write once, shown everywhere.
  Cost: a note can't say something true of only one recipe.
- **B. Notes on each recipe line, gathered in a Notes section under the ingredient list.**
  The owner's first idea.
  Fits recipe-specific advice, but the same tip has to be written again in every recipe, and the edit page grows a field per row.
- **C. Alternatives as structured choices** the grocery list buys from.
  Rejected early as too complicated: grocery list, pricing and nutrition would all have to understand choices.

## Design

- **Storage:** an `ingredient_notes` table keyed by ingredient key, holding the text, like `ingredient_food_matches`.
  Empty text removes the row.
- **Writing:** a Note box on the ingredient's page (`IngredientPage`), saved through the ingredient API.
- **Reading:** a recipe's ingredient lines carry their ingredient's note (or none), resolved through merges, so the Recipe and Cook pages need no extra request.
- **The mark:** a yellow (!) in a circle after the line's name, on the Recipe page and the Cook page.
  It is a button; it opens a small popover with the note and a link to the ingredient's page to edit it.
  The app's palette has no yellow, so the builder picks a warm amber that fits it and passes contrast.
  It must read as "there's a note", distinct from the rust "needs a look" issue tags.
- **Merges:** merging moves the note to the surviving ingredient.
  If both have one, the survivor's note gets the merged one appended after a blank line, for the owner to tidy.
- **Ingredients list:** an ingredient with a note shows the same mark in its row, so notes can be found.

## Calls left to the builder (owner may veto)

- The grocery list shows the (!) on its lines too, since many notes are buying advice ("check the label says 100% buckwheat").
- Unmerging does not split a combined note back apart.
- The note is plain text with line breaks kept; no Markdown.
- After it ships, the agent moves the general tips already written into recipe lines (the soba label, whole-grain noodles) into ingredient notes through the API.
