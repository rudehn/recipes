"""Reading Kroger's size strings, and what the recipe asks for.

Sizes are free text written for a shelf label, not for a parser, so the risk
worth covering is a confident misreading: a size that comes back wrong is
used to choose a package, while one that comes back unknown simply falls back
to the older ranking.
"""

import pytest

from app.services.amount import COUNT, VOLUME, WEIGHT, amount
from app.services.kroger.products import Product
from app.services.kroger.units import as_weight, fit, measure_of, parse_size, to_cents
from app.services.weights import by_default, table_grams_per_cup


def shelf(size: str, sold_by: str = "UNIT", produce: bool = False) -> Product:
    """A product as far as fitting it goes: its size, how it is sold, and
    whether it is produce, which is what says a count of it is the recipe's
    piece and that it can be bought loose."""
    return Product(
        product_id="p", upc="u", description="", brand="", size=size, sold_by=sold_by,
        regular=None, promo=None, aisle="", categories=("Produce",) if produce else (),
    )


@pytest.mark.parametrize(
    ("size", "dimension", "base"),
    [
        ("5 lb", WEIGHT, 2267.96),
        ("36 oz", WEIGHT, 1020.58),
        ("1 lb", WEIGHT, 453.592),
        ("16 ounce", WEIGHT, 453.592),
        ("2.25 oz", WEIGHT, 63.79),
        ("500 g", WEIGHT, 500.0),
        ("1 kg", WEIGHT, 1000.0),
        ("16.9 fl oz", VOLUME, 499.79),
        ("1 qt", VOLUME, 946.353),
        ("1 pt", VOLUME, 473.176),
        ("12 ct", COUNT, 12.0),
        ("1 each", COUNT, 1.0),
    ],
)
def test_sizes_are_read_into_a_comparable_base(size, dimension, base):
    found = parse_size(size)
    assert found is not None
    assert [p.dimension for p in found.parts] == [dimension]
    assert found.part(dimension).base == pytest.approx(base, rel=1e-3)


@pytest.mark.parametrize(
    "size",
    [
        "",
        "assorted",
        "lb",
        # A container says what it comes in, not how much.
        "2 cans",
        # Two parts that disagree about one package.
        "1 lb / 20 oz",
        # Two counts of different pieces.
        "8 ct / 4 sticks",
    ],
)
def test_a_size_that_cannot_be_read_is_refused_rather_than_guessed(size):
    assert parse_size(size) is None


def test_a_weight_and_a_volume_are_not_comparable():
    """A pound of flour and two cups of it need a density to relate, which is
    not this module's business."""
    assert parse_size("1 lb").parts[0].dimension != parse_size("1 qt").parts[0].dimension


def test_a_volume_becomes_a_weight_when_the_density_is_known():
    """The bridge recipes need and shops do not have: two cups of flour is
    250 g, which a five pound bag can be compared with."""
    two_cups = amount(2, "cup")
    flour = as_weight(two_cups, by_default("all-purpose-flour").per_cup())
    assert flour.base == pytest.approx(250, rel=1e-3)
    # Sugar is heavier than flour by half again, which is the whole reason a
    # single conversion factor cannot work.
    sugar = as_weight(two_cups, by_default("granulated-sugar").per_cup())
    assert sugar.base == pytest.approx(400, rel=1e-3)


def test_a_weight_passes_through_unchanged():
    assert as_weight(amount(1, "lb"), 125.0).base == pytest.approx(453.592, rel=1e-3)


def test_a_volume_without_a_density_stays_unconvertible():
    """Assuming an unknown ingredient weighs the same as water is exactly the
    guess this is here to avoid."""
    assert as_weight(amount(2, "cup"), None) is None


def test_a_count_never_becomes_a_weight():
    """A dozen eggs weighs nothing in particular."""
    assert as_weight(amount(12, None), 125.0) is None


def test_the_kitchen_table_is_read_by_walking_the_name_down():
    assert table_grams_per_cup("all-purpose-flour") == 125.0
    # Falls back through its family rather than failing.
    assert table_grams_per_cup("unbleached-bread-flour") == 127.0
    assert table_grams_per_cup("organic-whole-wheat-flour") == 120.0
    # The specific entry beats the general one it would otherwise fall back to.
    assert table_grams_per_cup("brown-sugar") != table_grams_per_cup("sugar")


def test_an_unlisted_ingredient_has_no_density():
    """Better no answer than a made-up one: without it the caller falls back
    to ranking that does not need a density."""
    assert by_default("saffron").per_cup() is None
    assert by_default("").per_cup() is None


def test_a_rate_is_never_charged_below_one_of_its_own_unit():
    """A teaspoon of a $10.99/lb item costs eleven cents by arithmetic, and
    you cannot buy five grams of bacon. Unfloored, that made brown-sugar-cured
    bacon the cheapest way to buy a teaspoon of brown sugar."""
    teaspoon = amount(1, "tsp")
    assert fit(shelf("1 lb", "WEIGHT"), teaspoon, "brown-sugar").cost(10.99) == pytest.approx(10.99)


def test_a_rate_still_scales_up_past_its_unit():
    three_pounds = amount(3, "lb")
    assert fit(shelf("1 lb", "WEIGHT"), three_pounds, "").cost(4.49) == pytest.approx(13.47)


@pytest.mark.parametrize(
    ("need", "size", "expected"),
    [
        # Twelve pounds against a five pound bag is three bags.
        (amount(12, "lb"), "5 lb", 3),
        (amount(5, "lb"), "5 lb", 1),
        # Less than a package is still a package.
        (amount(2, "cup"), "5 lb", 1),
        # Counts of different things. Six cloves against a "1 ct" bulb is one
        # bulb; multiplying would buy six.
        (amount(6, None), "1 ct", 1),
        # A volume against a volume needs no density at all.
        (amount(6, "quart"), "1 gal", 2),
        # And a volume against a weight is one package when there is none.
        (amount(24, "cup"), "5 lb", 1),
        # A weight-sold rate rounds up where the price does not: there is no
        # way to order 1.4 lb through this API.
        (amount(1.4, "lb"), "1 lb", 2),
        # Nothing readable to divide by.
        (None, "5 lb", 1),
        (amount(12, "lb"), "3 ct / 1 lb", 1),
    ],
)
def test_how_many_packages_cover_the_week(need, size, expected):
    """The counting half of `cost`, on the same relation: the quantity
    ordered has to be the quantity that was priced."""
    assert fit(shelf(size), need, "").packages == expected


def test_an_unrelated_amount_is_one_whole_package_and_no_share():
    unrelated = fit(shelf("1 bunch"), amount(2, None), "parsley")
    assert not unrelated.sized
    assert unrelated.packages == 1
    assert unrelated.cost(1.29) == 1.29
    assert unrelated.share(1.29) is None


def test_a_volume_of_a_known_ingredient_is_weighed_before_it_is_counted():
    """Twenty-four cups of flour is three kilos and a five pound bag holds
    two and a quarter, so two bags. The density comes from the ingredient's
    name, the same way the ranking found it."""
    assert fit(shelf("5 lb"), amount(24, "cup"), "all-purpose-flour").packages == 2
    assert fit(shelf("5 lb"), amount(24, "cup"), "flour").cost(2.59) == pytest.approx(5.18)


def test_a_count_is_only_a_count_of_the_same_thing():
    """Twenty eggs against a dozen is two cartons. Six cloves against a bulb
    is still one bulb: garlic is not on the list of things a recipe counts
    in the shop's own pieces, and that list is the whole rule."""
    assert fit(shelf("12 ct"), amount(20, None), "egg").packages == 2
    assert fit(shelf("12 ct"), amount(20, None), "large-brown-egg").packages == 2
    assert fit(shelf("1 ct"), amount(6, None), "garlic-clove").packages == 1


@pytest.mark.parametrize(
    ("money", "expected"),
    [
        # 1.5 lb of chicken at $4.49 a pound. `round` answers 6.73, because
        # the float under 6.735 is a hair below it.
        (6.735, 6.74),
        # What actually arrives: 1.5 lb of chicken at $4.49/lb, after the
        # ratio behind it came out as 1.4999999999999998.
        (6.734999999999999, 6.74),
        (0.005, 0.01),
        (2.345, 2.35),
        (1.0, 1.0),
    ],
)
def test_money_rounds_the_way_a_till_does(money, expected):
    assert to_cents(money) == expected


def test_a_count_compares_when_the_product_is_a_piece_of_produce():
    """The curated list is one way for a count to count; a product that is
    a single piece of produce is the other, and the product says so."""
    assert fit(shelf("1 each"), amount(3, None), "avocado").packages == 1
    assert fit(shelf("1 each", produce=True), amount(3, None), "avocado").packages == 3


def test_a_recipe_uses_a_share_of_a_package_not_the_whole():
    """Two cups of flour is 250 g of a five pound bag, so 11% of its price.
    A rate has no floor here: a costing is not a purchase."""
    assert fit(shelf("5 lb"), amount(2, "cup"), "flour").share(2.59) == (
        pytest.approx(0.2855, rel=1e-3)
    )
    teaspoon = amount(1, "tsp")
    assert fit(shelf("1 lb", "WEIGHT"), teaspoon, "brown-sugar").share(10.99) == (
        pytest.approx(0.111, rel=1e-2)
    )


def test_vegetables_have_a_density_too():
    """Nine cups of corn against a 10 oz can was one can for want of a
    number: USDA's 145 g a cup makes it five."""
    assert fit(shelf("10 oz"), amount(9, "cup"), "corn-kernel").packages == 5
    assert fit(shelf("10 oz"), amount(3, "cup"), "raw-corn-kernel").packages == 2


def test_a_counted_ingredient_is_weighed_against_a_shelf_priced_by_weight():
    """One jalapeno against loose peppers at $1.99 a pound was costed the
    whole pound, because a count and a weight could not be related. USDA
    weighs a jalapeno at 14 g, so the recipe uses 3% of that pound."""
    pound = shelf("1 lb", "WEIGHT")
    assert by_default("jalapeno").per_piece() == pytest.approx(14.0)
    assert fit(pound, amount(1, None), "jalapeno").share(1.99) == (
        pytest.approx(0.0614, abs=0.0005)
    )
    # It is the recipe's piece that is weighed, so three cloves are 9 g.
    assert fit(pound, amount(3, None), "garlic-clove").share(2.99) == (
        pytest.approx(2.99 * 9 / 453.592, rel=1e-3)
    )
    # Buying rounds up to the rate's own unit unless the product is loose.
    assert fit(pound, amount(1, None), "jalapeno").cost(1.99) == pytest.approx(1.99)


def test_a_shelf_count_is_never_weighed_as_the_recipes_piece():
    """A "1 ct" of garlic is a bulb, and weighing it as a clove would make a
    pound of garlic a hundred and fifty bulbs. It is weighed as a bulb, so a
    pound is ten. A count nothing knows the shop's piece of stays unweighed."""
    assert fit(shelf("1 ct"), amount(1, "lb"), "garlic").packages == 10
    jar = fit(shelf("1 ct"), amount(1, "lb"), "garlic-powder")
    assert jar.packages == 1
    assert jar.share(0.79) is None


def test_a_count_with_no_known_piece_weight_stays_unrelated():
    assert fit(shelf("1 oz", "WEIGHT"), amount(2, None), "saffron").share(9.99) is None


def test_loose_produce_costs_what_is_bought_not_a_whole_unit():
    """One jalapeno is 14 g of peppers sold loose at $1.99 a pound. The floor
    is for what a shop will not sell smaller - five grams of bacon - and a
    single pepper off the pile is exactly what it will."""
    one = amount(1, None)
    loose = fit(shelf("1 lb", "WEIGHT", produce=True), one, "jalapeno")
    assert loose.cost(1.99) == pytest.approx(1.99 * 14 / 453.592)
    # Packaged and sold by weight, the floor stands.
    teaspoon = amount(1, "tsp")
    assert fit(shelf("1 lb", "WEIGHT"), teaspoon, "brown-sugar").cost(10.99) == (
        pytest.approx(10.99)
    )
    # And an order is still for at least one: no cart takes 14 g.
    assert loose.packages == 1


def test_a_bunch_of_produce_is_not_one_of_what_the_recipe_counts():
    """Kroger sells green onions as "1 each", meaning a bunch, and a recipe
    counts them one stalk at a time. Four of them bought four bunches, the
    same mistake as counting garlic cloves as bulbs, so the count is refused
    and the line falls back to one bunch."""
    four = amount(4, None)
    bunch = shelf("1 each", produce=True)
    assert fit(bunch, four, "green-onion").packages == 1
    assert fit(bunch, four, "scallion").packages == 1
    # An avocado is still one avocado.
    assert fit(bunch, four, "avocado").packages == 4


def test_a_count_of_garlic_is_of_cloves_even_when_the_name_does_not_say_so():
    """An owner who merges "garlic clove" into "garlic" leaves a key with no
    "clove" in it, and "3 garlic cloves" was costed and ordered as three
    bulbs. Nutrition weighs those three as cloves, 9 g, and a bulb is 50."""
    three = fit(shelf("1 ct", produce=True), amount(3, None), "garlic")
    assert three.packages == 1
    assert three.share(0.79) == pytest.approx(0.79 * 9 / 50)
    # Enough cloves is still more than one bulb.
    assert fit(shelf("1 ct", produce=True), amount(20, None), "garlic").packages == 2


# --------------------------------------------------- compound package sizes ---


def test_a_compound_size_is_read_part_by_part():
    """"4 sticks / 16 oz" is four sticks and a pound, and a trailing "2 pk"
    doubles both."""
    butter = parse_size("4 sticks / 16 oz")
    assert butter.part("stick").base == 4
    assert butter.part(WEIGHT).base == pytest.approx(453.592, rel=1e-3)
    big_deal = parse_size("4 sticks / 16 oz / 2 pk")
    assert big_deal.part("stick").base == 8
    assert big_deal.part(WEIGHT).base == pytest.approx(907.18, rel=1e-3)
    tortillas = parse_size("8 ct / 20 oz")
    assert tortillas.part(COUNT).base == 8
    assert parse_size("6 pc / 12 oz").part(COUNT).base == 6
    assert parse_size("1 lb / 4 ct").part(COUNT).base == 4


def test_a_recipe_uses_a_share_of_a_package_of_sticks():
    """A stick of butter against "4 sticks / 16 oz" is a quarter of it, and
    two tablespoons are an eighth of a stick. Both were the whole $3.29 box,
    because a compound size could not be read."""
    butter = shelf("4 sticks / 16 oz")
    assert fit(butter, measure_of(1, "stick"), "butter").share(3.29) == pytest.approx(0.8225)
    two_tbsp = fit(butter, measure_of(2, "tbsp"), "butter").share(3.29)
    assert two_tbsp == pytest.approx(3.29 * 28.375 / 453.592, rel=0.01)
    # Twice the box, half the share of each.
    big_deal = shelf("4 sticks / 16 oz / 2 pk")
    assert fit(big_deal, measure_of(1, "stick"), "butter").share(6.29) == pytest.approx(6.29 / 8)
    assert fit(butter, measure_of(10, "sticks"), "butter").packages == 3


def test_a_count_and_a_weight_fit_whichever_the_recipe_asks_in():
    """Four tortillas are half of eight; buns count the same way; slices of
    cheese are slices of the pack."""
    assert fit(shelf("8 ct / 20 oz"), amount(4, None), "flour-tortilla").share(2.39) == (
        pytest.approx(1.195)
    )
    assert fit(shelf("8 ct / 12 oz"), amount(2, None), "hamburger-bun").share(1.99) == (
        pytest.approx(0.4975)
    )
    cheese = shelf("8 slices / 6 oz")
    assert fit(cheese, measure_of(2, "slices"), "cheddar-cheese").share(2.0) == pytest.approx(0.5)
    # Four ounces of it is two thirds of the pack.
    assert fit(cheese, amount(4, "oz"), "cheddar-cheese").share(2.0) == pytest.approx(4 / 3)


def test_the_ingredients_own_piece_says_whose_weight_a_compound_size_gives():
    """"8 ct / 4 oz" of burger patties is eight four-ounce patties, and "4
    sticks / 16 oz" is a pound of butter shared four ways: the same shape,
    opposite arithmetic. What one piece weighs decides."""
    butter = parse_size("4 sticks / 16 oz").settled(by_default("butter"))
    assert butter.part(WEIGHT).base == pytest.approx(453.592, rel=1e-3)
    # A flour tortilla is some 30-120 g, so eight of them weigh 20 oz in all.
    tortillas = parse_size("8 ct / 20 oz").settled(by_default("flour-tortilla"))
    assert tortillas.part(WEIGHT).base == pytest.approx(567, rel=1e-2)


def test_a_compound_weight_nothing_can_settle_is_not_used():
    """"3 ct / 1 lb" is three one-pound packs, and nothing about ground beef
    says what one piece of it weighs. So the pound is not read at all, and
    twelve pounds of it is one package for want of an answer, not twelve."""
    packs = parse_size("3 ct / 1 lb").settled(by_default("ground-beef"))
    assert packs.part(WEIGHT) is None
    assert not fit(shelf("3 ct / 1 lb"), amount(1, "lb"), "ground-beef").sized


def test_a_produce_piece_is_weighed_when_it_is_the_recipes_whole_piece():
    """A cup of diced mango against mangoes sold one at a time: USDA weighs
    a mango at 336 g and a cup of it at 165 g, so the cup is half a mango.
    A garlic bulb is still never weighed as a clove, but as a bulb."""
    mango = shelf("1 ct", produce=True)
    assert fit(mango, amount(1, "cup"), "mango").share(1.69) == pytest.approx(1.69 * 165 / 336)
    bulb = shelf("1 ct", produce=True)
    assert fit(bulb, amount(1, "tbsp"), "garlic").share(1.0) == pytest.approx(8.5 / 50)


@pytest.mark.parametrize(
    ("quantity", "unit", "dimension", "base"),
    [
        (1, "stick", "stick", 1),
        (2, "Slices", "slice", 2),
        (6, "ears", "ear", 6),
        (3, "pieces", COUNT, 3),
        # A pinch is a sixteenth of a teaspoon, as a kitchen means it.
        (1, "pinch", VOLUME, amount(1, "tsp").base / 16),
    ],
)
def test_a_recipe_piece_is_read_as_a_dimension_of_its_own(quantity, unit, dimension, base):
    found = measure_of(quantity, unit)
    assert found.dimension == dimension
    assert found.base == pytest.approx(base)


def test_a_container_is_still_not_an_amount():
    assert measure_of(2, "cans") is None
    assert measure_of(None, "stick") is None


# ------------------------------------------- the amount a recipe really uses ---


def test_a_spoon_of_a_seasoning_blend_is_weighed_against_its_jar():
    """Two teaspoons of burger seasoning were costed as the whole 6 oz jar,
    $5.48, because nothing said what a teaspoon of a blend weighs. Blends
    have no USDA food, so the kitchen table answers by family."""
    jar = shelf("6 oz")
    two_tsp = amount(2, "tsp")
    share = fit(jar, two_tsp, "burger-seasoning").share(5.48)
    assert share == pytest.approx(5.48 * 2 * 140 / 48 / 170.1, rel=0.02)
    assert fit(shelf("2 oz"), two_tsp, "italian-seasoning").sized
    assert fit(shelf("5 oz"), amount(0.5, "tsp"), "tajin").share(3.79) < 0.1
    assert fit(shelf("17.63 oz"), amount(2, "tbsp"), "gochujang").share(5.99) < 0.7
    assert fit(shelf("1 oz"), amount(3, "tbsp"), "ranch-seasoning-mix").sized


def test_an_egg_white_is_one_egg_of_the_carton():
    assert fit(shelf("18 ct"), amount(1, None), "egg-white").share(2.98) == (
        pytest.approx(2.98 / 18)
    )
    assert fit(shelf("12 ct"), amount(3, None), "egg-yolk").packages == 1


@pytest.mark.parametrize(
    ("key", "need", "shop", "fraction"),
    [
        # Two cloves of a bulb of some ten.
        ("garlic", measure_of(2, "cloves"), "1 ct", 6 / 50),
        ("garlic-clove", amount(2, None), "1 ct", 6 / 50),
        # Minced garlic by the spoon is weighed and set against the bulb.
        ("garlic", amount(2, "tsp"), "1 ct", 136 * 2 / 48 / 50),
        # A quarter cup of chopped cilantro out of a bunch.
        ("cilantro", amount(0.25, "cup"), "1 ct", 4 / 70),
        # Sliced green onions out of a bunch sold as "1 each".
        ("green-onion", amount(0.25, "cup"), "1 each", 25 / 100),
        # The zest of two thirds of a lemon.
        ("lemon-zest", amount(2, "tsp"), "1 each", 4 / 6),
    ],
)
def test_a_part_of_what_the_shop_sells_whole_is_a_share_of_it(key, need, shop, fraction):
    """A bulb of garlic, a bunch of herbs, the zest of a lemon: the shop
    counts the whole and the recipe measures a part. What the shop's piece
    gives of the ingredient relates the two, so two cloves cost a share of
    the bulb instead of the bulb."""
    costed = fit(shelf(shop, produce=True), need, key)
    assert costed.share(1.0) == pytest.approx(fraction, rel=0.1)
    assert costed.packages == 1


def test_a_count_of_packs_is_settled_by_what_the_shops_piece_weighs():
    """"6 ct / 3 oz" ramen is six three-ounce blocks: nine ounces is half."""
    ramen = shelf("6 ct / 3 oz")
    assert fit(ramen, amount(9, "oz"), "ramen-noodle").share(3.19) == pytest.approx(3.19 / 2)


# ------------------------------------------------- a size read two ways ---


@pytest.mark.parametrize(
    "size",
    ["net wt 16 oz (1 lb)", "Net Wt. 16 oz (1 lb)", "net weight 16 oz", "16 oz (454 g)"],
)
def test_a_net_weight_prefix_and_a_second_reading_that_agrees_are_read(size):
    found = parse_size(size)

    assert found is not None
    assert [p.dimension for p in found.parts] == [WEIGHT]
    assert found.parts[0].base == pytest.approx(453.592, rel=1e-3)


@pytest.mark.parametrize("size", ["net wt 16 oz (2 lb)", "16 oz (20 oz)"])
def test_a_second_reading_that_disagrees_refuses_the_size(size):
    assert parse_size(size) is None


@pytest.mark.parametrize("size", ["12 ct (2 pk)", "16 oz (1 pt)"])
def test_a_bracket_that_is_not_the_same_kind_of_reading_is_ignored(size):
    assert parse_size(size) is not None


def test_a_stalk_against_one_count_stays_unsized():
    """The size reading does not turn a shop's count into the recipe's piece."""
    rhubarb = fit(shelf("1 ct", produce=True), measure_of(2, "stalk"), "rhubarb")

    assert rhubarb.sized is False


# --------------------------------------------- a price of nothing (Kroger) ---


def _raw_product(**price):
    return {"productId": "1", "upc": "1", "items": [{"price": price}]}


def test_a_promo_of_zero_or_less_is_no_promo():
    from app.services.kroger.products import _product

    for promo in (0, 0.0, -1.5):
        product = _product(_raw_product(regular=4.0, promo=promo))
        assert product.promo is None
        assert product.price == 4.0


def test_a_price_of_zero_is_no_price():
    from app.services.kroger.products import _product

    product = _product(_raw_product(regular=0, promo=0))
    assert product.price is None
