"""Reading the size off a Kroger product, and comparing it to what is needed.

Kroger writes sizes as free text - "5 lb", "36 oz", "16.9 fl oz", "12 ct",
"1 each" - so this turns them into something comparable. Everything is
reduced to a base unit per dimension (grams, millilitres, items) so a 36 oz
tray and a 1 lb roll can be ranked against "1 lb of ground beef".

Deliberately conservative: anything it is not sure of comes back as None
rather than as a guess. A wrong size is worse than an unknown one, because an
unknown size simply falls back to the older ranking while a wrong one is
confidently used. Compound sizes are the clearest case. "3 ct / 1 lb" means
three one-pound packs, and "8 ct / 30.4 ounce" means eight patties weighing
30.4 ounces in total - the same shape with opposite arithmetic, and nothing
in the string says which. Both are refused.

Volume and weight are separate dimensions here, and crossing between them
needs a per-ingredient density. `fit` is the one place that crossing
happens, and everything that relates a requirement to a package - which one
to buy, what it costs, how many to order, what share a recipe uses - reads
the same `Fit`, so those answers cannot disagree.
"""

import math
import re
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import TYPE_CHECKING

from ..amount import COUNT, VOLUME, WEIGHT, Measure, amount
from .density import (
    counts_parts_of_a_piece,
    grams_per_cup,
    grams_per_piece,
    sold_by_the_piece,
)

if TYPE_CHECKING:
    from .products import Product

_SIZE_RE = re.compile(r"^\s*([\d]+(?:\.[\d]+)?)\s*(.+?)\s*$")

_ML_PER_CUP = amount(1, "cup").base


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


def _relate(
    size: Measure | None,
    need: Measure | None,
    canonical_key: str,
    by_the_piece: bool,
) -> tuple[Measure, Measure] | None:
    """A package and a requirement in one dimension, or None if there is none.

    The bridge between what a recipe asks for and what a shelf offers. Weight
    against weight and volume against volume need nothing; a volume against a
    weight needs the ingredient's density. Counts are the exception: a
    recipe's six cloves of garlic and Kroger's "1 ct" bulb are both counts,
    of different things, and relating them bought six bulbs. So a count
    compares only where the recipe's piece is the shop's piece: for the
    ingredients on the curated list - eggs, tortillas, buns - and where the
    product vouches for itself, which `Product.sold_by_piece` does for produce
    sold by count. Even then a recipe that counts parts of the piece -
    cloves, stalks, sprigs - is refused, because garlic is produce and a bulb
    is not a clove.

    A recipe's count against a shelf priced by weight is weighed: "1 jalapeno"
    against loose peppers at so much a pound is what one pepper weighs, not
    the pound. Only that way round. A product's count is the shop's piece,
    and weighing a "1 ct" bulb of garlic as a clove would be the same mistake
    as counting cloves as bulbs.
    """
    if size is None or need is None or size.base <= 0:
        return None
    if size.dimension == need.dimension:
        if size.dimension == COUNT:
            vouched = by_the_piece and not counts_parts_of_a_piece(canonical_key)
            if not (vouched or sold_by_the_piece(canonical_key)):
                return None
        return size, need
    if need.dimension == COUNT and size.dimension == WEIGHT:
        per_piece = grams_per_piece(canonical_key)
        if per_piece is None:
            return None
        return size, Measure(WEIGHT, need.base * per_piece)
    if {size.dimension, need.dimension} != {WEIGHT, VOLUME}:
        return None
    grams = grams_per_cup(canonical_key)
    weighed_size = as_weight(size, grams)
    weighed_need = as_weight(need, grams)
    if weighed_size is None or weighed_need is None:
        return None
    return weighed_size, weighed_need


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


def fit(product: "Product", need: Measure | None, canonical_key: str) -> Fit:
    """`need` of the ingredient `canonical_key` set against `product`'s package."""
    related = _relate(parse_size(product.size), need, canonical_key, product.sold_by_piece)
    size, wanted = related if related is not None else (None, None)
    return Fit(size, wanted, product.sold_by == "WEIGHT", product.sold_loose)


def parse_size(size: str) -> Measure | None:
    """The size Kroger printed on a product, or None if it is not readable.

    Compound sizes are refused rather than guessed at - see the module note.
    """
    if not size or "/" in size:
        return None
    match = _SIZE_RE.match(size)
    if match is None:
        return None
    try:
        quantity = float(match.group(1))
    except ValueError:
        return None
    return amount(quantity, match.group(2))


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
