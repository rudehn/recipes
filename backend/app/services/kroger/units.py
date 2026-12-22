"""Reading the size off a Kroger product, and comparing it to what is needed.

Kroger writes sizes as free text - "5 lb", "36 oz", "16.9 fl oz", "12 ct",
"1 each", "4 sticks / 16 oz" - so this turns them into something comparable.
Everything is reduced to a base unit per dimension (grams, millilitres,
items) so a 36 oz tray and a 1 lb roll can be ranked against "1 lb of ground
beef". A piece the food decides the weight of - a stick, a slice - is a
dimension of its own, named by the word: four sticks of butter are four of
the recipe's sticks, and weigh whatever USDA says a stick weighs.

Deliberately conservative: anything it is not sure of comes back as None
rather than as a guess. A wrong size is worse than an unknown one, because an
unknown size simply falls back to the older ranking while a wrong one is
confidently used. Compound sizes are the clearest case. "4 sticks / 16 oz"
is four sticks weighing a pound between them, and "8 ct / 4 oz" is eight
patties of four ounces each - the same shape with opposite arithmetic, and
nothing in the string says which. Both readings are kept, and the
ingredient's own piece weight chooses: a stick of butter is 113 g, which a
pound shared four ways is and a pound each is not. Where nothing knows what
a piece weighs, the weight is refused and only the count is used.

Volume and weight are separate dimensions here, and crossing between them
needs the ingredient's weights from `services.weights`. `fit` is the one
place that crossing happens, and everything that relates a requirement to a
package - which one to buy, what it costs, how many to order, what share a
recipe uses - reads the same `Fit`, so those answers cannot disagree.
"""

import math
import re
from collections.abc import Iterable
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import TYPE_CHECKING, Any

from .. import amount as amounts
from .. import weights
from ..amount import COUNT, VOLUME, WEIGHT, Measure, amount
from ..canonical import _singularize
from .density import SHOP_PIECE_GRAMS, SOLD_BY_THE_PIECE, SUB_PIECE_KEYS, SUB_PIECE_WORDS

if TYPE_CHECKING:
    from .products import Product

_SIZE_RE = re.compile(r"^\s*([\d]+(?:\.[\d]+)?)\s*(.+?)\s*$")

_ML_PER_CUP = amount(1, "cup").base

# The last part of "4 sticks / 16 oz / 2 pk": how many of the rest there are.
_PACKS = frozenset({"pk", "pack", "pks", "packs"})

# How far a compound size's piece may be from what the ingredient's piece is
# known to weigh and still be read as one. Wide, because a burrito tortilla
# is half again a medium one; the two readings it chooses between are a whole
# count apart.
_PIECE_TOLERANCE = 3.0

_MEASURED = (WEIGHT, VOLUME)


def _walk(canonical_key: str) -> list[str]:
    """The name, then each shorter tail of it: most specific first."""
    tokens = [t for t in canonical_key.split("-") if t]
    return ["-".join(tokens[start:]) for start in range(len(tokens))]


def counts_parts_of_a_piece(canonical_key: str) -> bool:
    """Whether the recipe's count is of parts, not of what the shop packs."""
    if any(name in SUB_PIECE_KEYS for name in _walk(canonical_key)):
        return True
    return any(t in SUB_PIECE_WORDS for t in canonical_key.split("-"))


def sold_by_the_piece(canonical_key: str) -> bool:
    """Whether a recipe's count of this is a count of what Kroger packs.

    The walk finds the family: "large-brown-egg" finds "egg".
    """
    return any(name in SOLD_BY_THE_PIECE for name in _walk(canonical_key))


def shop_piece_grams(key: str) -> float | None:
    """What one of the shop's pieces gives of the ingredient `key`, or None.

    A bulb of garlic, not a clove; a bunch of cilantro; the zest one lemon
    gives. The walk finds the family: "fresh-cilantro" finds "cilantro".
    """
    return next((SHOP_PIECE_GRAMS[n] for n in _walk(key) if n in SHOP_PIECE_GRAMS), None)


def measure_of(quantity: float | None, unit: str | None) -> Measure | None:
    """An amount a recipe asks for, as something a package can be set against.

    `amount` reads the measures. This also reads the pieces only the food can
    weigh - "1 stick", "2 slices", "6 ears" - as a dimension named by the
    piece, and a pinch or a dash as the fraction of a teaspoon a kitchen
    means by it. A container says how many to buy, not how much, so "2 cans"
    is still nothing.
    """
    found = amount(quantity, unit)
    if found is not None or quantity is None or quantity <= 0 or unit is None:
        return found
    canonical = amounts.unit(unit)
    if canonical is None or amounts.is_container(canonical):
        return None
    if canonical in weights.TSP_PER:
        return amount(quantity * weights.TSP_PER[canonical], "tsp")
    if canonical == "piece":
        return Measure(COUNT, quantity)
    return Measure(_singularize(canonical), quantity)


def need_of(
    key: str, uses: Iterable[Any], ingredient: weights.Weights | None = None
) -> Measure | None:
    """How much of an ingredient some uses of it call for, if it is countable.

    Summed from the individual uses rather than read off the rendered amounts,
    which are display strings ("1½ cups"). One amount is answered: uses asked
    for in one dimension are that total, and uses asked for in several - a
    stick of butter here, two tablespoons there - are weighed whole, through
    `ingredient`, when every part of them can be. Where some part cannot, the
    measures are used if they agree on a dimension, as they were before pieces
    could be read, and otherwise there is no single amount to fit a package to.

    Here rather than in `pricing` so the grocery list can answer the same
    question without importing the layer that sits over it.
    """
    totals: dict[str, float] = {}
    for use in uses:
        found = measure_of(use.quantity, use.unit)
        if found is not None:
            totals[found.dimension] = totals.get(found.dimension, 0.0) + found.base
    if len(totals) == 1:
        dimension, base = next(iter(totals.items()))
        return Measure(dimension, base)
    if not totals:
        return None
    ingredient = ingredient if ingredient is not None else weights.by_default(key)
    grams = [weighed(Measure(d, base), ingredient) for d, base in totals.items()]
    if all(g is not None for g in grams):
        return Measure(WEIGHT, sum(g for g in grams if g is not None))
    measures = {d: base for d, base in totals.items() if d in (WEIGHT, VOLUME, COUNT)}
    if len(measures) == 1:
        dimension, base = next(iter(measures.items()))
        return Measure(dimension, base)
    return None


def as_weight(amount: Measure | None, grams_per_cup: float | None) -> Measure | None:
    """An amount in grams, converting from volume when a density is known.

    This is the bridge recipes need and shops do not have: a recipe asks for
    two cups of flour and the shelf offers a five pound bag. Both sides go
    through here, so a gallon of milk and a cup and a half of it end up
    comparable in the same unit.

    Counts never convert - a dozen eggs weighs nothing in particular - and
    without a density a volume stays unconvertible rather than being assumed
    to be water.
    """
    if amount is None:
        return None
    if amount.dimension == WEIGHT:
        return amount
    if amount.dimension == VOLUME and grams_per_cup is not None:
        return Measure(WEIGHT, amount.base * grams_per_cup / _ML_PER_CUP)
    return None


@dataclass(frozen=True)
class Size:
    """A package as its size describes it: one or more measures of it.

    `parts` hold at most one measure per dimension - "4 sticks / 16 oz" is
    four sticks and a pound. When a count of pieces sits beside a weight or
    volume, that measure may be the whole package's or each piece's, and
    `each` is the second reading: what the package holds if it is each
    piece's. `parts` carries the first. Which is right is for `settled` to
    say, from what the ingredient's piece weighs.
    """

    parts: tuple[Measure, ...]
    each: Measure | None = None

    def part(self, dimension: str) -> Measure | None:
        return next((p for p in self.parts if p.dimension == dimension), None)

    @property
    def pieces(self) -> Measure | None:
        """The count of the package's pieces, by "ct" or by name, if it gives one."""
        return next((p for p in self.parts if p.dimension not in _MEASURED), None)

    def settled(self, ingredient: weights.Weights) -> "Size":
        """The size with any doubt about its measure resolved, or the measure
        dropped where nothing can resolve it.

        "4 sticks / 16 oz" is a pound in all, because a stick of butter weighs
        113 g and a pound shared four ways is that. "8 ct / 4 oz" of patties
        is two pounds, because a patty is no 14 g. The reading whose piece is
        nearer the known one, by ratio, wins, and only if it is near at all.
        """
        if self.each is None:
            return self
        pieces = self.pieces
        measure = next(p for p in self.parts if p.dimension in _MEASURED)
        keep = tuple(p for p in self.parts if p is not measure)
        known = (
            shop_piece_grams(ingredient.key) or ingredient.per_piece()
            if pieces.dimension == COUNT
            else ingredient.per(pieces.dimension)
        )
        whole = _grams(measure, ingredient)
        if known is None or known <= 0 or whole is None or whole <= 0:
            return Size(keep)
        shared = whole / pieces.base
        apart = _grams(self.each, ingredient) / pieces.base
        off_shared = max(shared, known) / min(shared, known)
        off_apart = max(apart, known) / min(apart, known)
        chosen, off = (measure, off_shared) if off_shared <= off_apart else (self.each, off_apart)
        if off > _PIECE_TOLERANCE:
            return Size(keep)
        return Size((*keep, chosen))


def _grams(measure: Measure, ingredient: weights.Weights) -> float | None:
    """A weight or volume in grams, through the ingredient's weight a cup."""
    if measure.dimension == WEIGHT:
        return measure.base
    if measure.dimension == VOLUME:
        per_cup = ingredient.per_cup()
        return measure.base * per_cup / _ML_PER_CUP if per_cup is not None else None
    return None


# How a label introduces its weight: "net wt 16 oz". It says nothing about
# the package that the number after it does not.
_PREFIX_RE = re.compile(r"^\s*(?:net\s*(?:wt|weight)|wt)\.?\s+", re.IGNORECASE)

# "16 oz (1 lb)": the same package read a second way.
_BRACKETED_RE = re.compile(r"^(.*?)\s*\(([^()]*)\)\s*$")


def _bare_part(text: str) -> Measure | None:
    match = _SIZE_RE.match(text)
    if match is None:
        return None
    try:
        quantity = float(match.group(1))
    except ValueError:
        return None
    found = amount(quantity, match.group(2))
    if found is not None:
        return found
    canonical = amounts.unit(match.group(2))
    if canonical == "piece":
        return Measure(COUNT, quantity)
    # Sold as sticks or slices, which is how a recipe may count them too.
    if amounts.is_piece(canonical) and canonical not in weights.TSP_PER:
        return Measure(canonical, quantity)
    return None


def _size_part(text: str) -> Measure | None:
    """One part of a size: its number and unit, after any "net wt" and with
    a bracketed second reading checked against the first.

    A second reading in the same dimension has to agree within two percent,
    or the label is refused as it is when two parts disagree: one of them is
    wrong and nothing says which. A bracket that is not a measure of the same
    kind - "(2 pk)", "(Pack of 6)" - is not a second reading and is ignored.
    """
    text = _PREFIX_RE.sub("", text)
    bracketed = _BRACKETED_RE.match(text)
    if bracketed is None:
        return _bare_part(text)
    part = _bare_part(bracketed.group(1))
    if part is None:
        return None
    second = _bare_part(bracketed.group(2))
    if (
        second is not None
        and second.dimension == part.dimension
        and not math.isclose(second.base, part.base, rel_tol=0.02)
    ):
        return None
    return part


def parse_size(size: str) -> Size | None:
    """The size Kroger printed on a product, or None if it is not readable.

    A compound size is read part by part, all of one package: "8 ct / 20 oz"
    is eight tortillas and twenty ounces, and a trailing "2 pk" doubles the
    rest. Where a count sits beside a weight both readings are kept - see
    `Size`. Two parts that disagree about one dimension are refused.
    """
    if not size:
        return None
    texts = [t.strip() for t in size.split("/")]
    packs = 1.0
    if len(texts) > 1:
        match = _SIZE_RE.match(texts[-1])
        if match is not None and match.group(2).casefold() in _PACKS:
            packs = float(match.group(1))
            texts = texts[:-1]
    if packs <= 0:
        return None
    parts: list[Measure] = []
    for text in texts:
        part = _size_part(text)
        if part is None:
            return None
        same = next((p for p in parts if p.dimension == part.dimension), None)
        if same is None:
            parts.append(part)
        elif not math.isclose(same.base, part.base, rel_tol=0.02):
            return None
    pieces = [p for p in parts if p.dimension not in _MEASURED]
    measures = [p for p in parts if p.dimension in _MEASURED]
    if len(pieces) > 1 or len(measures) > 1:
        return None
    each = None
    if pieces and measures and pieces[0].base > 1:
        each = Measure(measures[0].dimension, measures[0].base * pieces[0].base * packs)
    return Size(tuple(Measure(p.dimension, p.base * packs) for p in parts), each)


def _relate(
    size: Size | None,
    need: Measure | None,
    canonical_key: str,
    ingredient: weights.Weights,
    by_the_piece: bool,
) -> tuple[Measure, Measure] | None:
    """A package and a requirement in one dimension, or None if there is none.

    The bridge between what a recipe asks for and what a shelf offers. Where
    the package gives the recipe's own dimension, that is used as it stands:
    a weight against a weight, two sticks against four, eight tortillas
    against a count of them. Otherwise both sides are weighed.

    Counts are the care. A recipe's six cloves of garlic and Kroger's "1 ct"
    bulb are both counts, of different things, and relating them bought six
    bulbs. So a count compares only where the recipe's piece is the shop's
    piece: for the ingredients on the curated list - eggs, tortillas, buns -
    and where the product vouches for itself, which `Product.sold_by_piece`
    does for produce sold by count. Even then a recipe that counts parts of
    the piece - cloves, stalks, sprigs - is refused, because garlic is
    produce and a bulb is not a clove.

    Weighing goes the same careful way. A recipe's piece is weighed as the
    recipe's piece: "1 jalapeno" against loose peppers at so much a pound is
    what one pepper weighs, not the pound. A shop's count is weighed only
    where it vouches for being the recipe's whole piece - one mango off the
    produce pile - because weighing a "1 ct" bulb of garlic as a clove would
    be the same mistake as counting cloves as bulbs.
    """
    if size is None or need is None:
        return None
    size = size.settled(ingredient)
    vouched = by_the_piece and not counts_parts_of_a_piece(canonical_key)
    own = size.part(need.dimension)
    counted = need.dimension != COUNT or vouched or sold_by_the_piece(canonical_key)
    if own is not None and own.base > 0 and counted:
        return own, need
    wanted = weighed(need, ingredient)
    held = _weighed_size(size, ingredient, vouched)
    if wanted is None or held is None or held <= 0:
        return None
    return Measure(WEIGHT, held), Measure(WEIGHT, wanted)


def weighed(need: Measure, ingredient: weights.Weights) -> float | None:
    """A recipe's amount in grams, or None if it cannot be weighed. A count
    is of the recipe's own piece, and a named piece is USDA's of that name."""
    if need.dimension == COUNT:
        per_piece = ingredient.per_piece()
        return need.base * per_piece if per_piece is not None else None
    if need.dimension in _MEASURED:
        return _grams(need, ingredient)
    per = ingredient.per(need.dimension)
    return need.base * per if per is not None else None


def _weighed_size(size: Size, ingredient: weights.Weights, vouched: bool) -> float | None:
    """The package in grams, from the most direct part that can be weighed."""
    for dimension in _MEASURED:
        part = size.part(dimension)
        if part is not None:
            found = _grams(part, ingredient)
            if found is not None:
                return found
    pieces = size.pieces
    if pieces is None:
        return None
    if pieces.dimension != COUNT:
        per = ingredient.per(pieces.dimension)
        return pieces.base * per if per is not None else None
    # What the shop's piece is known to give: a bulb of garlic, a bunch of
    # cilantro. It is the shop's piece by definition, so it needs no voucher.
    shop_piece = shop_piece_grams(ingredient.key)
    if shop_piece is not None:
        return pieces.base * shop_piece
    # Otherwise the shop's own count is weighed only where it is the recipe's
    # whole piece: a mango is a mango, and garlic's piece is a clove, not a bulb.
    if not vouched or _counts_in_parts(ingredient):
        return None
    per_piece = ingredient.per_piece()
    return pieces.base * per_piece if per_piece is not None else None


def _counts_in_parts(ingredient: weights.Weights) -> bool:
    """Whether the ingredient's food is counted in parts of what is sold:
    garlic's default piece is a clove."""
    piece = ingredient.hints.piece if ingredient.hints is not None else None
    return piece is not None and piece in SUB_PIECE_WORDS


@dataclass(frozen=True)
class Fit:
    """A product's package set against an amount of one ingredient.

    `size` and `need` are the package and the amount in one dimension when
    the two can be related, and both None when they cannot: no density for
    the ingredient, a size that cannot be read, a count of cloves against a
    count of bulbs. Unrelated is a real answer, not an error. Every reading
    of it falls back to one whole package rather than to a guess.
    """

    size: Measure | None
    need: Measure | None
    # Priced per the size unit rather than per package: Kroger's "1 lb" on
    # chicken thighs is $4.49 *per pound*.
    by_weight: bool
    # Sold by weight off a pile, so any amount can be bought.
    loose: bool

    @property
    def sized(self) -> bool:
        """Whether the amount could be related to the package at all."""
        return self.size is not None

    def cost(self, price: float) -> float:
        """What covering the amount actually costs, as against one package at
        `price`.

        Two cases the shelf price alone gets wrong. A weight-sold price is a
        rate, so three pounds is three times it, and counting the rate as the
        price understated that line by two thirds. A package smaller than the
        requirement has to be bought more than once. Unrelated, this is one
        package.
        """
        if self.size is None or self.need is None:
            return price
        ratio = self.need.base / self.size.base
        if self.by_weight:
            if self.loose:
                # Loose produce is the exception to the floor below: one
                # pepper off the pile is a thing a shop sells, and it costs
                # what it weighs.
                return price * ratio
            # Never less than one of whatever unit the rate is quoted in. The
            # arithmetic alone says a teaspoon of a $10.99/lb item costs
            # eleven cents, which is true and useless: you cannot buy five
            # grams of bacon. Unfloored, that made brown-sugar-cured bacon the
            # cheapest way to buy a teaspoon of brown sugar.
            return price * max(1.0, ratio)
        return price * math.ceil(ratio)

    @property
    def packages(self) -> int:
        """How many of the product to order to cover the amount.

        The counting half of `cost`, on the same relation: the quantity that
        reaches the cart has to be the quantity that was priced, or the
        estimate on screen describes a different trolley than the one being
        filled.

        Always rounded up, where `cost` leaves a weight-sold item unrounded. A
        rate can honestly be charged in fractions and an order cannot: there
        is no way to ask this API for 1.4 lb of loose chicken, and rounding
        the other way means arriving home short of the ingredient the meal is
        named after. The two therefore disagree by up to one unit on
        weight-sold lines, which is why the quantity is shown before anything
        is sent.
        """
        if self.size is None or self.need is None:
            return 1
        return max(1, math.ceil(self.need.base / self.size.base))

    def share(self, price: float) -> float | None:
        """What the part of a package a recipe uses costs at `price`, or None
        if it cannot be known.

        The other half of `cost`. The grocery list buys whole packages, so
        that rounds up; a recipe consumes two cups of a five pound bag, so
        this takes the fraction. A weight-sold rate is charged at the rate
        with no floor: the floor in `cost` exists because a shop will not sell
        five grams of bacon, and a recipe costing is not a purchase.

        None where the two cannot be related. A recipe cost that silently
        priced "a bunch of parsley" as a whole bunch would be right, and one
        that priced "2 sprigs" that way would be wrong by a factor of ten,
        and nothing here can tell them apart - so the caller decides what an
        unrelatable line counts as, and says so.
        """
        if self.size is None or self.need is None:
            return None
        return price * self.need.base / self.size.base


def fit(
    product: "Product",
    need: Measure | None,
    canonical_key: str,
    ingredient: weights.Weights | None = None,
) -> Fit:
    """`need` of the ingredient `canonical_key` set against `product`'s package.

    `ingredient` says what amounts of it weigh, as the food the owner chose
    for it; without one, as its default food.
    """
    ingredient = ingredient if ingredient is not None else weights.by_default(canonical_key)
    related = _relate(
        parse_size(product.size), need, canonical_key, ingredient, product.sold_by_piece
    )
    size, wanted = related if related is not None else (None, None)
    return Fit(size, wanted, product.sold_by == "WEIGHT", product.sold_loose)


def to_cents(amount: float) -> float:
    """A money figure rounded the way a till does.

    Two problems, and the second is the one that bites. Python rounds half to
    even, where a till rounds half up. And the figure arriving here has
    usually been through a conversion or two, so a pound and a half of
    chicken at $4.49 is not 6.735 but 6.734999999999999 - the ratio behind it
    came out as 1.4999999999999998. Rounded straight to cents that is $6.73,
    a cent light, and wrong in a way that compounds down a column.

    So the noise is collapsed first, at a precision far finer than money and
    far coarser than the error, and only then rounded the way a till does.
    """
    settled = Decimal(str(round(amount, 6)))
    return float(settled.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
