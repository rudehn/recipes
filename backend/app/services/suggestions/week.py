"""How good a week of dinners is, and why each dinner is in it.

Pure: plain values in, plain values out, no database and no Kroger. The
gatherer in this package builds the `Dish` values; the search tries weeks
against `score`.

A week is scored as one number, in dollars, so its parts trade off directly:

- what is cooked costs its share of each package at today's price;
- a perishable package the week does not finish is thrown out, and what is
  left of it counts again, weighted, so weeks that share fresh food win;
- a dinner not had in a while earns a bonus, and one had (or planned) close
  to the week pays a penalty;
- a third dinner of one protein, or of one cuisine, pays for the sameness;
- a dinner a press of "Suggest dinners" has replaced this week pays for each
  time it was passed over, and every press adds a little chance on top, so
  pressing again moves on through the box rather than trading back and forth
  between the two weeks that fit best.

What counts as perishable is a guess read off the ingredient's key. It is
never shown: a wrong guess makes a week slightly less clever, nothing more.
"""

import math
import re
from collections import Counter, defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date
from typing import Literal

# What a thrown-out perishable counts for, on top of having been paid for.
WASTE_WEIGHT = 1.5
# The freshness bonus, in dollars, reached at FRESH_DAYS since last planned.
FRESH_BONUS = 4.0
FRESH_DAYS = 56
# A recipe planned this close to the week, either side, is all but ruled out.
NEAR_DAYS = 14
NEAR_PENALTY = 8.0
# The price of sameness, for each dinner past the second.
SAME_PROTEIN = 6.0
SAME_CUISINE = 4.0
# What a dinner pays for each press that replaced it this week.
PASSED_OVER = 5.0
# The most chance a press adds to a dinner: drawn afresh for each dinner on
# each press, it lets a dinner that fits the week a little worse come up.
# Less than PASSED_OVER, so chance never brings back what was passed over in
# place of what was not.
WHIM = 4.0
# The smallest discount worth giving as a reason.
SALE_REASON = 0.08
# A shared perishable is a reason only when the week leaves less than this
# much of its last package over.
SHARED_LEFTOVER = 0.5
MAX_REASONS = 3

_PERISHABLE = re.compile(
    r"lime|lemon|cilantro|basil|mint|parsley|dill|scallion|green-onion|cucumber|tomato|"
    r"lettuce|spinach|broccoli|bell-pepper|jalapeno|mushroom|cabbage|zucchini|green-bean|"
    r"avocado|chicken|beef|pork|turkey|salmon|shrimp|fish|milk|cream|yogurt|feta|cotija|"
    r"sprout|ginger|kale|coleslaw|salad|tortilla|thai-chili|shallot|carrot|celery|herb|"
    r"bok-choy|snap-pea|snow-pea|asparagus|cauliflower|eggplant|squash|berr|banana|mango"
)
# What keeps, though its name says otherwise: lime juice, chicken broth.
_KEEPS = re.compile(
    r"juice|broth|stock|powder|sauce|dried|paste|bouillon|canned|seasoning|flake|extract|"
    r"frozen|ground-ginger|oil|vinegar|dressing"
)
# Checked in this order, so "chicken sausage" is chicken and not sausage.
_PROTEINS = ("salmon", "shrimp", "fish", "turkey", "beef", "pork", "chicken", "tofu", "lentil")
_CUISINES = (
    "thai",
    "greek",
    "japanese",
    "korean",
    "chinese",
    "mexican",
    "indian",
    "american",
    "asian",
)
_LEADING = re.compile(
    r"^(?:(?:easy|quick|healthy|simple|homemade|slow cooker|instant pot|blackstone|"
    r"the best|the ultimate|best|\d+[- ]minute)\s+)+",
    re.IGNORECASE,
)
_TRAILING = re.compile(r"\s+(?:recipe|in \d+ minutes)$", re.IGNORECASE)


@dataclass(frozen=True)
class Use:
    """How much of one product a dinner uses.

    `share` is in packages (or, for loose produce, in the units it is priced
    by); `price` is today's, `regular` the shelf price without offers.
    """

    key: str
    share: float
    price: float
    regular: float | None
    loose: bool


@dataclass(frozen=True)
class Dish:
    """A dinner, as the score sees it.

    `fixed` is a dinner the owner chose (on the plan, or picked by hand); it
    counts for cost, sharing and variety but earns no freshness. `near` says
    the recipe is planned within NEAR_DAYS of the week, outside it. `priced`
    is false for a recipe too little of which could be priced to trust.
    `passed` counts the presses that replaced it this week; `whim` is the
    chance the current press gave it, in dollars, between 0 and WHIM.
    """

    recipe_id: int
    title: str
    uses: tuple[Use, ...]
    protein: str
    cuisine: str | None
    last: date | None
    near: bool
    priced: bool
    fixed: bool
    passed: int = 0
    whim: float = 0.0


@dataclass(frozen=True)
class Reason:
    kind: Literal["share", "sale", "fresh"]
    text: str


def perishable(key: str) -> bool:
    """Whether what is left of a package of this goes off within the week."""
    return bool(_PERISHABLE.search(key)) and not _KEEPS.search(key)


def protein_of(title: str, keys: Iterable[str]) -> str:
    """A dinner's main protein: from its title if that says, else its
    ingredients, ignoring broths and sauces that only taste of one."""
    lowered = title.lower()
    if "vegetarian" in lowered or "veggie" in lowered:
        return "vegetarian"
    for protein in _PROTEINS:
        if protein in lowered:
            return protein
    real = [key for key in keys if not _KEEPS.search(key)]
    for protein in _PROTEINS:
        if any(protein in key for key in real):
            return protein
    return "vegetarian"


def cuisine_of(tags: Iterable[str]) -> str | None:
    """A recipe's cuisine from its tags, the most specific there is."""
    have = set(tags)
    return next((cuisine for cuisine in _CUISINES if cuisine in have), None)


def short_title(title: str) -> str:
    """A title as a reason names it: without its asides or its sales pitch."""
    title = re.sub(r"\([^)]*\)|\{[^}]*\}", "", title)
    title = " ".join(title.split())
    title = _TRAILING.sub("", _LEADING.sub("", title))
    return title.strip() or " ".join(title.split())


def cost(dish: Dish) -> float:
    """What a dinner's ingredients cost, as shares of their packages."""
    return sum(use.share * use.price for use in dish.uses)


def freshness(dish: Dish, week_start: date) -> float:
    """The bonus, in dollars, for a dinner not had in a while; a penalty for
    one planned close to the week; nothing for a dinner already chosen."""
    if dish.fixed:
        return 0.0
    if dish.near:
        return -NEAR_PENALTY
    if dish.last is None:
        return FRESH_BONUS
    days = max((week_start - dish.last).days, 0)
    return FRESH_BONUS * min(days, FRESH_DAYS) / FRESH_DAYS


def passing(dish: Dish) -> float:
    """What a dinner pays, in dollars, for having been passed over this week,
    and the press's chance on top; nothing for a dinner already chosen."""
    if dish.fixed:
        return 0.0
    return PASSED_OVER * dish.passed + dish.whim


def _totals(dishes: Iterable[Dish]) -> tuple[dict[str, float], dict[str, Use]]:
    totals: dict[str, float] = defaultdict(float)
    first: dict[str, Use] = {}
    for dish in dishes:
        for use in dish.uses:
            totals[use.key] += use.share
            first.setdefault(use.key, use)
    return totals, first


def _left_over(total: float) -> float:
    return math.ceil(total - 1e-6) - total


def waste(dishes: Iterable[Dish]) -> float:
    """What the week throws out: the unfinished part of each perishable
    package. Loose produce is bought to the amount and leaves nothing."""
    totals, first = _totals(dishes)
    return sum(
        _left_over(total) * first[key].price
        for key, total in totals.items()
        if perishable(key) and not first[key].loose
    )


def score(dishes: Sequence[Dish], week_start: date, fill_cost: float) -> float:
    """The week's score in dollars; lower is better.

    An unpriced dinner is charged `fill_cost` (the median priced dinner), so
    it neither wins nor loses on price.
    """
    spent = sum(cost(dish) if dish.priced else fill_cost for dish in dishes)
    fresh = sum(freshness(dish, week_start) for dish in dishes)
    proteins = Counter(dish.protein for dish in dishes)
    cuisines = Counter(dish.cuisine for dish in dishes if dish.cuisine)
    sameness = sum(max(n - 2, 0) * SAME_PROTEIN for n in proteins.values()) + sum(
        max(n - 2, 0) * SAME_CUISINE for n in cuisines.values()
    )
    passed = sum(passing(dish) for dish in dishes)
    return spent + WASTE_WEIGHT * waste(dishes) - fresh + sameness + passed


def reasons(dish: Dish, week: Sequence[Dish], week_start: date) -> list[Reason]:
    """Why `dish` is in `week`, best first: fresh food it shares with another
    dinner, then its biggest discount, then how long since it was had."""
    found: list[Reason] = []
    totals, _ = _totals(week)
    seen: set[str] = set()
    for use in dish.uses:
        if use.key in seen or use.loose or not perishable(use.key):
            continue
        seen.add(use.key)
        partner = next(
            (
                other
                for other in week
                if other is not dish and any(u.key == use.key for u in other.uses)
            ),
            None,
        )
        if partner is None or _left_over(totals[use.key]) >= SHARED_LEFTOVER:
            continue
        name = use.key.replace("-", " ")
        found.append(Reason("share", f"{name}, also in {short_title(partner.title)}"))
        if len(found) == 2:
            break

    discounts = [
        (1 - use.price / use.regular, use)
        for use in dish.uses
        if use.regular and use.price < use.regular
    ]
    if discounts:
        off, use = max(discounts, key=lambda pair: pair[0])
        if off >= SALE_REASON:
            found.append(
                Reason("sale", f"{use.key.replace('-', ' ')} {math.floor(off * 100)}% off")
            )

    found.append(Reason("fresh", _last_had(dish.last, week_start)))
    return found[:MAX_REASONS]


def _last_had(last: date | None, week_start: date) -> str:
    if last is None:
        return "not planned before"
    days = (week_start - last).days
    if days < 7:
        return "had this week" if days <= 0 else f"last had {days} days ago"
    weeks = days // 7
    return "last had a week ago" if weeks == 1 else f"last had {weeks} weeks ago"
