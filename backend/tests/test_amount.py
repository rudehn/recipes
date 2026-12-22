"""The one vocabulary of units: how an amount is read, wherever it is read."""

import json
from pathlib import Path

import pytest

from app.services.amount import (
    COUNT,
    UNIT_WORDS,
    VOLUME,
    WEIGHT,
    amount,
    display,
    is_container,
    is_unit,
    unit,
    written,
    written_all,
)
from app.services.lint import ingredient_issue
from app.services.recipe_import import parse_ingredient_line


@pytest.mark.parametrize(
    ("written", "canonical", "dimension", "base"),
    [
        # Plurals, abbreviations, capitals and dots are the same unit.
        ("cup", "cup", VOLUME, 236.588),
        ("Cups", "cup", VOLUME, 236.588),
        ("c", "cup", VOLUME, 236.588),
        ("tablespoons", "tbsp", VOLUME, 14.7868),
        ("Tbs.", "tbsp", VOLUME, 14.7868),
        ("tsps", "tsp", VOLUME, 4.92892),
        ("quart", "qt", VOLUME, 946.353),
        ("quarts", "qt", VOLUME, 946.353),
        ("qt.", "qt", VOLUME, 946.353),
        ("pints", "pt", VOLUME, 473.176),
        ("gallons", "gal", VOLUME, 3785.41),
        ("fl oz", "fl oz", VOLUME, 29.5735),
        ("fl. oz.", "fl oz", VOLUME, 29.5735),
        ("fluid ounces", "fl oz", VOLUME, 29.5735),
        ("litres", "l", VOLUME, 1000.0),
        ("ounces", "oz", WEIGHT, 28.3495),
        ("lbs", "lb", WEIGHT, 453.592),
        ("pounds", "lb", WEIGHT, 453.592),
        ("grams", "g", WEIGHT, 1.0),
        ("kgs", "kg", WEIGHT, 1000.0),
        ("12 ct", None, None, None),
        ("ct", "ct", COUNT, 1.0),
        ("each", "each", COUNT, 1.0),
        ("dozen", "dozen", COUNT, 12.0),
    ],
)
def test_every_spelling_of_a_unit_reads_alike(written, canonical, dimension, base):
    if canonical is None:
        assert amount(1, written) is None
        return
    assert unit(written) == canonical
    found = amount(1, written)
    assert found.dimension == dimension
    assert found.base == pytest.approx(base, rel=1e-4)


@pytest.mark.parametrize(
    ("need", "package", "ratio"),
    [
        ((2, "quarts"), (32, "fl oz"), 2),
        ((1, "gallon"), (4, "qt"), 1),
        ((2, "cups"), (1, "pt"), 1),
        ((3, "tsp"), (1, "tbsp"), 1),
        ((16, "oz"), (1, "lb"), 1),
    ],
)
def test_us_measures_are_exact_against_each_other(need, package, ratio):
    """Two quarts is exactly two 32 fl oz cartons. Rounded separately, a
    quart came out a hair over 32 fl oz, and the list ordered three."""
    assert amount(*need).base / amount(*package).base == ratio


@pytest.mark.parametrize(
    ("written", "canonical"),
    [
        ("cloves", "clove"),
        ("pinches", "pinch"),
        ("bunches", "bunch"),
        ("boxes", "box"),
        ("cans", "can"),
        ("sprigs", "sprig"),
        ("pcs", "piece"),
    ],
)
def test_a_unit_that_is_not_a_measure_is_still_one_unit(written, canonical):
    """"2 cloves" and "1 clove" add up on the list, though neither is an
    amount a package can be measured against."""
    assert unit(written) == canonical
    assert amount(2, written) is None


def test_an_unknown_unit_is_kept_as_written_and_measures_nothing():
    assert unit("Handfuls") == "handfuls"
    assert amount(1, "handfuls") is None


def test_an_e_s_plural_is_only_read_after_a_sibilant():
    """"tubes" is not a plural of "tub", nor "canes" of "can"."""
    assert unit("tubes") == "tubes"
    assert unit("canes") == "canes"
    assert "canes" not in UNIT_WORDS


def test_an_amount_with_no_unit_is_a_count():
    """"2 eggs" is two items, which is how a dozen is sold."""
    for blank in (None, "", "  "):
        found = amount(2, blank)
        assert found.dimension == COUNT
        assert found.base == 2


@pytest.mark.parametrize("quantity", [None, 0, -1])
def test_a_missing_or_empty_amount_is_no_amount(quantity):
    assert amount(quantity, "lb") is None


def test_containers_in_any_spelling():
    assert is_container("Cans")
    assert is_container("jar")
    assert not is_container("cup")
    assert not is_container(None)


def test_unit_words_hold_every_single_word_spelling():
    for word in ("quarts", "qt", "tbsps", "pinches", "cans", "dozen"):
        assert word in UNIT_WORDS
        assert is_unit(word)
    assert not is_unit("ripe")


@pytest.mark.parametrize(
    ("canonical", "total", "printed"),
    [
        ("cup", 1, "cup"),
        ("cup", 3, "cups"),
        ("pinch", 2, "pinches"),
        ("bunch", 2, "bunches"),
        ("box", 2, "boxes"),
        ("clove", 4, "cloves"),
        ("tbsp", 2, "tbsp"),
        ("qt", 2, "qt"),
        ("dozen", 2, "dozen"),
        ("handfuls", 2, "handfuls"),
    ],
)
def test_a_unit_prints_with_its_plural(canonical, total, printed):
    assert display(canonical, total) == printed


# The frontend's quantity.test.ts reads the same file, so the recipe page and
# the grocery list cannot come to write one amount two ways.
AMOUNTS = json.loads((Path(__file__).parent / "fixtures" / "amounts.json").read_text())


@pytest.mark.parametrize(("total", "canonical", "text"), AMOUNTS)
def test_an_amount_is_written_as_the_frontend_writes_it(total, canonical, text):
    assert written(total, canonical) == text


@pytest.mark.parametrize(
    ("per_unit", "texts"),
    [
        ({"cup": 1 / 24, "tsp": 2}, ["1⅓ tbsp"]),
        ({"cup": 1 / 24, "tbsp": 1, "tsp": 2}, ["1 tbsp", "4 tsp"]),
        ({"tbsp": 0.1, "cup": 0.01}, ["¾ tsp"]),
        ({"pinch": 0.05, "dash": 0.05}, ["a pinch"]),
        ({"lb": 0.05, "oz": 2}, ["2.8 oz"]),
        ({"cup": 2, "tbsp": 2, None: 3}, ["2 cups", "2 tbsp", "3"]),
    ],
)
def test_one_ingredients_amounts_never_repeat(per_unit, texts):
    assert sorted(written_all(per_unit)) == sorted(texts)


@pytest.mark.parametrize(
    "line",
    ["2 quarts chicken stock", "1 qt. chicken stock", "2 kgs flour", "8 fl oz cream",
     "16 fluid ounces milk", "3 tablespoons butter", "1 gallon milk"],
)
def test_a_recipe_line_is_read_the_same_by_the_importer_lint_and_costing(line):
    """The importer finds the unit, lint calls it measured, and the amount
    module measures it. Before the one vocabulary, "2 quarts" passed lint
    but was priced as a whole package, and "2 kgs" never left the name."""
    parsed = parse_ingredient_line(line)
    assert parsed.unit is not None, parsed
    assert parsed.name in {"chicken stock", "flour", "cream", "milk", "butter"}
    assert amount(parsed.quantity, parsed.unit) is not None
    issue = ingredient_issue(parsed.name, parsed.quantity, parsed.unit)
    assert issue is None, issue
