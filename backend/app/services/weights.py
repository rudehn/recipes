"""What an amount of an ingredient weighs: the one answer costing and nutrition share.

Recipes measure by volume and by the piece, and almost nothing else does.
Nutrition is per gram, and shops sell by weight. So both need to know what a
cup, a stick or one of an ingredient weighs, and before this module each
asked in its own order: costing tried a hand-written table first and ignored
the food the owner had picked, while nutrition tried the food first. A cup
could weigh one thing on a recipe's cost and another on its nutrition panel,
and a fix to one silently moved the other.

Now both ask a `Weights`, built for one ingredient from the food it is
counted as - the owner's pick, else its hand-curated default - and every
question has one order, most specific first:

- A default's own figure, where it says the food's portion is wrong for this
  ingredient. Kosher salt has table salt's nutrition and two thirds of its
  weight a spoon.
- USDA's kitchen portions for the food. A cup of chopped onion is 160 g and
  a cup of sliced 115 g, and the recipe's own words choose between them.
- The kitchen table in `kroger.density`, by name, for a volume USDA did not
  weigh or an ingredient with no food at all.

An amount that cannot be weighed comes back as None, never as a guess. A
count with nothing to count it against is not assumed to be a medium one of
something; it is reported, and the caller decides what that means: no
nutrition figure, or a whole package on a recipe's cost.
"""

from dataclasses import dataclass, replace
from functools import cache

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import IngredientFoodMatch
from . import amount as amounts
from .amount import VOLUME, WEIGHT, amount
from .canonical import _singularize
from .kroger.density import GRAMS_PER_CUP
from .nutrition import foods
from .nutrition.defaults import Default, default_for
from .nutrition.foods import Food, Portion, words

_ML_PER_CUP = amount(1, "cup").base

# Sizes a recipe gives a counted ingredient. `canonical_key` drops them, since
# they do not change what is bought, so they are read off the name instead.
_SIZES = ("extra-large", "jumbo", "large", "medium", "small")

# What a bare count is taken to mean when neither the recipe nor the food's
# own name says, in order. "medium" first because it is what USDA and cooks
# both mean by an unqualified onion or potato.
_GENERIC_PIECES = ("medium", "fruit", "unit", "piece", "each", "large", "small")

# Measures that are someone else's idea of a helping, never a cook's amount.
_NOT_MEASURES = frozenset({"serving", "nlea", "portion", "recipe", "individual"})

# Amounts too small for USDA to have weighed, as teaspoons. Conventional
# kitchen equivalents, used only when the food has no portion of its own.
TSP_PER = {"pinch": 1 / 16, "dash": 1 / 8, "smidgen": 1 / 32}

# Words in a recipe's name that match words in a portion's description.
# USDA says "chopped" where recipes say diced or minced.
_PREP_SYNONYMS = {"diced": "chopped", "minced": "chopped", "shredded": "grated"}


def _name_words(name: str) -> set[str]:
    found = {_PREP_SYNONYMS.get(w, w) for w in words(name)}
    if {"extra", "large"} <= found:
        found.add("extra-large")
    return found


def _prefer(portions: list[Portion], name: str) -> Portion:
    """Of several portions in one unit, the one the recipe describes.

    "1 cup sliced onion" is 115 g and "1 cup chopped" 160 g, so a portion
    whose description shares words with the ingredient wins. Failing that, a
    medium one, and failing that USDA's first, which is its most typical.
    """
    said = _name_words(name)

    def score(indexed: tuple[int, Portion]) -> tuple[int, int, int]:
        index, portion = indexed
        described = set(words(portion.description)) - {portion.unit}
        return (-len(said & described), "medium" not in described, index)

    return min(enumerate(portions), key=score)[1]


def _portion(food: Food, unit: str, name: str) -> Portion | None:
    matching = [p for p in food.portions if amounts.unit(p.unit) == unit]
    return _prefer(matching, name) if matching else None


def _usda_grams_per_cup(food: Food, unit: str | None, name: str) -> float | None:
    """What a cup of the food weighs by USDA's own kitchen portions, or None.

    The portion in `unit` first when one is given, since USDA weighed a
    tablespoon and a cup separately and they do not always scale; then its
    cup; then the largest volume it weighed, which is the most precise of what
    is left.
    """
    volumes = [
        (p, size.base)
        for p in food.portions
        if (size := amount(1, p.unit)) is not None and size.dimension == VOLUME
    ]
    if not volumes:
        return None
    for wanted in (unit, "cup"):
        candidates = [
            p for p, _ in volumes if wanted is not None and amounts.unit(p.unit) == wanted
        ]
        if candidates:
            chosen = _prefer(candidates, name)
            return chosen.grams / next(ml for p, ml in volumes if p is chosen) * _ML_PER_CUP
    largest = max(ml for _, ml in volumes)
    chosen = _prefer([p for p, ml in volumes if ml == largest], name)
    return chosen.grams / largest * _ML_PER_CUP


def _walk(key: str) -> list[str]:
    """The name, then each shorter tail of it: most specific first."""
    tokens = [t for t in key.split("-") if t]
    return ["-".join(tokens[start:]) for start in range(len(tokens))]


def table_grams_per_cup(key: str) -> float | None:
    """A cup's weight from the kitchen table alone, walking the name down.

    "unbleached-bread-flour" tries itself, then "bread-flour", then "flour",
    so a specific entry wins over a general one and an unlisted variety still
    finds its family.
    """
    for name in _walk(key):
        found = GRAMS_PER_CUP.get(name)
        if found is not None:
            return found
    return None


@dataclass(frozen=True)
class Weights:
    """What amounts of one ingredient weigh, as the food it is counted as.

    `food` is the owner's pick or the ingredient's default, and None when it
    has neither. `hints` are the default's notes about its own food - which
    piece a bare count means, a cup weight that differs from USDA's - and are
    only carried when `food` is that default's: they mean nothing for a
    different food a person chose instead. `name` is a recipe line's own
    wording, where there is one line to weigh: it chooses between USDA's
    portions, as "sliced" and "chopped" onion do.
    """

    key: str
    food: Food | None = None
    hints: Default | None = None
    name: str = ""

    def per_cup(self, unit: str | None = None, name: str = "") -> float | None:
        """What a cup weighs, or None. `unit` and `name` say which of USDA's
        portions the recipe means, when it weighed several."""
        name = name or self.name
        if self.hints is not None and self.hints.grams_per_cup is not None:
            return self.hints.grams_per_cup
        if self.food is not None:
            found = _usda_grams_per_cup(self.food, unit, name)
            if found is not None:
                return found
        return table_grams_per_cup(self.key)

    def per_piece(self, name: str = "") -> float | None:
        """What one of a counted ingredient weighs, or None.

        Tried in order: a size the recipe gives ("2 small eggs"); the piece
        the default names ("2 eggs" means large ones); a word of the
        ingredient that USDA counts in ("garlic cloves", "chicken thighs"); a
        word of the food's own name ("Peppers, jalapeno" is counted by the
        pepper); and a generic medium, fruit or piece.
        """
        name = name or self.name
        if self.hints is not None and self.hints.piece_grams is not None:
            return self.hints.piece_grams
        if self.food is None:
            return None
        said = _name_words(name)
        units = [size for size in _SIZES if size in said]
        if self.hints is not None and self.hints.piece is not None:
            units.append(self.hints.piece)
        units += self.key.split("-")
        units += words(self.food.description.split(",")[0])
        units += _GENERIC_PIECES
        for unit in units:
            portion = _portion(self.food, unit, name)
            if portion is not None:
                return portion.grams
        return None

    def per(self, piece: str, name: str = "") -> float | None:
        """What one `piece` weighs - a stick, a slice, a clove, an ear - or
        None when USDA did not weigh one for the food."""
        if self.food is None:
            return None
        portion = _portion(self.food, _singularize(piece), name or self.name)
        return portion.grams if portion is not None else None

    def grams(self, quantity: float | None, unit: str | None, name: str = "") -> float | None:
        """`quantity` `unit` of the ingredient in grams, or None if it cannot
        be weighed. `name` is the recipe's own wording, which chooses between
        USDA's portions."""
        if quantity is None or quantity <= 0:
            return None
        name = name or self.name
        unit = amounts.unit(unit)
        # A container's size is what the line no longer says. The importer
        # reads "1 (15 oz) can" as one can, and USDA's single weight for a can
        # of a food is one particular can, so a count of these is not weighed
        # at all: the recipe is asked for the weight instead.
        if amounts.is_container(unit) or (
            unit is not None and _singularize(unit) in _NOT_MEASURES
        ):
            return None

        if unit in TSP_PER:
            own = self.per(unit, name)
            if own is not None:
                return quantity * own
            quantity, unit = quantity * TSP_PER[unit], "tsp"

        found = amount(quantity, unit)
        if found is None:
            # A unit only the food can answer: a clove, a slice, a stick, a sprig.
            own = self.per(unit or "", name)
            return quantity * own if own is not None else None

        if found.dimension == WEIGHT:
            return found.base
        if found.dimension == VOLUME:
            per_cup = self.per_cup(unit, name)
            return found.base * per_cup / _ML_PER_CUP if per_cup is not None else None
        per_piece = self.per_piece(name)
        return found.base * per_piece if per_piece is not None else None


def counted_as(key: str, food: Food | None) -> Weights:
    """The weights of `key` counted as `food`, with the default's hints when
    `food` is the default's own."""
    default = default_for(key)
    own = default is not None and food is not None and default.fdc_id == food.fdc_id
    return Weights(key, food, default if own else None)


@cache
def by_default(key: str) -> Weights:
    """The weights of `key` as its hand-curated default food, for a caller
    with no owner's choice to consult."""
    default = default_for(key)
    return counted_as(key, foods.food(default.fdc_id) if default is not None else None)


def picked(key: str, fdc_id: int | None) -> Weights:
    """The weights of `key` as the food the owner chose for it.

    A pick of None - "does not count" - is about nutrition, not about what
    the ingredient is, so it weighs as its default. So does a chosen id the
    bundled tables no longer hold.
    """
    food = foods.food(fdc_id) if fdc_id is not None else None
    return counted_as(key, food) if food is not None else by_default(key)


def of(key: str, picks: dict[str, int | None], name: str = "") -> Weights:
    """The weights of `key`, as the owner's pick in `picks` if there is one,
    for the recipe line worded `name` if there is one."""
    found = picked(key, picks[key]) if key in picks else by_default(key)
    return replace(found, name=name) if name else found


async def hand_picks(session: AsyncSession, keys: set[str]) -> dict[str, int | None]:
    """The foods people chose, by nutrition key. None means "does not count".

    Read here rather than by nutrition alone, because what a food is decides
    what it weighs, and a recipe's cost weighs it too.
    """
    if not keys:
        return {}
    rows = await session.execute(
        select(IngredientFoodMatch).where(IngredientFoodMatch.key.in_(keys))
    )
    return {row.key: row.fdc_id for row in rows.scalars()}
