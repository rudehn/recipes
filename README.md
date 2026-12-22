# Rude Food - recipes & meal planning

A self-hosted recipe manager that keeps the whole food loop in one place: save recipes, plan the week on a calendar, and get one grocery list that already knows what's in your pantry.

## Features

* Recipes with a photo, structured ingredients (quantity / unit / name), and step-by-step instructions.
* Search for a dish and get a dozen real recipes for it, pulled from a curated set of cooking sites and shown side by side as tabs.
  Compare ingredient count, steps, total time, and servings, then pick the one you like and edit it before saving.
  Nothing is written to your recipe box until you save, and a result you have already saved says so, with a link to your copy.
* Import a recipe from a URL: paste a link and the schema.org data most cooking sites embed fills in the form, photo included.
  The recipe keeps the link, so its page can take you back to the original, and a link to a recipe already in your box is pointed out before it is saved twice.
  Links match however they arrive - with tracking parameters, without "www.", over http - and are kept without the tracking.
  A link can be added to or corrected on any recipe from its edit form.
* Import a recipe from pasted text: a note, a text file, or an answer from an AI chat.
  The title, ingredients, steps, times, servings and tags are read from how the recipe is written - Markdown headings, "Ingredients:" labels, bullets, "Serves 4" - with no AI model and nothing sent anywhere, and fill in the form for you to review.
  Notes and tips are kept at the end of the description, the chat's small talk is left out, and the form says what it could not find, such as an ingredients list.
  A "Source:" link in the text becomes the recipe's link, and is checked against your box like an imported one.
* While editing a recipe, an ingredient line moves up or down by dragging its ⠿ handle, with a mouse or a finger, or by the arrow keys on the handle.
* One search box finds a recipe by title, tag or ingredient, and combines them: "🥕 chicken thighs · dinner" leaves the dinners that use chicken thighs, an ingredient matched by what it is rather than how it is spelled.
  Typed words find recipes named for them first, then recipes tagged with them, then recipes that only use them, each group in the chosen sort.
  Typing suggests recipes, tags and ingredients, in that order, each counting how many recipes it would leave, and clicking into the empty box offers your recent searches, the same on every device.
  Under the box, one row holds the tags you search for most, On sale and All tags; four sorts put the box A-Z, newest first, most recently cooked or biggest sale first.
  An imported or found recipe arrives with its site's category and cuisine as suggested tags, spelled the way your box already spells them, for you to keep or drop before saving.
* Home, where the app opens: tonight's dinner with what is still to get for it, the week's grocery count and estimate, and the week's dinners.
  A phone gets a tab bar, with Ingredients and Settings under More.
* Plan, the weekly meal planner: breakfast, lunch, dinner and snack for each day of the week.
  Choosing the week's recipes and putting them on days are two steps: find recipes with the same search box as the Recipes page and keep them as the week's picks, then drag each onto a day, or press it and then the day.
  A pick already on the plan fades and names its days, so what is left to place stands out.
  A meal on the plan moves to another day by a drag, or by Move to… in its menu; holding Alt (Option) as it drops, or Copy to…, copies it instead.
  A meal can repeat on chosen weekdays - every Tuesday, weekdays, every day, or any set - and turns up every week without being copied, counted by the grocery list and the costs like any other meal.
  A change to a repeated meal asks whether it is for just that day or from that day on, and the days already past never change.
  Labels you make up, such as who a meal is for, can go on any meal; the week can be shown one label at a time, and a meal added while one is shown gets that label.
  On a phone the week opens at today, and a meal or a pick opens a sheet with everything it can do.
* Generated grocery list for a date range.
  Ingredients are merged across recipes ("2 cups" + "1 cup" flour becomes "3 cups"), with mixed units listed side by side.
* Ingredients: one page per ingredient, with the recipes that use it, whether it is a staple, the product it is priced with and the food it counts as, each changeable where it is shown.
  Two names for one thing - "ground cumin" and "cumin" - can be merged once, and every part of the app then treats them as one, recipes keeping their wording; likely pairs are suggested, never merged without you.
  A broken recipe line can be fixed from its ingredient's page, or read again by today's importer.
  Needs a look lists every line that will price, shop or count wrongly, by recipe or by ingredient, each with a link to its fix.
  The Staples view is the pantry: items you always keep in stock, the ones that ran out first.
  Out-of-stock staples are added to the grocery list, and checking a staple off the list marks it back in stock.
  When a planned recipe calls for a staple you already have, it is set aside under "already in your pantry" rather than put on the list - listed with the amount the week's meals need, so you can buy more anyway if the jar won't cover it.
* Cook mode: one step at a time in large type, with the screen kept awake and the ingredients as a checklist.
  Any time a step mentions ("simmer 10-15 minutes") is a tap-to-start timer, and several can run at once.
  Where you are, what you have ticked and the timers survive a reload or the phone discarding the app.
* Nutrition per serving - calories, protein, fat, carbs and sodium - worked out from each recipe's own ingredients against USDA data bundled with the app, so it needs no key.
  The figure is shown only when every ingredient could be counted; otherwise the recipe says which ones could not and why, and a food can be chosen for an ingredient once for every recipe that uses it.
* Optional grocery pricing from Kroger, off unless you supply an API key.
  Each line on the list carries a price and the product it came from, with a total that says how much of the list it actually covers - "est. $84.39, 26 of 26 priced" - because a total that quietly drops what it could not match reads exactly like a complete one.
  Items on offer show the saving, and a recipe this week's offers take 15% or more off wears a "% off" ribbon on the Recipes page, where it can be filtered to and sorted by.
  Tap any price to see the alternatives and pick a different product; a hand-picked choice is never overwritten.
* Send the list to a real Kroger cart, once you connect your Kroger account.
  You see exactly what will be ordered first - products and quantities both - because Kroger's cart cannot be read back or emptied by this app, so nothing goes without being reviewed.

## Architecture

| Piece | Tech | Image |
| --- | --- | --- |
| frontend | React + Vite SPA served by unprivileged nginx, which proxies `/api` | `ghcr.io/<owner>/recipes-frontend` |
| backend | FastAPI + SQLAlchemy (async), uvicorn | `ghcr.io/<owner>/recipes-backend` |
| database | Postgres 16 (SQLite fallback for bare local dev) | `postgres:16-alpine` |

Uploaded photos are stored on a volume at `DATA_DIR` (`/data` in the container) and served at `/api/images/<file>`.

Recipe search needs no API key or account.
Instead of a search engine, it queries the public WordPress search API (`/wp-json/wp/v2/search`) of each site on the allowlist in `backend/app/services/recipe_search.py`, then runs the results through the same parser the URL importer uses.
That keeps us on documented, publicly exposed endpoints of sites that have been vetted by hand rather than crawling the open web.
To add a site, confirm it publishes schema.org/Recipe JSON-LD - one that does not can be searched but never parsed, so it would only ever contribute failures.

## Grocery pricing

The one feature that needs an account, and the only one that is optional.
With no credentials set it does not exist: no Settings entry, no prices, and every other page behaves exactly as it did before it was written.

Create an app at [developer.kroger.com](https://developer.kroger.com) and put the pair in a `.env` beside `compose.dev.yaml` - see `.env.example`:

```sh
KROGER_CLIENT_ID=...
KROGER_CLIENT_SECRET=...
```

Then pick a store under **Settings**.
This is not a preference: Kroger returns no price at all without a store, so nothing can be priced until one is chosen.
Prices, offers and availability are all set store by store.

The bare hot-reload loop does not read that file, since the app has no `python-dotenv` dependency, so load it into the shell first:

```sh
cd backend && set -a && source ../.env && set +a
uv run uvicorn app.main:app --reload
```

A few things worth knowing about the numbers:

* They are estimates, and Kroger's data will not always agree with the register.
* A line's figure is what covering the week's requirement costs, which is not always the shelf price.
  Chicken sold at $4.49 a pound costs $6.74 for the pound and a half a recipe asks for, so the row shows both.
* Recipes measure by volume and shops sell by weight, so `backend/app/services/weights.py` answers what a cup, a stick or one of an ingredient weighs, for costing and nutrition alike.
  It reads USDA's portions for the food the ingredient is counted as, and falls back to the hand-curated table in `backend/app/services/kroger/density.py`.
  An ingredient nothing can weigh still gets a price; it just cannot be size-matched to a package.
* The Products API allows 10,000 calls a day and Locations 1,600, which is ample: product matches are pinned once and re-priced in batches of up to 50, so a whole list costs one call.

## Sending the list to a Kroger cart

Optional again, and separate from pricing.
Prices are read with the server's own API key; a cart belongs to a person, so ordering needs you to sign in to Kroger once and allow it.

Two things have to line up, and Kroger compares them character for character.

1. Register a redirect URI on your app at [developer.kroger.com](https://developer.kroger.com).
   It is this app's callback path on the address you actually reach it at - `https://meals.<tailnet>.ts.net/api/cart/callback` in production, or `http://localhost:8085/api/cart/callback` for the dev stack.
2. Set the same value as `KROGER_REDIRECT_URI`, then restart.

Then open **Settings** and connect your Kroger account.
You will be handed to Kroger's own sign-in and returned here afterwards.
Nothing is stored but the token Kroger issues, and **Disconnect** forgets it; the grant itself is on file at Kroger, and only you can withdraw it from your Kroger account.

With that done, the grocery list grows a **Send to cart** button.
It opens a review first, and that is deliberate: `PUT /v1/cart/add` is the whole of Kroger's Cart API.

* Nothing can be read back, so the app never claims to know what is in your cart - it links you to it.
* Nothing can be removed, so sending twice orders twice.
  The page says when a list last went, and says plainly that sending again adds to that cart rather than replacing it.
  What was sent is remembered by meal, so a send from last month never holds back this week's chicken.
* Quantities are worked out from the week's meals and are not always one.
  Twelve pounds of flour against a five pound bag is three bags, which is right and is also worth seeing before it is bought.
* Lines marked Have it are left out, and so are lines an earlier send already covered for the same meals; anything with no matched product is named rather than counted, so you know what to buy the usual way.
* A send is stored before Kroger is asked.
  When Kroger does not answer, the list holds those lines back and asks you whether they arrived, so nothing is ordered twice or lost.

Items land in whatever cart your Kroger account is pointed at, which is not necessarily the store this app prices against - the two are chosen in different places.
Check the cart on Kroger before you pick a time.

## Local development

The frontend installs the private `@rudehn/*` design system packages from GitHub Packages.
That needs `GITHUB_TOKEN` with `read:packages` in the shell: run `gh auth refresh -s read:packages`, then `export GITHUB_TOKEN=$(gh auth token)`.
`docker compose` (`build` or `up --build`) reads the same variable.

Full stack (what production runs, built from source):

```sh
docker compose -f compose.dev.yaml up --build
# app on http://localhost:8085
```

Hot-reload loop:

```sh
cd backend && uv sync && uv run uvicorn app.main:app --reload   # API on :8000
cd frontend && npm install && npm run dev                        # UI on :5173, proxies /api
```

Tests:

```sh
cd backend && uv run pytest
cd frontend && npm test
cd frontend && npm run lint
cd frontend && npm run build   # includes typecheck
```

## Database migrations

Alembic owns the schema, and the backend runs `upgrade head` itself on startup, so a deploy needs no manual step.

After changing a model, generate the matching revision from the `backend/` directory:

```sh
uv run alembic revision --autogenerate -m "what changed"   # review the result before committing
uv run alembic upgrade head
uv run alembic check                                       # models and migrations agree
```

The URL comes from `DATABASE_URL`, the same variable the app reads, so the CLI and the app can never target different databases.
`tests/test_migrations.py` fails the build if a model change lands without its revision.

Databases created before Alembic was introduced have no `alembic_version` table.
Rather than rebuild them, startup stamps them at the revision whose schema they already match and upgrades forward from there, so existing recipes are left untouched - see `app/migrations.py`.

## Deployment

Pushes to `main` (and `v*` tags) run tests, then build and push multi-arch images to GHCR via `.github/workflows/build-images.yml`.
The home server deploys them with the stack in the sister repo: `home-server/stacks/recipes/compose.yaml`, reachable over the tailnet at `https://meals.<tailnet>.ts.net`.

`KROGER_CLIENT_ID` and `KROGER_CLIENT_SECRET` have to reach the backend service in that stack for pricing to appear in production.
Absent, the deploy is healthy and pricing is simply switched off, which is the same state the app shipped in before it existed - so a missing key is a quiet outcome rather than a loud one, and worth checking for deliberately.

`KROGER_REDIRECT_URI` is the third, and only sending a list to a Kroger cart needs it.
In production it is `https://meals.<tailnet>.ts.net/api/cart/callback`, and the same string has to be registered on the Kroger app.
It cannot be derived from the request: nginx and TSDProxy both sit in front of the backend, so the host it sees is not the host Kroger was told about.
Absent, the sign-in is switched off and pricing carries on as usual - quiet in the same way, and worth the same deliberate check.
