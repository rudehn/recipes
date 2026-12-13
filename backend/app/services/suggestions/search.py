"""Finding a good week: start somewhere, swap one night while it helps.

Each start fills the open nights, then tries every candidate in every night
and keeps any swap that lowers the week's score, until none does. The best
of several starts wins. The first start is the dinners that look best on
their own, so the result is never worse than choosing night by night; the
rest are random, which is also what makes "a different week" different.

A swap is scored by what it changes - the ingredients of the dinner going
out and the one coming in, two proteins, two cuisines - rather than by
scoring the whole week again. `week.score` stays the definition; the tests
hold the two to agreeing.
"""

import math
import random
from collections import Counter, defaultdict
from collections.abc import Sequence
from datetime import date

from .week import (
    SAME_CUISINE,
    SAME_PROTEIN,
    WASTE_WEIGHT,
    Dish,
    cost,
    freshness,
    passing,
    perishable,
    score,
)

# How many starts each search makes. More finds slightly better weeks, more
# slowly; 200 recipes and 7 nights stay well under a second at this.
STARTS = 12


class _Week:
    """A week's running totals, so a swap can be scored by what it changes."""

    def __init__(self, dishes: Sequence[Dish], week_start: date, fill_cost: float, wasting):
        self.week_start = week_start
        self.fill_cost = fill_cost
        # key -> price, for the keys whose leftovers are thrown out.
        self.wasting: dict[str, float] = wasting
        self.totals: dict[str, float] = defaultdict(float)
        self.proteins: Counter[str] = Counter()
        self.cuisines: Counter[str] = Counter()
        self.value = 0.0
        for dish in dishes:
            self._add(dish, 1)
        self.value = score(dishes, week_start, fill_cost)

    def _own(self, dish: Dish) -> float:
        """The parts of the score that belong to one dinner alone."""
        spent = cost(dish) if dish.priced else self.fill_cost
        return spent - freshness(dish, self.week_start) + passing(dish)

    def _add(self, dish: Dish, sign: int) -> None:
        for use in dish.uses:
            self.totals[use.key] += sign * use.share
        self.proteins[dish.protein] += sign
        if dish.cuisine:
            self.cuisines[dish.cuisine] += sign

    def _waste_of(self, key: str, total: float) -> float:
        price = self.wasting.get(key)
        if price is None:
            return 0.0
        return (math.ceil(total - 1e-6) - total) * price

    def delta(self, out: Dish, into: Dish) -> float:
        """How the score would change if `out` left and `into` came in."""
        change = self._own(into) - self._own(out)
        shares: dict[str, float] = defaultdict(float)
        for use in out.uses:
            shares[use.key] -= use.share
        for use in into.uses:
            shares[use.key] += use.share
        for key, moved in shares.items():
            if key in self.wasting:
                now = self.totals[key]
                change += WASTE_WEIGHT * (
                    self._waste_of(key, now + moved) - self._waste_of(key, now)
                )
        change += _sameness_change(self.proteins, out.protein, into.protein, SAME_PROTEIN)
        change += _sameness_change(self.cuisines, out.cuisine, into.cuisine, SAME_CUISINE)
        return change

    def swap(self, out: Dish, into: Dish) -> None:
        self.value += self.delta(out, into)
        self._add(out, -1)
        self._add(into, 1)


def _past_two(n: int) -> int:
    return max(n - 2, 0)


def _sameness_change(counts: Counter, out: str | None, into: str | None, price: float) -> float:
    if out == into:
        return 0.0
    change = 0.0
    if out:
        change += price * (_past_two(counts[out] - 1) - _past_two(counts[out]))
    if into:
        change += price * (_past_two(counts[into] + 1) - _past_two(counts[into]))
    return change


def fill(
    fixed: Sequence[Dish],
    candidates: Sequence[Dish],
    nights: int,
    week_start: date,
    fill_cost: float,
    rng: random.Random,
    avoid: frozenset[int] = frozenset(),
    starts: int = STARTS,
) -> list[Dish]:
    """The candidates to fill `nights` with, alongside the `fixed` dinners.

    Recipes in `avoid` are offered only when the rest cannot fill the nights.
    Fewer than `nights` come back when there are fewer candidates.
    """
    fresh = [dish for dish in candidates if dish.recipe_id not in avoid]
    pool = fresh if len(fresh) >= nights else list(candidates)
    count = min(nights, len(pool))
    if count <= 0:
        return []
    wasting: dict[str, float] = {}
    for dish in (*fixed, *pool):
        for use in dish.uses:
            if not use.loose and perishable(use.key):
                wasting.setdefault(use.key, use.price)

    alone = sorted(pool, key=lambda dish: score([dish], week_start, fill_cost))[:count]
    best: list[Dish] | None = None
    best_value = math.inf
    for start in range(starts):
        chosen = list(alone) if start == 0 else rng.sample(pool, count)
        week = _Week([*fixed, *chosen], week_start, fill_cost, wasting)
        improved = True
        while improved:
            improved = False
            for night in range(count):
                for into in pool:
                    if into in chosen:
                        continue
                    if week.delta(chosen[night], into) < -1e-9:
                        week.swap(chosen[night], into)
                        chosen[night] = into
                        improved = True
        if week.value < best_value - 1e-9:
            best, best_value = chosen, week.value
    return best or []
