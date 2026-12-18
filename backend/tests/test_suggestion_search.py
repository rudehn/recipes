"""Finding a good week of dinners by swapping one night at a time. Pure."""

import random
from datetime import date

import pytest
from test_suggestion_week import dish, use

from app.services.suggestions import search
from app.services.suggestions.search import STARTS, fill
from app.services.suggestions.week import score

WEEK = date(2026, 12, 14)


def candidates(n: int, first: int = 100):
    return [dish(i, fixed=False, protein=f"p{i}") for i in range(first, first + n)]


def test_it_fills_the_nights_asked_for():
    chosen = fill([], candidates(10), 3, WEEK, 0, random.Random(1))
    assert len(chosen) == 3
    assert len({d.recipe_id for d in chosen}) == 3


def test_it_shares_with_what_is_fixed():
    fixed = [dish(1, use("cilantro", 0.5))]
    sharing = dish(2, use("cilantro", 0.5), fixed=False, protein="a")
    others = [dish(i, use(f"herb-{i}", 0.5), fixed=False, protein=f"p{i}") for i in range(3, 9)]
    chosen = fill(fixed, [*others, sharing], 1, WEEK, 0, random.Random(1))
    assert [d.recipe_id for d in chosen] == [2]


def test_the_same_seed_gives_the_same_week():
    pool = [
        dish(i, use(f"k{i % 4}", 0.3 + i / 50), fixed=False, protein=f"p{i % 3}") for i in range(20)
    ]
    first = fill([], pool, 5, WEEK, 0, random.Random(7))
    again = fill([], pool, 5, WEEK, 0, random.Random(7))
    assert [d.recipe_id for d in first] == [d.recipe_id for d in again]


def test_avoided_recipes_come_last():
    pool = candidates(3)
    avoid = frozenset({pool[0].recipe_id})
    two = fill([], pool, 2, WEEK, 0, random.Random(1), avoid=avoid)
    assert {d.recipe_id for d in two} == {pool[1].recipe_id, pool[2].recipe_id}
    three = fill([], pool, 3, WEEK, 0, random.Random(1), avoid=avoid)
    assert {d.recipe_id for d in three} == {d.recipe_id for d in pool}


def test_more_nights_than_candidates_suggests_what_there_is():
    assert len(fill([], candidates(2), 5, WEEK, 0, random.Random(1))) == 2


def test_zero_nights_suggests_nothing():
    assert fill([], candidates(5), 0, WEEK, 0, random.Random(1)) == []


def random_box(rng: random.Random, n: int) -> list:
    keys = [f"key-{i}" for i in range(150)] + [f"lime-{i}" for i in range(30)]
    # One ingredient is one product, at one price, whichever recipe uses it.
    prices = {key: rng.uniform(1, 9) for key in keys}

    def some_use():
        key = rng.choice(keys)
        return use(key, rng.uniform(0.1, 1.2), prices[key])

    return [
        dish(
            i,
            *(some_use() for _ in range(8)),
            fixed=False,
            protein=rng.choice(["chicken", "beef", "pork", "vegetarian", "salmon"]),
            cuisine=rng.choice(["thai", "greek", "japanese", None]),
            priced=rng.random() > 0.2,
            passed=rng.choice([0, 0, 0, 1, 2]),
            whim=rng.uniform(0, 4),
        )
        for i in range(n)
    ]


def test_the_week_found_is_scored_as_score_scores_it():
    """The search keeps its own running totals for speed; the week it returns
    must be no worse than any single swap by the real score."""
    rng = random.Random(3)
    box = random_box(rng, 40)
    fixed = [dish(1000, use("lime-1", 0.4))]
    chosen = fill(fixed, box, 5, WEEK, 6.0, random.Random(5))
    best = score([*fixed, *chosen], WEEK, 6.0)
    for i in range(len(chosen)):
        for other in box:
            if other in chosen:
                continue
            swapped = [*chosen[:i], other, *chosen[i + 1 :]]
            assert score([*fixed, *swapped], WEEK, 6.0) >= best - 1e-6


def test_two_hundred_recipes_score_a_whole_week_only_once_per_start(monkeypatch):
    """What keeps 200 recipes fast: a swap is scored by what it changes, and
    the whole week is scored once per start, never once per swap tried.
    Counting those whole scorings holds that on any machine, where a clock
    would fail on a busy one."""
    scored = []

    def counted(dishes, week_start, fill_cost):
        scored.append(len(dishes))
        return score(dishes, week_start, fill_cost)

    monkeypatch.setattr(search, "score", counted)
    box = random_box(random.Random(11), 200)
    chosen = fill([], box, 7, WEEK, 6.0, random.Random(2), starts=STARTS)
    assert len(chosen) == 7
    # Each dinner alone, to find the first start, then each start's week.
    assert scored.count(1) == len(box)
    assert scored.count(7) == STARTS
    assert len(scored) == len(box) + STARTS


@pytest.mark.parametrize("seed", range(5))
def test_planning_together_beats_planning_night_by_night(seed):
    """The point of the whole thing: a week chosen together scores better
    than the seven dinners that each look best alone."""
    rng = random.Random(seed)
    box = random_box(rng, 60)
    together = fill([], box, 7, WEEK, 6.0, random.Random(seed))
    alone = sorted(box, key=lambda d: score([d], WEEK, 6.0))[:7]
    assert score(together, WEEK, 6.0) <= score(alone, WEEK, 6.0)


def test_a_dinner_passed_over_gives_way_to_one_that_fits_a_little_worse():
    fixed = [dish(1, use("cilantro", 0.5))]
    sharing = dish(2, use("cilantro", 0.5), fixed=False, protein="a", passed=1)
    other = dish(3, use("parsley", 0.5), fixed=False, protein="b")
    chosen = fill(fixed, [sharing, other], 1, WEEK, 0, random.Random(1))
    assert [d.recipe_id for d in chosen] == [3]
