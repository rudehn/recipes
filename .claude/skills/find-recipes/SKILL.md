---
name: find-recipes
description: Find recipes on the web and add the ones the user picks to their Rude Food recipe box. Use when asked to find, look up, or suggest recipes for a dish, or to add a recipe or a recipe link to the box.
---

# Find recipes

The user names a dish; you find candidates, compare them, and save the ones they pick to the recipe box running on their home server.

All API work goes through `recipes.sh` in this skill's folder.
Each result becomes a numbered **draft**: the importer's own parse of the page, kept as a file.
You choose between drafts by their numbers and save one by its number, so a recipe reaches the box exactly as the importer read it.

```sh
S=.claude/skills/find-recipes/recipes.sh
$S search "<dish>"        # the curated sites: one summary line per draft
$S read "<url>"           # any recipe page: one summary line
$S show <n>               # a draft's ingredients and steps
$S save <n> [tag ...]     # save draft n with exactly these tags; prints the app link
                         # (meal:dinner etc. among them sets its meals)
```

## Steps

1. **Search the curated sites.**
   Run `search` with the dish as the user put it, trimmed to the dish itself ("thai basil chicken", not "a weeknight thai basil chicken that isn't too spicy").
   Keep the user's other wishes (time, spice, diet) for judging the results.
   Done when the summary lines are in hand, or it printed `no results`.

2. **Widen to the open web** when the curated results are thin (fewer than three that fit the user's wishes) or the user asks for more.
   Use web search, pick up to five promising recipe pages from different sites, and `read` each.
   The big publisher sites (Allrecipes, Serious Eats, EatingWell, Food Network) refuse the importer, so pick food blogs and recipe sites instead.
   A page that fails to read is reported with its link and the reason the script printed, never silently dropped.
   Done when every page you chose is either a draft or a reported failure.

3. **Present the comparison** as one table: draft number, title, site, total time, servings, ingredient count, and a note for any draft that is already saved (with its link) or that misses the user's wishes.
   Follow it with a line or two on how they differ and which you would pick and why.
   Offer `show` for a closer look; run it when asked and give its output as it is.
   Done when the user has the table and your pick.

4. **Wait for the user to pick.**
   Save only the drafts the user names.
   For each, propose tags: start from its `suggested_tags`, which are already spelled the way the box spells them, and add a course or cuisine tag only when it is plainly missing.
   Propose its meals too (breakfast, lunch, dinner, snack): start from `suggested_meals`, and when that is empty pick the obvious one (a main is dinner); only dinners are suggested for the week.
   Show the tags and meals and let the user change them in the same reply they pick in; if they pick without commenting, use the ones you proposed.

5. **Save** each pick with `save <n> <tags...> meal:<meal>...`, and report the link it prints and whether the photo came with it.
   A draft that is already in the box is refused by the script; give the user the link to their copy instead.
   Done when every pick is either saved with its link or reported with the reason it was not.

## Notes

- Draft numbers keep counting for the whole session, across searches; refer to drafts by the numbers the script printed.
- `MISE_API` points the script at another backend, such as `http://localhost:8000/api` for a local run.
- The user changes a saved recipe in the app, from its edit page.
  The draft is saved as read; adjusting it on the way in is not something this skill does.
