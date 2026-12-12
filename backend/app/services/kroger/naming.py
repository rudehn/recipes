"""Reading what a product is from the way Kroger names it.

Coverage - every word of the ingredient appears in the description - is
necessary and nowhere near sufficient. "Eggo Buttermilk Waffles" carries
every word of "buttermilk", "Green Onions" every word of "onion", and "Oscar
Mayer Cracked Black Pepper Turkey Breast" every word of "cracked black
pepper". Each was pinned as the automatic pick, and each priced a recipe
against a different thing.

What tells them apart is grammar. A product description is a noun phrase,
and like any noun phrase it names one thing - its head, the last noun - and
qualifies it with everything in front. Waffles, onions and turkey breast are
the heads above, so those are what the products are, whatever else their
names mention. So a description is read the way a person reads it:

- The brand is taken off the front. "Simply Potatoes Shredded Hash Browns"
  is hash browns, not potatoes.
- Whatever follows the name is cut off: a comma, a dash, a bracket, or
  "with", "in", "for" or "made" ("Turkey Breast with Cracked Pepper",
  "Sugar for Holiday Baking").
- What is left has to end in the ingredient, give or take words about the
  package rather than the food: sizes, "Tray", "Shaker", "Pint", "BIG DEAL!".

Then the words in front of the ingredient are read for whether they make it
into another food (see `Wanted.is_named_by`).
"""

import re
from dataclasses import dataclass
from functools import cache
from itertools import pairwise

from ..amount import UNIT_WORDS
from ..canonical import PREP_WORDS, _drop_parentheticals, _fold_accents, _singularize
from ..nutrition.defaults import default_for
from ..nutrition.foods import food, food_words

_WORD_RE = re.compile(r"[a-z0-9]+")
_MARKS = str.maketrans("", "", "®™©")


def words(text: str) -> list[str]:
    """Text as the words `canonical_key` would have made of it.

    Accents are folded and plurals singularized the same way the key was, so
    "Jalapeño Peppers" and the key "jalapeno-pepper" meet on equal terms.
    Trademark signs go first, since folding turns "™" into the letters "TM"
    and "Gold Medal™" into "medaltm". "&" is read as the word it stands for,
    so "Half & Half" is "half-and-half".
    """
    text = _fold_accents(text.translate(_MARKS).replace("&", " and "))
    return [_singularize(w) for w in _WORD_RE.findall(text.casefold())]


# Where the name of the thing ends and something about it begins.
_NAME_ENDS = re.compile(r",|\(|\s[-–—]\s|\s(?:with|in|for|made)\s", re.IGNORECASE)

# Everything up to a trademark sign is brand: "Simple Truth Organic®",
# "Private Selection® Vidalia®", "Gold Medal™".
_MARKED_BRAND = re.compile(r"^.*[®™]")

# Words that can close a product name after the food without changing what it
# is: the package, the cut it comes in, and the shelf-label words Kroger
# appends. Unit words ("Pint", "LB") and preparation words ("Sliced") count
# too. Only ever read after the ingredient, never in front of it.
PACKAGE_WORDS = frozenset({
    # The package
    "tray", "roll", "bag", "pack", "pk", "packet", "box", "bottle", "jar",
    "can", "carton", "tub", "pint", "quart", "half", "gallon", "shaker",
    "grinder", "stick", "block", "pouch", "sleeve", "chub", "tube",
    "container", "bulb", "bunch", "loose", "multipack",
    # The cut it is sold in
    "fillet", "cutlet", "portion", "piece", "chunk", "spear",
    # Shelf-label words
    "big", "deal", "value", "family", "size", "club", "each",
    "original", "classic", "regular", "light", "lite", "mild", "plain",
    "natural", "organic", "fresh", "frozen", "unsweetened", "sweetened",
    "salted", "unsalted", "reduced", "low", "lean", "fat", "free", "sodium",
    "gluten", "kosher",
})

_AFTER_THE_FOOD = PACKAGE_WORDS | UNIT_WORDS | PREP_WORDS

# Words that make the word before them a taste rather than an ingredient:
# "Garlic Flavored Olive Oil" is olive oil that tastes of garlic. Fine when
# the taste is the ingredient's own - "Oyster Flavored Sauce" is how oyster
# sauce is labelled - and a different product otherwise.
FLAVOUR_WORDS = frozenset({
    "flavored", "flavoured", "flavor", "flavour", "scented", "infused",
})


def align(tokens: list[str], other: list[str]) -> list[str]:
    """`other` with two adjacent words joined where `tokens` has them as one.

    "Corn Starch" and "cornstarch" are the same word written two ways, and
    Kroger uses both. Joining on the evidence of the other side, rather than
    from a list of compounds, keeps the rule to the words actually in play.
    """
    joined = set(tokens)
    out: list[str] = []
    i = 0
    while i < len(other):
        pair = other[i] + other[i + 1] if i + 1 < len(other) else None
        if pair in joined and not {other[i], other[i + 1]} <= joined:
            out.append(pair)
            i += 2
        else:
            out.append(other[i])
            i += 1
    return out


@dataclass(frozen=True)
class Name:
    """A product description, read for what the product is.

    `words` is the name: brand off the front, anything after the name cut
    off. `full` is every word of the description, which is what coverage is
    counted against, since a word after the name ("Sesame Oil, Toasted")
    still says something about the product.
    """

    words: tuple[str, ...]
    full: tuple[str, ...]


def name_of(description: str, brand: str = "") -> Name:
    """A description read as a product name; see the module note."""
    text = description.strip()
    if brand and text.casefold().startswith(brand.casefold()):
        text = text[len(brand):]
    main = _MARKED_BRAND.sub("", _NAME_ENDS.split(text, maxsplit=1)[0])
    return Name(tuple(words(main)), tuple(words(description)))


@cache
def _kind(fdc_id: int) -> str | None:
    """What sort of thing a USDA food is: the last word of its first phrase.

    USDA names foods general-first - "Sauce, worcestershire", "Onions, raw",
    "Ginger root, raw" - so this is a sauce, an onion, a root. The first
    phrase is read as a product name is, so "Soy sauce made from soy and
    wheat" is a sauce.
    """
    found = food(fdc_id)
    if found is None:
        return None
    first = words(_NAME_ENDS.split(_drop_parentheticals(found.description))[0])
    return first[-1] if first else None


@dataclass(frozen=True)
class Wanted:
    """An ingredient, read for the same grammar as a product name.

    A product's name may end in the ingredient's own last word, or in the
    kind of food the ingredient is when the nutrition table knows it. The
    second is what lets "worcestershire" be bought as "Worcestershire Sauce"
    and "sriracha" as "Sriracha Hot Chili Sauce": USDA files both under
    sauces. It does not let "avocado" be bought as "Avocado Oil", because
    USDA files avocados under avocados.
    """

    tokens: tuple[str, ...]
    # The ingredient's own name, without what follows "in" or "with":
    # "chipotle peppers in adobo sauce" is peppers.
    own: tuple[str, ...]
    # The kind of food the nutrition table files the ingredient under.
    kind: str | None
    # The USDA food the ingredient means, if the nutrition table says.
    food: int | None

    @classmethod
    def of(cls, tokens: list[str], key: str) -> "Wanted":
        own = tokens
        for i, token in enumerate(tokens):
            if i and token in ("in", "with", "for"):
                own = tokens[:i]
                break
        default = default_for(key)
        return cls(
            tuple(tokens),
            tuple(own),
            _kind(default.fdc_id) if default else None,
            default.fdc_id if default else None,
        )

    def covered(self, name: Name) -> bool:
        """Whether every word of the ingredient is in the description."""
        mine = align(list(name.full), list(self.tokens))
        present = set(align(mine, list(name.full)))
        return all(t in present for t in mine)

    def _read(self, name: Name) -> tuple[set[str], list[str], int | None]:
        """The ingredient's words, the product's name, and where in the name
        the thing it names is - or None if the name ends in something else.

        Joined and split words are first made to agree (see `align`). The
        thing named is the last word that is the ingredient's own last word
        or its kind, with nothing after it but words about the package.
        """
        full = list(name.full)
        mine = align(full, list(self.tokens))
        named = align(mine, list(name.words))
        own = align(full, list(self.own))
        heads = {own[-1]} if own else set()
        if self.kind:
            heads.add(self.kind)
        for at in range(len(named) - 1, -1, -1):
            if named[at] in heads:
                return set(mine), named, at
            if named[at] not in _AFTER_THE_FOOD and not named[at].isdigit():
                break
        return set(mine), named, None

    def is_named_by(self, name: Name) -> bool:
        """Whether the product is this ingredient rather than something
        carrying its name. Asked once coverage holds.

        Three ways a product can carry every word of the ingredient and be
        something else:

        - Its name ends in another thing: waffles, wraps, almonds, turkey
          breast, avocado oil. The ingredient is only a modifier in it.
        - Its words make a different food out of the ingredient: green
          onions are not onions, brown sugar is not sugar, sweet potatoes are
          not potatoes. Told by the nutrition table, which knows each as a
          food of its own - and knows "yellow onion" and "kosher salt" as the
          same food as onion and salt, so those are not refused.
        - The ingredient is only its taste ("Garlic Flavored Olive Oil"), or
          one half of a mix ("Parmesan Cheese and Red Pepper Flakes").
        """
        mine, named, at = self._read(name)
        if at is None:
            return False
        if self._makes_another_food(mine, named[: at + 1]):
            return False
        full = align(list(mine), list(name.full))
        for before, word in pairwise(full):
            if word in FLAVOUR_WORDS and before not in mine:
                return False
        modifiers = named[:at]
        if "and" in modifiers and "and" not in mine:
            mixed = modifiers[: len(modifiers) - modifiers[::-1].index("and")]
            if _foreign(mixed, mine):
                return False
        return True

    def _makes_another_food(self, mine: set[str], named: list[str]) -> bool:
        """Whether some words of the name, ending at the thing it names, are
        a food the nutrition table holds as different from this one."""
        if self.food is None:
            return False
        for start in range(len(named) - 1):
            run = named[start:]
            if set(run) == mine or not mine <= set(run):
                continue
            other = default_for("-".join(run))
            if other is not None and other.fdc_id != self.food:
                return True
        return False

    def mentions_another_food(self, name: Name) -> bool:
        """Whether the name also names a food that is not this ingredient.

        "Wasabi Horseradish", "Peanut Butter", "Garlic Salt". Not a reason to
        refuse a product - "Tomato Ketchup" and "Beef Flank Steak" are
        exactly what they say - but reason to prefer one that does not, so
        horseradish is bought as horseradish when the shelf has it.
        """
        mine, named, at = self._read(name)
        modifiers = named[:at] if at is not None else named
        return _foreign(modifiers, mine | ({self.kind} if self.kind else set()))


def _foreign(modifiers: list[str], own: set[str]) -> bool:
    """Whether `modifiers` include a food other than `own`.

    Shelf-label words that happen to be foods too - "Fat Free" - are not.
    """
    return any(
        w in food_words() and w not in own and w not in _AFTER_THE_FOOD for w in modifiers
    )
