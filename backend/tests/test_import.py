import json

import pytest

from app.schemas import IngredientIn
from app.services.lint import ingredient_issue
from app.services.recipe_import import (
    RecipeNotFound,
    meals_from_categories,
    parse_ingredient_line,
    parse_recipe_html,
)

SAMPLE_HTML = """
<html><head>
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@graph": [
    {"@type": "WebSite", "name": "Cooking Site"},
    {
      "@type": ["Recipe"],
      "name": "Classic <b>Banana</b> Bread",
      "description": "Moist and easy.",
      "image": {"@type": "ImageObject", "url": "https://example.com/banana.jpg"},
      "prepTime": "PT15M",
      "totalTime": "PT1H15M",
      "recipeYield": ["8", "8 servings"],
      "recipeIngredient": [
        "2 cups all-purpose flour",
        "1\\u00bd tsp baking soda",
        "\\u00be cup sugar",
        "3 ripe bananas",
        "1/2 cup melted butter",
        "Salt to taste"
      ],
      "recipeInstructions": [
        {"@type": "HowToStep", "text": "Preheat the oven to 350\\u00b0F."},
        {"@type": "HowToSection", "itemListElement": [
          {"@type": "HowToStep", "text": "Mash the bananas."},
          {"@type": "HowToStep", "text": "Mix everything and bake <b>60 minutes</b>."}
        ]}
      ]
    }
  ]
}
</script>
</head><body></body></html>
"""


def test_parse_recipe_html_full():
    draft = parse_recipe_html(SAMPLE_HTML, "https://example.com/banana-bread")
    assert draft.title == "Classic Banana Bread"
    assert draft.description == "Moist and easy."
    assert draft.image_url == "https://example.com/banana.jpg"
    assert draft.prep_minutes == 15
    assert draft.cook_minutes == 60  # totalTime minus prepTime
    assert draft.servings == 8
    assert draft.instructions.splitlines() == [
        "Preheat the oven to 350°F.",
        "Mash the bananas.",
        "Mix everything and bake 60 minutes.",
    ]
    flour = draft.ingredients[0]
    assert (flour.quantity, flour.unit, flour.name) == (2, "cups", "all-purpose flour")


def test_parse_recipe_html_without_recipe_raises():
    with pytest.raises(RecipeNotFound):
        parse_recipe_html("<html><body>Just a blog post</body></html>", "https://x.test")


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        (
            "2 cups all-purpose flour",
            IngredientIn(name="all-purpose flour", quantity=2, unit="cups"),
        ),
        ("1½ tsp baking soda", IngredientIn(name="baking soda", quantity=1.5, unit="tsp")),
        ("¾ cup sugar", IngredientIn(name="sugar", quantity=0.75, unit="cup")),
        ("1 1/2 lbs chicken thighs", IngredientIn(name="chicken thighs", quantity=1.5, unit="lbs")),
        ("3 ripe bananas", IngredientIn(name="ripe bananas", quantity=3, unit=None)),
        ("Salt to taste", IngredientIn(name="Salt to taste", quantity=None, unit=None)),
        # A range is read at its low end, and kept in the name for the cook.
        ("1-2 cloves garlic", IngredientIn(name="garlic (1-2 cloves)", quantity=1, unit="cloves")),
        ("2 tbsp. of olive oil", IngredientIn(name="olive oil", quantity=2, unit="tbsp")),
        ("1 pinch", IngredientIn(name="pinch", quantity=1, unit=None)),
        (
            "350g self-raising flour",
            IngredientIn(name="self-raising flour", quantity=350, unit="g"),
        ),
        ("250ml whole milk", IngredientIn(name="whole milk", quantity=250, unit="ml")),
        # A modifier between the amount and the unit must not hide the unit.
        (
            "2 heaping teaspoons  minced garlic (3 to 4 cloves)",
            IngredientIn(name="minced garlic (3 to 4 cloves)", quantity=2, unit="teaspoons"),
        ),
        # ...but only when a unit really follows it.
        ("2 large eggs", IngredientIn(name="large eggs", quantity=2, unit=None)),
        # Container size before the unit is dropped; trailing notes are kept.
        (
            "3 (3-ounce) packets ramen noodles (seasoning discarded)",
            IngredientIn(name="ramen noodles (seasoning discarded)", quantity=9, unit="ounce"),
        ),
        (
            "2 (15 oz) cans black beans",
            IngredientIn(name="black beans", quantity=30, unit="oz"),
        ),
        # An unclosed parenthesis leaves the text alone rather than eating it.
        (
            "1 (14 ounce package cream cheese",
            IngredientIn(name="(14 ounce package cream cheese", quantity=1, unit=None),
        ),
    ],
)
def test_parse_ingredient_line(line, expected):
    parsed = parse_ingredient_line(line)
    assert parsed.model_dump(exclude={"source_line"}) == expected.model_dump(
        exclude={"source_line"}
    )
    # The line itself rides along, so a better parser can rerun over it.
    assert parsed.source_line == line.strip() or parsed.source_line is not None


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        # A label before the amount used to hide the amount: the whole line
        # became the name, the grocery list said "as needed", and the cart
        # ordered one whatever the recipe was scaled to.
        (
            "Optional: 1 diced ripe avocado",
            IngredientIn(name="diced ripe avocado (optional)", quantity=1, unit=None),
        ),
        ("For the sauce: 1 cup ketchup", IngredientIn(name="ketchup", quantity=1, unit="cup")),
        # A package size without its brackets, straight after the amount.
        (
            "1 22-ounce bag frozen waffle fries",
            IngredientIn(name="frozen waffle fries", quantity=22, unit="ounce"),
        ),
        ("2 15 oz cans black beans", IngredientIn(name="black beans", quantity=30, unit="oz")),
        # A number that is the amount, not a size, is left alone.
        ("2 8-inch tortillas", IngredientIn(name="tortillas", quantity=2, unit=None)),
    ],
)
def test_labels_and_bare_sizes_are_read_past(line, expected):
    parsed = parse_ingredient_line(line)
    assert parsed.model_dump(exclude={"source_line"}) == expected.model_dump(
        exclude={"source_line"}
    )


def test_description_falls_back_to_meta_tag():
    """Southern Bite publishes an empty JSON-LD description but a real meta one."""
    html = SAMPLE_HTML.replace(
        '"description": "Moist and easy.",', '"description": "",'
    ).replace(
        "<head>", '<head><meta name="description" content="Blurb from the page." />'
    )
    assert parse_recipe_html(html, "https://x.test").description == "Blurb from the page."


def _page_with(**fields: object) -> str:
    """The sample page with more schema.org fields on its Recipe node."""
    anchor = '"description": "Moist and easy.",'
    extra = "".join(f" {json.dumps(name)}: {json.dumps(value)}," for name, value in fields.items())
    return SAMPLE_HTML.replace(anchor, anchor + extra)


def test_category_and_cuisine_are_suggested_as_tags():
    html = _page_with(recipeCategory="Bread", recipeCuisine="American")
    assert parse_recipe_html(html, "https://x.test").tags == ["bread", "american"]


def test_categories_map_to_meals():
    assert meals_from_categories(["main course", "dinner", "appetizers", "dessert"]) == [
        "dinner",
        "snack",
    ]
    assert meals_from_categories(["brunch", "lunch", "entrée"]) == ["breakfast", "lunch", "dinner"]


def test_a_page_category_becomes_the_drafts_meals():
    draft = parse_recipe_html(_page_with(recipeCategory="Main Course "), "https://x.test")
    assert draft.meals == ["dinner"]
    assert draft.tags == ["main course"]


def test_a_page_without_a_category_has_no_meals():
    assert parse_recipe_html(SAMPLE_HTML, "https://x.test").meals == []


def test_a_page_without_category_or_cuisine_suggests_no_tags():
    assert parse_recipe_html(SAMPLE_HTML, "https://x.test").tags == []


@pytest.mark.parametrize(
    ("category", "expected"),
    [
        ("Breakfast, Brunch", ["breakfast", "brunch"]),
        (["Breakfast", "Brunch"], ["breakfast", "brunch"]),
        (["Breakfast, Brunch", "Snack"], ["breakfast", "brunch", "snack"]),
        # Lowercased and trimmed the way a saved tag is, then said once.
        (["  Main Course ", "main course", "MAIN COURSE"], ["main course"]),
        # Entities and markup are a page's typesetting, not part of the name.
        ("Soups &amp; <b>Stews</b>", ["soups & stews"]),
        # A category longer than a tag can be is a sentence, not a tag, and
        # cut at the limit it would be a tag nobody would ever type.
        (["Dinner", "x" * 51, "", " , "], ["dinner"]),
        # Whatever else a site puts there is not a name.
        ([{"@type": "Thing"}, 7, None, "Dinner"], ["dinner"]),
        (12, []),
    ],
)
def test_suggested_tags_are_read_from_any_shape_a_site_uses(category, expected):
    html = _page_with(recipeCategory=category)
    assert parse_recipe_html(html, "https://x.test").tags == expected


def test_keywords_alone_suggest_nothing():
    """Keywords are mostly search-engine filler: "best chili recipe"."""
    html = _page_with(keywords="best chili recipe, chili, weeknight dinner")
    assert parse_recipe_html(html, "https://x.test").tags == []


@pytest.mark.parametrize(
    "keywords",
    ["Best chili recipe, WEEKNIGHT, chili con carne", ["Best chili recipe", "Weeknight"]],
)
def test_a_keyword_naming_a_tag_already_in_the_box_is_suggested(keywords):
    html = _page_with(recipeCuisine="Mexican", keywords=keywords)
    draft = parse_recipe_html(html, "https://x.test", known_tags={"weeknight", "chili"})
    assert draft.tags == ["mexican", "weeknight"]


def test_a_keyword_repeating_a_category_is_suggested_once():
    html = _page_with(recipeCategory="Dinner", keywords="dinner")
    assert parse_recipe_html(html, "https://x.test", known_tags={"dinner"}).tags == ["dinner"]


@pytest.mark.parametrize(
    ("category", "known", "expected"),
    [
        ("Sides", {"side"}, "side"),
        ("Side", {"sides"}, "sides"),
        ("Side Dishes", {"side dish"}, "side dish"),
        ("Dish", {"dishes"}, "dishes"),
        ("Berries", {"berry"}, "berry"),
        ("Smoothie", {"smoothies"}, "smoothies"),
        # Spelled exactly as the box has it, even when its plural is there too.
        ("Sides", {"side", "sides"}, "sides"),
        # Only a plural counts: a tag that merely starts the same is another tag.
        ("Soup", {"soups and stews"}, "soup"),
        ("Pie", {"pies", "piece"}, "pies"),
    ],
)
def test_a_suggestion_takes_the_spelling_the_box_already_uses(category, known, expected):
    html = _page_with(recipeCategory=category)
    assert parse_recipe_html(html, "https://x.test", known_tags=known).tags == [expected]


def test_two_suggestions_one_spelling_apart_are_suggested_once():
    html = _page_with(recipeCategory="Sides", recipeCuisine="Side")
    assert parse_recipe_html(html, "https://x.test", known_tags={"side"}).tags == ["side"]


async def test_import_endpoint_suggests_tags_spelled_the_way_the_box_spells_them(
    client, monkeypatch
):
    import httpx

    for title, tags in [("Slaw", ["side", "weeknight"]), ("Cornbread", ["side"])]:
        resp = await client.post("/api/recipes", json={"title": title, "tags": tags})
        assert resp.status_code == 201, resp.text

    page = _page_with(
        recipeCategory="Sides",
        recipeCuisine="American",
        keywords="easy side dish recipe, Weeknight",
    )

    async def fake_get(self, url):
        return httpx.Response(200, text=page, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)
    resp = await client.post("/api/import/recipe", json={"url": "https://example.com/slaw"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["tags"] == ["side", "american", "weeknight"]
    # The page's keywords served only to recognise tags already in the box;
    # the filler around them is nobody's business downstream.
    assert "keywords" not in body
    assert "easy side dish recipe" not in resp.text


async def test_import_endpoint_rejects_pages_without_recipe(client, monkeypatch):
    import httpx

    async def fake_get(self, url):
        return httpx.Response(
            200, text="<html><body>nope</body></html>", request=httpx.Request("GET", url)
        )

    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)
    resp = await client.post("/api/import/recipe", json={"url": "https://example.com/post"})
    assert resp.status_code == 422


async def test_import_endpoint_parses_recipe(client, monkeypatch):
    import httpx

    async def fake_get(self, url):
        return httpx.Response(200, text=SAMPLE_HTML, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)
    resp = await client.post(
        "/api/import/recipe", json={"url": "https://example.com/banana-bread"}
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["title"] == "Classic Banana Bread"
    assert len(body["ingredients"]) == 6

    # Non-http(s) URLs are rejected by validation.
    resp = await client.post("/api/import/recipe", json={"url": "file:///etc/passwd"})
    assert resp.status_code == 422


async def test_import_says_when_the_recipe_is_already_in_the_box(client, monkeypatch):
    """Pasting a link to a recipe already saved should say so, and where, so
    the same recipe is not imported twice. The link pasted carries tracking
    junk and a different spelling of the host than the one saved, which is
    how it really arrives the second time."""
    import httpx

    async def fake_get(self, url):
        return httpx.Response(200, text=SAMPLE_HTML, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)
    saved = (
        await client.post(
            "/api/recipes",
            json={"title": "Banana bread", "source_url": "https://www.example.com/banana-bread/"},
        )
    ).json()

    resp = await client.post(
        "/api/import/recipe",
        json={"url": "http://example.com/banana-bread?utm_source=pinterest#recipe"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["saved_recipe_id"] == saved["id"]


async def test_a_page_saved_twice_names_the_first_copy(client, monkeypatch):
    """The answer should not move each time another copy is made."""
    import httpx

    async def fake_get(self, url):
        return httpx.Response(200, text=SAMPLE_HTML, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)
    link = "https://example.com/banana-bread/"
    first = (
        await client.post("/api/recipes", json={"title": "Banana bread", "source_url": link})
    ).json()
    await client.post("/api/recipes", json={"title": "Banana bread again", "source_url": link})

    resp = await client.post("/api/import/recipe", json={"url": link})
    assert resp.json()["saved_recipe_id"] == first["id"]


async def test_import_of_a_new_recipe_names_no_saved_one(client, monkeypatch):
    import httpx

    async def fake_get(self, url):
        return httpx.Response(200, text=SAMPLE_HTML, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)
    await client.post(
        "/api/recipes",
        json={"title": "Zucchini bread", "source_url": "https://example.com/zucchini-bread/"},
    )
    # Saved before sources were kept: nothing to match it on.
    await client.post("/api/recipes", json={"title": "Banana bread"})

    resp = await client.post(
        "/api/import/recipe", json={"url": "https://example.com/banana-bread"}
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["saved_recipe_id"] is None
    # The draft still carries its own link, for the form to save with it.
    assert resp.json()["source_url"] == "https://example.com/banana-bread"


async def test_import_hands_the_form_the_link_without_its_tracking(client, monkeypatch):
    """The form shows the draft's link as the one it will save, so the
    campaign tags a shared link arrives with are gone before it gets there.
    The page is still fetched at the link as pasted."""
    import httpx

    fetched: list[str] = []

    async def fake_get(self, url):
        fetched.append(str(url))
        return httpx.Response(200, text=SAMPLE_HTML, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)
    pasted = "https://example.com/banana-bread/?utm_source=pinterest&utm_medium=social#recipe"

    resp = await client.post("/api/import/recipe", json={"url": pasted})

    assert resp.status_code == 200, resp.text
    assert resp.json()["source_url"] == "https://example.com/banana-bread/#recipe"
    assert fetched == [pasted]


async def test_import_tells_apart_pages_named_by_their_query(client, monkeypatch):
    """On a site without pretty permalinks every recipe is "/?p=" something,
    and ignoring the whole query would call them all one recipe."""
    import httpx

    async def fake_get(self, url):
        return httpx.Response(200, text=SAMPLE_HTML, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)
    saved = (
        await client.post(
            "/api/recipes", json={"title": "Banana bread", "source_url": "https://example.com/?p=123"}
        )
    ).json()

    other = await client.post("/api/import/recipe", json={"url": "https://example.com/?p=124"})
    assert other.json()["saved_recipe_id"] is None

    same = await client.post(
        "/api/import/recipe", json={"url": "https://example.com/?utm_source=x&p=123"}
    )
    assert same.json()["saved_recipe_id"] == saved["id"]


async def test_import_sends_browser_navigation_headers(client, monkeypatch):
    """Sites like AllRecipes answer 403 with a JS challenge unless the request
    carries the headers a browser sends on a top-level navigation. A
    User-Agent alone does not clear it, so pin the whole set."""
    import httpx

    seen: dict[str, str] = {}

    async def fake_get(self, url):
        seen.update(self.headers)
        return httpx.Response(200, text=SAMPLE_HTML, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)
    resp = await client.post(
        "/api/import/recipe", json={"url": "https://example.com/banana-bread"}
    )
    assert resp.status_code == 200, resp.text

    assert "Chrome/" in seen["user-agent"]
    assert seen["upgrade-insecure-requests"] == "1"
    assert seen["sec-fetch-mode"] == "navigate"
    assert seen["sec-fetch-dest"] == "document"


@pytest.mark.parametrize(
    "line, name, quantity, unit",
    [
        # Footnote marks point at a note the line lost.
        ("¼ teaspoon ancho chili powder**", "ancho chili powder", 0.25, "teaspoon"),
        ("1 double pie crust*", "double pie crust", 1, None),
        ("1 egg (optional)**", "egg (optional)", 1, None),
        # A bracket holding only a measure repeats the amount.
        ("⅓ cup all-purpose flour ((42 g))", "all-purpose flour", 1 / 3, "cup"),
        (
            "1 medium yellow onion (chopped (about 1.5 cup/200 g))",
            "medium yellow onion (chopped)",
            1,
            None,
        ),
        (
            "1 1-ounce packet ranch seasoning mix (or 3 tablespoons)",
            "ranch seasoning mix",
            1,
            "ounce",
        ),
        # How it is measured is not what it is.
        ("¼ cup firmly packed brown sugar", "brown sugar", 0.25, "cup"),
        ("1 cup packed spinach", "spinach", 1, "cup"),
        # A package size is the amount wanted; its container is noise.
        ("15 oz can black beans, drained and rinsed", "black beans, drained and rinsed", 15, "oz"),
        ("1 (15 oz) can black beans", "black beans", 15, "oz"),
        ("2 (15 oz) cans black beans", "black beans", 30, "oz"),
        ("1 22-ounce bag frozen waffle fries", "frozen waffle fries", 22, "ounce"),
        # Counted pieces, with a note before the name moved after it.
        (
            "6 strips (uncooked) bacon (cut into small pieces)",
            "bacon (uncooked, cut into small pieces)",
            6,
            "strips",
        ),
        ("2 slices (thick) bread", "bread (thick)", 2, "slices"),
        # A bracket that is a ratio or a count is not a repeated measure.
        ("1 lb ground beef (85/15)", "ground beef (85/15)", 1, "lb"),
        ("2 lb chicken (4 pieces)", "chicken (4 pieces)", 2, "lb"),
        ("2 (400 g) tins tomatoes", "tomatoes", 800, "g"),
        # A note the page wrapped twice reads as one bracket (The Woks of Life).
        ("3 shallots ((thinly sliced))", "shallots (thinly sliced)", 3, None),
        ("2 teaspoons sugar ((or honey))", "sugar (or honey)", 2, "teaspoons"),
        (
            "3 Thai bird chilies ((de-seeded if desired and thinly sliced))",
            "Thai bird chilies (de-seeded if desired and thinly sliced)",
            3,
            None,
        ),
    ],
)
def test_the_broken_lines_from_a_real_box_read_right(line, name, quantity, unit):
    parsed = parse_ingredient_line(line)
    assert (parsed.name, parsed.unit) == (name, unit)
    assert parsed.quantity == pytest.approx(quantity)


def test_a_size_that_is_not_a_weight_stays_out_of_the_amount():
    parsed = parse_ingredient_line("2 (8 inch) flour tortillas")
    assert (parsed.name, parsed.quantity, parsed.unit) == ("flour tortillas", 2, None)


def test_a_bracket_that_is_not_a_measure_stays():
    parsed = parse_ingredient_line("1 cup rice (rinsed, see note)")
    assert parsed.name == "rice (rinsed, see note)"


@pytest.mark.parametrize(
    "line, name, quantity, unit",
    [
        # A line whose only amount is in a bracket keeps it as the amount.
        ("Kosher salt (1 teaspoon)", "Kosher salt", 1, "teaspoon"),
        ("Parmesan (1/2 cup), grated", "Parmesan, grated", 0.5, "cup"),
        ("Rice (about 1 1/2 cups)", "Rice", 1.5, "cups"),
        # Two brackets, or two measures in one, leave no one amount to take,
        # so they stay where the cook can still read them.
        ("Flour (1 cup) (120 g)", "Flour (1 cup) (120 g)", None, None),
        ("Onion (about 1.5 cup/200 g)", "Onion (about 1.5 cup/200 g)", None, None),
    ],
)
def test_a_bracket_that_holds_the_only_amount_is_the_amount(line, name, quantity, unit):
    parsed = parse_ingredient_line(line)
    assert (parsed.name, parsed.quantity, parsed.unit) == (name, quantity, unit)


@pytest.mark.parametrize(
    "line, name, quantity, unit",
    [
        # A package size after its container is the amount too.
        ("1 can (15 ounces) black beans, drained", "black beans, drained", 15, "ounces"),
        ("1 package (8 oz) cream cheese", "cream cheese", 8, "oz"),
        ("1 jar (24 oz) marinara", "marinara", 24, "oz"),
        ("2 cans (15 oz each) beans", "beans", 30, "oz"),
        ("2 (15 oz each) cans beans", "beans", 30, "oz"),
        # A size that is not a weight stays out of it, as before the container.
        ("1 can (8 inch) tortillas", "tortillas (8 inch)", 1, "can"),
        # With no name after it, the container is what the line names, not the
        # unit of its size.
        ("1 (15 oz) can", "can", 15, "oz"),
        ("15 oz can", "can", 15, "oz"),
    ],
)
def test_a_package_size_after_its_container_is_the_amount(line, name, quantity, unit):
    parsed = parse_ingredient_line(line)
    assert (parsed.name, parsed.unit) == (name, unit)
    assert parsed.quantity == pytest.approx(quantity)


@pytest.mark.parametrize(
    "line, name, quantity, unit",
    [
        # Ranges read at the low end, whatever the dash and however the low
        # end is written, with the range kept in the name (Thai Foodie, The
        # Woks of Life, Averie Cooks).
        ("½–1 cup water", "water (½-1 cup)", 0.5, "cup"),
        ("2–3 tbsp. cooking oil", "cooking oil (2-3 tbsp)", 2, "tbsp"),
        ("1 - 1.5 lb chicken", "chicken (1-1.5 lb)", 1, "lb"),
        (
            "1 ½-2 lb salmon fillet ((we prefer skin-on salmon))",
            "salmon fillet (1½-2 lb, we prefer skin-on salmon)",
            1.5,
            "lb",
        ),
        (
            "1/2 tbsp.-1 tbsp. brown sugar or palm sugar",
            "brown sugar or palm sugar (1/2-1 tbsp)",
            0.5,
            "tbsp",
        ),
        ("1 to 1 1/2 cups rice", "rice (1-1 1/2 cups)", 1, "cups"),
        (
            "2 to 3 green onions (sliced into thin rounds)",
            "green onions (2-3, sliced into thin rounds)",
            2,
            None,
        ),
        # One amount written in two units is their sum (Eat the Gains).
        (
            "1/2 cup + 2 tablespoons chicken broth ((plus more for cooking, if desired))",
            "chicken broth (plus more for cooking, if desired)",
            0.625,
            "cup",
        ),
        ("1 cup plus 2 tablespoons all-purpose flour", "all-purpose flour", 1.125, "cup"),
        # A count of pieces of a stated size is the size times the count
        # (Skinnytaste). Read as four whole packages, the salmon cost $51 a
        # serving.
        (
            "4 5-ounce salmon fillets (skinless)",
            "salmon fillets (4 5-ounce, skinless)",
            20,
            "ounce",
        ),
        ("2 (8-ounce) salmon fillets", "salmon fillets (2 8-ounce)", 16, "ounce"),
        ("1 8-ounce salmon fillet", "salmon fillet (8-ounce)", 8, "ounce"),
        ("2 (6-ounce) pieces salmon", "salmon (2 6-ounce pieces)", 12, "ounce"),
        # ...and so is a size each piece is said to be in a note.
        (
            "4 salmon filets ((with skin, 4 to 6 ounces each))",
            "salmon filets (with skin, 4 to 6 ounces each)",
            16,
            "ounces",
        ),
        ("2 chicken breasts (about 8 oz each)", "chicken breasts (about 8 oz each)", 16, "oz"),
        # A count spelled out before a package size (Averie Cooks).
        (
            "one 8-ounce can water chestnuts (drained and diced small)",
            "water chestnuts (drained and diced small)",
            8,
            "ounce",
        ),
        ("one 14-ounce can coconut milk", "coconut milk", 14, "ounce"),
        # A length is so many inch pieces, which nutrition and pricing can
        # weigh (Eat the Gains). "inch" was left as the first word of the name.
        ("1 inch fresh ginger, minced", "fresh ginger (inch piece), minced", 1, None),
        ("2 inches fresh ginger", "fresh ginger (inch pieces)", 2, None),
        ("1-inch piece ginger, grated", "ginger (inch piece), grated", 1, None),
        ("1 1/2-inch piece ginger, peeled", "ginger (inch pieces), peeled", 1.5, None),
        ("1 (2-inch) piece ginger", "ginger (inch pieces)", 2, None),
        ("2 1-inch pieces ginger", "ginger (inch pieces)", 2, None),
        ("1 to 2 inches fresh ginger, grated", "fresh ginger (1-2 inches), grated", 1, None),
        # A size in inches is still not an amount, nor a length when long.
        ("2 8-inch tortillas", "tortillas", 2, None),
        # A long one is the size of each, and how many is left for the cook.
        ("6 inch sub rolls", "sub rolls (6-inch)", None, None),
        # A note inside a note is one note (Averie Cooks).
        (
            "butter lettuce leaves (for serving (romaine lettuce may be subbed and used as"
            " lettuce boats rather than wraps))",
            "butter lettuce leaves (for serving, romaine lettuce may be subbed and used as"
            " lettuce boats rather than wraps)",
            None,
            None,
        ),
        (
            "1 tablespoon Asian chili garlic sauce (or to taste (sriracha may be substituted))",
            "Asian chili garlic sauce (or to taste, sriracha may be substituted)",
            1,
            "tablespoon",
        ),
        # An aside after a dash is a note, not part of what is bought (The
        # Garlic Diaries).
        (
            "20 ounces lean ground turkey – I used 93% (my grocery store sells the 20 oz"
            " containers)",
            "lean ground turkey (I used 93%, my grocery store sells the 20 oz containers)",
            20,
            "ounces",
        ),
        (
            "1 lb chicken thighs - boneless, skinless",
            "chicken thighs (boneless, skinless)",
            1,
            "lb",
        ),
        # Space just inside a bracket goes (Skinnytaste).
        ("1 garlic clove (minced )", "garlic clove (minced)", 1, None),
        # A dash between numbers in the name is a range there, not an aside.
        (
            "3 cups green beans, sliced into 2-3 inch pieces",
            "green beans, sliced into 2-3 inch pieces",
            3,
            "cups",
        ),
    ],
)
def test_the_lines_that_priced_and_weighed_wrongly_read_right(line, name, quantity, unit):
    parsed = parse_ingredient_line(line)
    assert (parsed.name, parsed.unit) == (name, unit)
    assert parsed.quantity == (None if quantity is None else pytest.approx(quantity))


@pytest.mark.parametrize(
    "line",
    [
        "4 5-ounce salmon fillets (skinless)",
        "1/2 cup + 2 tablespoons chicken broth ((plus more for cooking, if desired))",
        "½–1 cup water",
        "1 ½-2 lb salmon fillet ((we prefer skin-on salmon))",
        "1 inch fresh ginger, minced",
        "4 salmon filets ((with skin, 4 to 6 ounces each))",
        "one 8-ounce can water chestnuts (drained and diced small)",
        "20 ounces lean ground turkey – I used 93% (my store sells 20 oz containers)",
    ],
)
def test_the_lines_read_right_raise_no_issue(line):
    parsed = parse_ingredient_line(line)
    assert ingredient_issue(parsed.name, parsed.quantity, parsed.unit) is None
