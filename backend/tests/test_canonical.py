import pytest

from app.services.canonical import best_display, canonical_key, clean_display


@pytest.mark.parametrize(
    ("a", "b"),
    [
        # The real-world cases that failed to merge.
        ("eggs", "large eggs, at room temperature"),
        ("onion", "finely diced onion"),
        ("green bell pepper (diced)", "green bell pepper"),
        ("Butter", "butter, melted"),
        ("eggs", "Egg"),
        ("tomatoes", "ripe tomato"),
        ("berries", "berry"),
        ("kosher salt (or to taste)", "Kosher salt"),
        ("lo mein noodles ($1.30)", "lo mein noodles"),
        ("carrots, peeled and chopped", "carrot"),
    ],
)
def test_equivalents_share_a_key(a, b):
    assert canonical_key(a) == canonical_key(b), (canonical_key(a), canonical_key(b))


@pytest.mark.parametrize(
    ("a", "b"),
    [
        # Different purchases must NOT merge.
        ("ground cinnamon", "cinnamon sticks"),
        ("green bell pepper", "red bell pepper"),
        ("evaporated milk", "milk"),
        ("olive oil", "sesame oil"),
        ("hummus", "hummu"),
    ],
)
def test_distinct_items_keep_distinct_keys(a, b):
    assert canonical_key(a) != canonical_key(b)


def test_prep_only_name_survives():
    # A name made entirely of prep words shouldn't canonicalize to nothing.
    assert canonical_key("diced") != ""


def test_singular_s_exceptions():
    assert canonical_key("couscous") == "couscous"
    assert canonical_key("hummus") == "hummus"
    assert canonical_key("asparagus") == "asparagus"


def test_clean_display_strips_leading_optional():
    assert clean_display("optional: pecans or walnuts") == "pecans or walnuts"
    assert canonical_key("optional: pecans or walnuts") == canonical_key("pecans or walnuts")


def test_clean_display_strips_annotations():
    assert (
        clean_display("evaporated milk (1 can, or 1 1/3 cups milk)")
        == "evaporated milk"
    )
    assert clean_display("large eggs, at room temperature") == "large eggs"
    assert clean_display("lo mein noodles ($1.30)") == "lo mein noodles"


def test_clean_display_strips_nested_annotations():
    """Budget Bytes nests a gram weight inside the note carrying the price.
    Stopping at the first closing bracket left the price on the shopping list
    as part of the item's name - "onion $0.72)" - and keyed it that way too."""
    assert clean_display("onion (small dice, (265 g, 2 cups) $0.72)") == "onion"
    assert canonical_key("onion (small dice, (265 g, 2 cups) $0.72)") == "onion"
    assert (
        clean_display("chipotle pepper in adobo sauce (finely chopped, (50 g) $0.41)")
        == "chipotle pepper in adobo sauce"
    )
    # An unbalanced bracket is left alone rather than guessed at.
    assert clean_display("garlic cloves (minced") == "garlic cloves (minced"


def test_nested_annotations_merge_with_the_plain_name():
    """The whole point: the annotated line and the plain one are one item."""
    assert canonical_key("garlic cloves (minced (9 g, 1 heaping Tbsp) $0.18)") == (
        canonical_key("garlic cloves")
    )


def test_accents_do_not_split_the_key():
    """The key is tokenized on [a-z0-9-], which splits *on* an accented letter
    rather than keeping it: "jalapeño" keyed as "jalape-o", merging with
    nothing and searching for nothing."""
    assert canonical_key("jalapeño") == "jalapeno"
    assert canonical_key("jalapeño") == canonical_key("jalapenos")
    assert canonical_key("crème fraîche") == canonical_key("creme fraiche")
    # Display keeps them: only the merge key is folded.
    assert clean_display("jalapeño (deseeded)") == "jalapeño"


def test_best_display_prefers_shortest_variant():
    assert best_display(["large eggs, at room temperature", "eggs"]) == "eggs"
    assert best_display(["finely diced onion", "onion"]) == "onion"


def test_best_display_drops_prep_words_from_single_variant():
    assert best_display(["finely diced onion"]) == "onion"
    assert best_display(["green bell pepper (diced)"]) == "green bell pepper"
    # Words that change what you buy stay.
    sausage = ["ground pork sausage (cooked, crumbled, and drained)"]
    assert best_display(sausage) == "ground pork sausage"


def test_a_comma_inside_the_name_does_not_cut_it_short():
    """"boneless, skinless chicken breasts" is one name; keeping only the
    part before the comma priced a recipe as "boneless"."""
    name = "boneless, skinless chicken breasts"
    assert clean_display(name) == "boneless skinless chicken breasts"
    assert canonical_key(name) == "boneless-skinless-chicken-breast"
    # A real prep note after the comma is still dropped.
    assert clean_display("chicken breasts, cut into strips") == "chicken breasts"


def test_packing_words_are_not_the_ingredient():
    """"firmly packed brown sugar" is brown sugar."""
    assert canonical_key("firmly packed brown sugar") == "brown-sugar"


@pytest.mark.parametrize(
    ("name", "key"),
    [
        # A prep word that is part of what is bought stays in the key.
        ("hot sauce", "hot-sauce"),
        ("Hot Sauce", "hot-sauce"),
        ("hot dogs", "hot-dog"),
        ("medium grain white rice", "medium-grain-white-rice"),
        ("small curd cottage cheese", "small-curd-cottage-cheese"),
        ("crushed red pepper", "crushed-red-pepper"),
        ("crushed red pepper flakes", "crushed-red-pepper-flake"),
        ("crushed tomatoes", "crushed-tomato"),
        # And the same words still go where they are only preparation.
        ("large eggs", "egg"),
        ("warm water", "water"),
        ("hot water", "water"),
        ("minced garlic", "garlic"),
        ("crushed garlic", "garlic"),
        ("2 large hot dogs", "2-hot-dog"),
        ("medium onion", "onion"),
        ("small red potatoes", "red-potato"),
    ],
)
def test_a_prep_word_that_names_the_item_is_kept(name, key):
    """"hot" is preparation in "hot water" and the item in "hot sauce". Dropped
    everywhere, "hot sauce" keyed as "sauce", and a staple of hot sauce
    covered every sauce; "crushed red pepper" (the flakes) keyed as the bell
    pepper "red pepper"."""
    assert canonical_key(name) == key


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("hot sauce", "sauce"),
        ("crushed red pepper", "red pepper"),
        ("crushed tomatoes", "tomatoes"),
        ("hot dogs", "dogs"),
    ],
)
def test_a_compound_name_does_not_merge_with_its_last_word(a, b):
    assert canonical_key(a) != canonical_key(b)


def test_best_display_keeps_a_compound_name_whole():
    assert best_display(["hot dogs"]) == "hot dogs"
    assert best_display(["medium grain white rice"]) == "medium grain white rice"
    assert best_display(["finely chopped hot peppers"]) == "hot peppers"


@pytest.mark.parametrize(
    ("plural", "key"),
    [
        ("chilies", "chili"),
        ("dried red chilies", "dried-red-chili"),
        ("chilis", "chili"),
        ("kiwis", "kiwi"),
        ("thai basil leaves", "thai-basil-leaf"),
        ("fresh mint leaves", "fresh-mint-leaf"),
        ("kaffir lime leaves", "kaffir-lime-leaf"),
        ("bay leaves", "bay-leaf"),
        ("loaves", "loaf"),
        ("pies", "pie"),
        ("cookies", "cookie"),
        ("brownies", "brownie"),
        ("berries", "berry"),
        ("anchovies", "anchovy"),
        ("olives", "olive"),
        ("cloves", "clove"),
        ("chives", "chive"),
        ("tomatoes", "tomato"),
        ("peaches", "peach"),
        ("radishes", "radish"),
        ("pastis", "pastis"),
    ],
)
def test_irregular_plurals_find_their_singular(plural, key):
    """"chilies" keyed as "chily" and "leaves" as "leave", so "thai basil
    leaves" was "thai-basil-leave" and "chili" and "chilies" never met."""
    assert canonical_key(plural) == key


def test_singular_and_plural_of_an_irregular_word_merge():
    assert canonical_key("bay leaf") == canonical_key("bay leaves")
    assert canonical_key("chili") == canonical_key("chilies")
    assert canonical_key("cookie") == canonical_key("cookies")


@pytest.mark.parametrize(
    ("name", "key"),
    [
        ("hot chili oil- to taste (or sriracha)", "hot-chili-oil"),
        ("salt - to taste", "salt"),
        ("chicken thighs -", "chicken-thigh"),
        ("-onion", "onion"),
        ("half-and-half", "half-and-half"),
    ],
)
def test_a_dash_against_a_word_is_not_part_of_it(name, key):
    """"hot chili oil- to taste" keyed as "hot-chili-oil-": a dash is kept
    inside a word ("half-and-half"), so one left at a word's end was kept
    too, and the key matched nothing and could not be opened."""
    assert canonical_key(name) == key
