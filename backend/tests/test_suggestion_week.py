"""Scoring a week of dinners, and saying why each is in it. Pure: no database."""

from datetime import date, timedelta

import pytest

from app.services.suggestions.week import (
    PASSED_OVER,
    Dish,
    Use,
    cuisine_of,
    freshness,
    perishable,
    protein_of,
    reasons,
    score,
    short_title,
)

WEEK = date(2026, 12, 14)


def use(key: str, share: float, price: float = 3.0, regular: float | None = None, loose=False):
    return Use(key=key, share=share, price=price, regular=regular, loose=loose)


def dish(
    recipe_id: int,
    *uses: Use,
    title: str = "",
    protein: str = "vegetarian",
    cuisine: str | None = None,
    last: date | None = None,
    near: bool = False,
    priced: bool = True,
    fixed: bool = True,
    passed: int = 0,
    whim: float = 0.0,
) -> Dish:
    return Dish(
        recipe_id=recipe_id,
        title=title or f"Dish {recipe_id}",
        uses=tuple(uses),
        protein=protein,
        cuisine=cuisine,
        last=last,
        near=near,
        priced=priced,
        fixed=fixed,
        passed=passed,
        whim=whim,
    )


def test_shared_perishables_score_better_than_two_half_bags():
    shared = [dish(1, use("cilantro", 0.5)), dish(2, use("cilantro", 0.5))]
    apart = [dish(1, use("cilantro", 0.5)), dish(2, use("parsley", 0.5))]
    assert score(shared, WEEK, 0) < score(apart, WEEK, 0)
    # Half a bunch each of two herbs throws out a bunch's worth, weighted 1.5.
    assert score(apart, WEEK, 0) - score(shared, WEEK, 0) == pytest.approx(4.5)


def test_leftover_rice_is_not_waste():
    assert score([dish(1, use("rice", 0.5, price=5.0))], WEEK, 0) == pytest.approx(2.5)


def test_loose_produce_leaves_nothing_over():
    loose = dish(1, use("jalapeno", 0.2, price=2.0, loose=True))
    assert score([loose], WEEK, 0) == pytest.approx(0.4)


def test_a_third_chicken_dinner_costs_six():
    three = [dish(i, protein="chicken") for i in (1, 2, 3)]
    mixed = [dish(1, protein="chicken"), dish(2, protein="chicken"), dish(3, protein="beef")]
    assert score(three, WEEK, 0) - score(mixed, WEEK, 0) == pytest.approx(6.0)


def test_a_third_dinner_of_one_cuisine_costs_four():
    three = [dish(i, protein=p, cuisine="thai") for i, p in ((1, "a"), (2, "b"), (3, "c"))]
    mixed = [
        dish(1, protein="a", cuisine="thai"),
        dish(2, protein="b", cuisine="thai"),
        dish(3, protein="c", cuisine="greek"),
    ]
    assert score(three, WEEK, 0) - score(mixed, WEEK, 0) == pytest.approx(4.0)


def test_freshness_is_full_at_eight_weeks_and_for_never():
    assert freshness(dish(1, fixed=False), WEEK) == pytest.approx(4.0)
    eight_weeks = dish(1, fixed=False, last=WEEK - timedelta(weeks=8))
    assert freshness(eight_weeks, WEEK) == pytest.approx(4.0)
    four_weeks = dish(1, fixed=False, last=WEEK - timedelta(weeks=4))
    assert freshness(four_weeks, WEEK) == pytest.approx(2.0)
    # A dinner already on the plan was chosen: it is not scored for freshness.
    assert freshness(dish(1, fixed=True), WEEK) == 0


def test_a_recipe_planned_near_the_week_is_penalised():
    near = dish(1, fixed=False, near=True, last=WEEK - timedelta(days=5))
    assert freshness(near, WEEK) == pytest.approx(-8.0)
    assert score([near], WEEK, 0) == pytest.approx(8.0)


def test_unpriced_dishes_pay_the_fill_cost():
    unpriced = dish(1, use("saffron", 0.1, price=20.0), priced=False)
    assert score([unpriced], WEEK, 7.5) == pytest.approx(7.5)


@pytest.mark.parametrize("key", ["lime", "green-onion", "chicken-breast", "cherry-tomato"])
def test_fresh_food_is_perishable(key):
    assert perishable(key)


@pytest.mark.parametrize(
    "key", ["lemon-juice", "chicken-broth", "garlic-powder", "soy-sauce", "rice", "fish-sauce"]
)
def test_what_keeps_is_not_perishable(key):
    assert not perishable(key)


def test_protein_prefers_the_title():
    assert protein_of("Rainbow Vegetarian Pad Thai", ["chicken-broth", "egg"]) == "vegetarian"
    assert protein_of("Greek Chicken", []) == "chicken"
    assert protein_of("Bowls", ["ground-beef"]) == "beef"
    assert protein_of("Noodles", ["fish-sauce", "chicken-stock"]) == "vegetarian"


def test_cuisine_prefers_specific_tags():
    assert cuisine_of(["asian", "japanese"]) == "japanese"
    assert cuisine_of(["asian", "dinner"]) == "asian"
    assert cuisine_of(["dinner"]) is None


def test_short_titles_drop_the_trimmings():
    assert short_title("Slow Cooker Beef Ramen Noodles (Easy)") == "Beef Ramen Noodles"
    assert short_title("Healthy Chicken Ramen Bowl {clean eating}") == "Chicken Ramen Bowl"
    assert short_title("Easy Korean Ground Beef Recipe") == "Korean Ground Beef"


def test_reasons_name_the_dinner_that_shares():
    ramen = dish(1, use("green-onion", 0.5), title="Slow Cooker Beef Ramen Noodles (Easy)")
    potatoes = dish(2, use("green-onion", 0.4), title="Loaded Baked Potatoes")
    week = [ramen, potatoes]
    assert reasons(potatoes, week, WEEK)[0].kind == "share"
    assert reasons(potatoes, week, WEEK)[0].text == "green onion, also in Beef Ramen Noodles"
    assert reasons(ramen, week, WEEK)[0].text == "green onion, also in Loaded Baked Potatoes"


def test_sharing_that_still_wastes_most_of_the_package_is_not_a_reason():
    a = dish(1, use("ginger", 0.1))
    b = dish(2, use("ginger", 0.1))
    assert [r.kind for r in reasons(a, [a, b], WEEK)] == ["fresh"]


def test_a_sale_reason_needs_eight_percent():
    on_sale = dish(1, use("ground-beef", 1, price=5.79, regular=6.79), fixed=False)
    barely = dish(2, use("rice", 1, price=4.89, regular=5.0), fixed=False)
    assert reasons(on_sale, [on_sale], WEEK)[0].text == "ground beef 14% off"
    assert [r.kind for r in reasons(barely, [barely], WEEK)] == ["fresh"]


def test_freshness_says_when_it_was_last_had():
    never = dish(1, fixed=False)
    weeks = dish(2, fixed=False, last=WEEK - timedelta(days=58))
    assert reasons(never, [never], WEEK)[-1].text == "not planned before"
    assert reasons(weeks, [weeks], WEEK)[-1].text == "last had 8 weeks ago"


def test_at_most_three_reasons():
    many = dish(
        1,
        use("lime", 0.5, regular=4.0),
        use("cilantro", 0.5),
        use("green-onion", 0.5),
        fixed=False,
    )
    partner = dish(2, use("lime", 0.5), use("cilantro", 0.5), use("green-onion", 0.5))
    found = reasons(many, [many, partner], WEEK)
    assert len(found) == 3
    assert [r.kind for r in found] == ["share", "share", "sale"]


def test_each_pass_counts_against_a_dinner():
    fresh = dish(1, fixed=False)
    once = dish(1, fixed=False, passed=1)
    twice = dish(1, fixed=False, passed=2)
    assert score([once], WEEK, 0) - score([fresh], WEEK, 0) == pytest.approx(PASSED_OVER)
    assert score([twice], WEEK, 0) - score([fresh], WEEK, 0) == pytest.approx(2 * PASSED_OVER)


def test_a_whim_counts_against_a_dinner():
    plain = dish(1, fixed=False)
    assert score([dish(1, fixed=False, whim=1.5)], WEEK, 0) - score(
        [plain], WEEK, 0
    ) == pytest.approx(1.5)


def test_a_chosen_dinner_pays_nothing_for_passes():
    assert score([dish(1, passed=3, whim=2.0)], WEEK, 0) == score([dish(1)], WEEK, 0)
