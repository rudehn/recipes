"""Reading an amount: a quantity and the unit it was written in.

This is the one vocabulary of units in the app. A recipe line, a pasted
shopping list and a Kroger package all write units freely - "2 quarts",
"1 qt.", "3 Tablespoons", "16.9 fl oz", "2 kgs" - and every reader goes
through here, so a spelling one part of the app understands is understood
by all of them. Before this module each reader kept its own list, and a
spelling missing from one of them ("quarts" was missing from costing's) was
read by lint and nutrition but priced as a whole package.

Two answers are offered:

- `unit(text)` is the unit's canonical spelling ("quarts" -> "qt"), used to
  add amounts together and to print them. A word the vocabulary does not
  know comes back folded but otherwise as written, so "2 sprigs" and
  "1 sprig" still add up when they are spelled alike.
- `amount(quantity, unit)` reduces an amount to its dimension's base unit -
  grams, millilitres or items - so two amounts can be compared, or None when
  the unit is not a measure ("1 bunch", "2 cans").
"""

import math
import re
from dataclasses import dataclass

from .quantity import SNAP_TOLERANCE, format_quantity

WEIGHT = "weight"
VOLUME = "volume"
COUNT = "count"


@dataclass(frozen=True)
class Measure:
    """An amount reduced to its dimension's base unit."""

    dimension: str
    base: float


# US kitchen measures are all fractions of a fluid ounce, and an ounce is a
# sixteenth of a pound. Deriving them from one figure each keeps them exact
# against each other: a 32 fl oz carton is a quart, not a hair under one, so
# two quarts of stock is two cartons rather than three.
_FL_OZ = 29.5735295625
_LB = 453.59237

# Canonical units that are measures, to grams, millilitres and items.
_MEASURES: dict[str, tuple[str, float]] = {
    "g": (WEIGHT, 1.0),
    "kg": (WEIGHT, 1000.0),
    "oz": (WEIGHT, _LB / 16),
    "lb": (WEIGHT, _LB),
    "ml": (VOLUME, 1.0),
    "l": (VOLUME, 1000.0),
    "fl oz": (VOLUME, _FL_OZ),
    "tsp": (VOLUME, _FL_OZ / 6),
    "tbsp": (VOLUME, _FL_OZ / 2),
    "cup": (VOLUME, _FL_OZ * 8),
    "pt": (VOLUME, _FL_OZ * 16),
    "qt": (VOLUME, _FL_OZ * 32),
    "gal": (VOLUME, _FL_OZ * 128),
    "ct": (COUNT, 1.0),
    "each": (COUNT, 1.0),
    "dozen": (COUNT, 12.0),
}

# What a package comes in. "2 cans" says how many to buy, not how much.
CONTAINERS = frozenset({
    "can", "jar", "bottle", "package", "packet", "envelope", "bag", "box",
    "carton", "container", "pouch", "tub", "tin",
})

# Cooking units that are not measures: the food decides what one weighs.
_OTHER_UNITS = frozenset({
    "clove", "strip", "bunch", "piece", "slice", "pinch", "dash", "smidgen",
    "stick", "head", "sprig", "stalk",
})

# Other spellings of a canonical unit. Plurals made with a plain "s" or "es"
# need no entry: `unit` tries the word without them.
_ALIASES = {
    "gram": "g", "gr": "g",
    "kilogram": "kg",
    "ounce": "oz",
    "pound": "lb", "lbs": "lb",
    "milliliter": "ml", "millilitre": "ml",
    "liter": "l", "litre": "l",
    "fluid ounce": "fl oz", "fl ounce": "fl oz", "floz": "fl oz",
    "teaspoon": "tsp",
    "tablespoon": "tbsp", "tbs": "tbsp", "tbl": "tbsp",
    "c": "cup",
    "pint": "pt",
    "quart": "qt",
    "gallon": "gal",
    "count": "ct", "ea": "each",
    "pkg": "package",
    "pc": "piece", "pcs": "piece",
}

_CANONICAL = frozenset(_MEASURES) | CONTAINERS | _OTHER_UNITS

def _fold(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace(".", " ")).strip().casefold()


_SIBILANT = ("ch", "sh", "x", "s", "z")


def _plural(word: str) -> str:
    return f"{word}es" if word.endswith(_SIBILANT) else f"{word}s"


def _singular(word: str) -> str | None:
    """The word without a plural ending, or None if it has none. "es" is
    taken off only after a sibilant, so "tubes" stays a tube, not a tub."""
    if word.endswith("es") and word[:-2].endswith(_SIBILANT):
        return word[:-2]
    if word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return None


def _known(word: str) -> str | None:
    if word in _CANONICAL:
        return word
    return _ALIASES.get(word)


def unit(text: str | None) -> str | None:
    """The unit's canonical spelling, or None when there is no unit.

    A word the vocabulary does not know is returned folded - lower case,
    without dots - rather than refused, since an unknown unit is still how
    the recipe counts its ingredient.
    """
    if text is None:
        return None
    word = _fold(text)
    if not word:
        return None
    known = _known(word)
    if known is None and (singular := _singular(word)) is not None:
        known = _known(singular)
    return known or word


def is_unit(word: str) -> bool:
    """Whether a word is a unit the vocabulary knows, in any spelling."""
    canonical = unit(word)
    return canonical is not None and canonical in _CANONICAL


def is_piece(word: str | None) -> bool:
    """Whether a unit is a piece of something whose weight the food decides,
    in any spelling: "sticks", "slice", "Cloves"."""
    return unit(word) in _OTHER_UNITS


def is_container(word: str | None) -> bool:
    """Whether a unit is a container, in any spelling: "cans", "Jar"."""
    return unit(word) in CONTAINERS


# Every single word the vocabulary reads as a unit, plurals included, for
# readers that meet units one word at a time: the importer, and matching,
# which drops them from a name.
UNIT_WORDS = frozenset(
    spelling
    for word in _CANONICAL | set(_ALIASES)
    if " " not in word
    for spelling in ((word,) if word.endswith("s") else (word, _plural(word)))
)


def amount(quantity: float | None, unit_text: str | None) -> Measure | None:
    """An amount as a comparable measure, or None if it is not one.

    A bare count - "2 eggs", with no unit at all - is a count of items, which
    is exactly how Kroger writes a dozen eggs.
    """
    if quantity is None or quantity <= 0:
        return None
    canonical = unit(unit_text)
    if canonical is None:
        return Measure(COUNT, quantity)
    known = _MEASURES.get(canonical)
    if known is None:
        return None
    dimension, factor = known
    return Measure(dimension, quantity * factor)


# Canonical units printed as words, which take a plural. Abbreviations
# ("tbsp", "oz", "qt") stay as they are.
_WORDS = (CONTAINERS | _OTHER_UNITS | {"cup"}) - {"smidgen"}


def display(canonical: str, total: float) -> str:
    """How a canonical unit is printed after `total` of it: "3 cups",
    "2 pinches", "1 cup", "2 tbsp". It agrees with the number as printed, so
    a total that prints as 1 takes the singular."""
    if canonical not in _WORDS or total <= 1 + SNAP_TOLERANCE:
        return canonical
    return _plural(canonical)


# Below an eighth of its unit an amount has no fraction to print, nor a cup or
# a spoon to measure it with, so it is written in a smaller unit instead.
_SMALLEST = 1 / 8 - SNAP_TOLERANCE
_TSP_IN = {"cup": 48, "tbsp": 3, "tsp": 1}
_SMALLER = {"lb": ("oz", 16), "kg": ("g", 1000), "l": ("ml", 1000)}
_PINCHES = frozenset({"pinch", "dash", "smidgen"})


def written(total: float, canonical: str | None) -> str:
    """An amount as the app prints it: "1½ cups", "3", "2 tbsp".

    One too small to measure in its own unit is written in a smaller one, to
    the nearest spoon: 0.04 cup is "2 tsp", and less than any spoon holds is
    "a pinch". Kept in step with formatQuantity in frontend/src/quantity.ts;
    tests/fixtures/amounts.json holds the cases both must agree on.
    """
    if canonical is None:
        return format_quantity(total)
    if 0 < total < _SMALLEST:
        if canonical in _PINCHES:
            return "a pinch"
        if canonical in _TSP_IN:
            return _spoons(total * _TSP_IN[canonical])
        if canonical in _SMALLER:
            smaller, times = _SMALLER[canonical]
            return written(total * times, smaller)
    return f"{format_quantity(total)} {display(canonical, total)}"


def written_all(per_unit: dict[str | None, float]) -> list[str]:
    """One ingredient's totals as printed, each unit's its own amount.

    Totals too small for their unit are added up in the smaller one before
    they are written, with any total already in it: 0.04 cup beside 2 tsp is
    one amount of about 4 tsp, not "2 tsp + 2 tsp".
    """
    totals: dict[str | None, float] = {}
    folded = set()
    for unit_name, total in per_unit.items():
        smaller, times = unit_name, 1.0
        if 0 < total < _SMALLEST and unit_name in ("cup", "tbsp"):
            smaller, times = "tsp", _TSP_IN[unit_name]
        elif 0 < total < _SMALLEST and unit_name in _SMALLER:
            smaller, times = _SMALLER[unit_name]
        if smaller != unit_name:
            folded.add(smaller)
        totals[smaller] = totals.get(smaller, 0) + total * times
    texts = [
        # Not in tablespoons where the line has some of its own.
        _spoons(total, tbsp_too="tbsp" not in totals)
        if unit_name == "tsp" and "tsp" in folded
        else written(total, unit_name)
        for unit_name, total in totals.items()
    ]
    # A pinch and a dash are each "a pinch", which is said once.
    return list(dict.fromkeys(texts))


def _is_spoonful(q: float) -> bool:
    """Whether a whole number of spoons and a common fraction of one make `q`."""
    text = format_quantity(q)
    return text.isdecimal() or text[-1] in "¼⅓½⅔¾"


def _spoons(tsp: float, *, tbsp_too: bool = True) -> str:
    """A small volume in the spoons that measure it, or a pinch where none does."""
    if tsp < _SMALLEST:
        return "a pinch"
    if not _is_spoonful(tsp):
        # Halves round up, as they do in the frontend.
        tsp = 1 / 8 if tsp < 3 / 16 else math.floor(tsp * 4 + 0.5) / 4
    tbsp = tsp / 3
    if tbsp_too and tbsp >= 1 - SNAP_TOLERANCE and _is_spoonful(tbsp):
        return f"{format_quantity(tbsp)} tbsp"
    return f"{format_quantity(tsp)} tsp"
