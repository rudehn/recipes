"""Kitchen figures for ingredients: what a cup weighs, and how they are counted.

Data only. The lookups that read these live elsewhere: `services.weights`
answers what an amount weighs, for costing and nutrition alike, and
`kroger.units` decides when a recipe's count and a shop's count are the same
thing.

Recipes measure by volume and shops sell by weight, and there is no general
rule between them: a cup of flour is about 125 g, a cup of sugar 200 g, a cup
of honey 340 g. USDA weighed kitchen portions for most foods, and those come
first, because they belong to the food the ingredient is counted as. This
table answers for a volume USDA did not weigh, and for an ingredient with no
food at all.

It is deliberately hand-curated rather than derived, in the same spirit as
the unit vocabulary in `services.amount` and `PREP_WORDS`. Every figure here
is a rounded standard kitchen conversion, and being a few grams out costs
nothing: this decides which package to buy and roughly what a recipe costs,
so the difference between 120 g and 125 g of flour never changes an answer.
"""

# Grams per US cup.
GRAMS_PER_CUP: dict[str, float] = {
    # Flours and dry baking
    "flour": 125.0,
    "bread-flour": 127.0,
    "cake-flour": 114.0,
    "whole-wheat-flour": 120.0,
    "almond-flour": 96.0,
    "cornmeal": 157.0,
    "cornstarch": 128.0,
    "breadcrumb": 108.0,
    "panko": 60.0,
    # Named for itself, since the walk would otherwise reach "breadcrumb" -
    # which weighs nearly twice as much a cup - before it reached "panko".
    "panko-breadcrumb": 60.0,
    "oat": 90.0,
    "rolled-oat": 90.0,
    # Sugars and syrups
    "sugar": 200.0,
    "brown-sugar": 220.0,
    "powdered-sugar": 120.0,
    "honey": 340.0,
    "maple-syrup": 322.0,
    "molasses": 337.0,
    "corn-syrup": 328.0,
    # Fats
    "butter": 227.0,
    "oil": 218.0,
    "olive-oil": 216.0,
    "coconut-oil": 218.0,
    "shortening": 205.0,
    # Dairy and wet things, all close to water and none of them exactly it
    "water": 236.0,
    "milk": 242.0,
    "buttermilk": 245.0,
    "cream": 238.0,
    "half-and-half": 242.0,
    "evaporated-milk": 252.0,
    "condensed-milk": 306.0,
    "coconut-milk": 240.0,
    "yogurt": 245.0,
    "sour-cream": 230.0,
    "cream-cheese": 232.0,
    "ricotta": 246.0,
    "broth": 240.0,
    "stock": 240.0,
    "wine": 236.0,
    "vinegar": 239.0,
    "juice": 240.0,
    # Cheeses, as a recipe measures them
    "cheese": 113.0,
    "parmesan": 100.0,
    "parmesan-cheese": 100.0,
    "cheddar": 113.0,
    # Condiments
    "soy-sauce": 255.0,
    "ketchup": 240.0,
    "mayonnaise": 220.0,
    "mustard": 249.0,
    "tomato-sauce": 245.0,
    "tomato-paste": 262.0,
    "salsa": 240.0,
    "peanut-butter": 258.0,
    "applesauce": 244.0,
    "pumpkin-puree": 245.0,
    # Grains, pulses and seeds
    "rice": 185.0,
    "jasmine-rice": 185.0,
    "basmati-rice": 185.0,
    "quinoa": 170.0,
    "couscous": 173.0,
    "lentil": 192.0,
    "bean": 180.0,
    "chickpea": 164.0,
    # Nuts, chocolate, fruit
    "almond": 143.0,
    "walnut": 117.0,
    "pecan": 99.0,
    "peanut": 146.0,
    "cashew": 137.0,
    "chocolate-chip": 170.0,
    "cocoa": 85.0,
    "cocoa-powder": 85.0,
    "raisin": 145.0,
    "coconut": 93.0,
    # Vegetables and fruit, as a recipe measures them: chopped, diced, or
    # kernels off the cob. The shop sells most of these by weight or by the
    # can, so without these a recipe's "3 cups corn" against a 10 oz can
    # could not be related at all, and the cart ordered one can for nine.
    "corn": 165.0,
    "corn-kernel": 165.0,
    "sweet-corn": 165.0,
    "onion": 160.0,
    "red-onion": 160.0,
    "yellow-onion": 160.0,
    "green-onion": 100.0,
    "shallot": 160.0,
    "tomato": 180.0,
    "cherry-tomato": 150.0,
    "bell-pepper": 150.0,
    "red-bell-pepper": 150.0,
    "green-bell-pepper": 150.0,
    "jalapeno": 90.0,
    "carrot": 128.0,
    "celery": 100.0,
    "potato": 150.0,
    "sweet-potato": 133.0,
    "cabbage": 90.0,
    "spinach": 30.0,
    "kale": 67.0,
    "lettuce": 55.0,
    "cilantro": 16.0,
    "parsley": 60.0,
    "basil": 24.0,
    "mushroom": 70.0,
    "broccoli": 90.0,
    "cauliflower": 100.0,
    "zucchini": 125.0,
    "cucumber": 120.0,
    "garlic": 136.0,
    "ginger": 96.0,
    "pea": 145.0,
    "green-bean": 110.0,
    "avocado": 150.0,
    "banana": 150.0,
    "apple": 125.0,
    "strawberry": 150.0,
    "blueberry": 150.0,
    "berry": 150.0,
    # Seasonings measured in spoons more often than cups, but no less real
    "salt": 273.0,
    "kosher-salt": 240.0,
    "baking-soda": 220.0,
    "baking-powder": 192.0,
    "vanilla-extract": 208.0,
    # Spice blends and seasonings with no USDA food of their own. The salty
    # ones - burger, taco, cajun, steak - are near 3 g a teaspoon; blends of
    # dried leaves are a third of that. Without these, two teaspoons of
    # burger seasoning were costed as the whole 6 oz jar.
    "seasoning": 140.0,
    "seasoning-mix": 150.0,
    "italian-seasoning": 58.0,
    "poultry-seasoning": 72.0,
    "herbes-de-provence": 58.0,
    "tajin": 135.0,
    # Pastes, thick and heavier than water
    "gochujang": 290.0,
    "miso": 275.0,
}


# Ingredients a recipe counts in the same pieces the shop does. "2 eggs"
# against a "12 ct" carton is arithmetic; "6 cloves garlic" against a "1 ct"
# bulb is not, and multiplying bought six bulbs. So counts are refused unless
# the ingredient is one of these, where a recipe's unit and Kroger's are the
# same object. Curated for the same reason as the table above: there is no
# rule, only a list.
SOLD_BY_THE_PIECE: frozenset[str] = frozenset({
    "egg",
    "tortilla",
    "bun",
    "hamburger-bun",
    "hot-dog-bun",
    "bagel",
    "pita",
    "taco-shell",
    "english-muffin",
    "croissant",
    "hot-dog",
    "sausage-link",
    # One of each to an egg, so a white is a share of the carton.
    "egg-white",
    "egg-yolk",
})


# Words that say a recipe counts parts of the shop's piece rather than the
# piece. Garlic is sold as a bulb and counted in cloves; celery as a bunch
# and counted in stalks. A count of these against a count of the packages
# they come in is a count of different things, whatever department the
# package is from.
SUB_PIECE_WORDS: frozenset[str] = frozenset({
    "clove", "stalk", "rib", "sprig", "leaf", "slice", "wedge", "segment",
    "floret", "kernel", "seed", "piece",
})


# Ingredients whose whole name says the same thing, because the shop's piece
# is a bunch of them and the recipe counts them one at a time. Kroger's green
# onions are "1 each", meaning a bunch, so "4 green onions" bought four
# bunches - the bulb-and-clove mistake without a word to give it away. Named
# rather than derived: only the shop knows what it packs together. Garlic is
# here for a name with no "clove" in it, as an owner's merge of "garlic clove"
# into "garlic" leaves: nutrition weighs a bare count of it as cloves too.
SUB_PIECE_KEYS: frozenset[str] = frozenset({
    "garlic",
    "green-onion",
    "scallion",
    "spring-onion",
    "celery",
    "asparagus-spear",
    "radish",
})


# What one of the shop's pieces gives of an ingredient, in grams, where the
# shop counts a whole the recipe measures part of: a bulb of garlic and its
# cloves, a bunch of cilantro and a quarter cup of it, a lemon and its zest.
# Without a figure the two cannot be related and the recipe is charged the
# whole bulb for two cloves. Also what one block of a multipack weighs, so
# "6 ct / 3 oz" ramen reads as six three-ounce blocks. Read by walking the
# name down, like the tables above; rounded typical figures, since a bunch
# of herbs is not a standard weight and only the share depends on it.
SHOP_PIECE_GRAMS: dict[str, float] = {
    "garlic": 50.0,
    "garlic-clove": 50.0,
    "cilantro": 70.0,
    "parsley": 60.0,
    "green-onion": 100.0,
    "scallion": 100.0,
    "spring-onion": 100.0,
    "celery": 450.0,
    "lemon-zest": 6.0,
    "lime-zest": 2.0,
    "orange-zest": 10.0,
    "ramen-noodle": 85.0,
}
