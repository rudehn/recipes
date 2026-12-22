from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    StringConstraints,
    field_validator,
    model_validator,
)

from .models import MEAL_ORDER
from .services.amount import Measure
from .services.recipe_source import without_tracking
from .services.repeats import from_mask

Meal = Literal["breakfast", "lunch", "dinner", "snack"]

# The longest a tag can be. Saving cuts a tag to it, the list filter refuses
# a longer one, and the importer drops a longer suggestion; one number, so
# none of them can admit a tag another would not.
MAX_TAG_LENGTH = 50
# A tag filter names tags no longer than a tag can be, and no more of them
# than anyone narrowing a recipe box would tap. Each one is a subquery, so an
# unbounded list would be an unbounded query.
TagName = Annotated[str, StringConstraints(max_length=MAX_TAG_LENGTH)]
MAX_TAG_FILTERS = 20
# Ingredient keys are canonical keys, the same width the merge tables hold.
MAX_INGREDIENT_KEY_LENGTH = 300
IngredientKey = Annotated[str, StringConstraints(max_length=MAX_INGREDIENT_KEY_LENGTH)]


class StoreOut(BaseModel):
    """A Kroger store, carried exactly as Kroger describes it."""

    model_config = ConfigDict(from_attributes=True)

    location_id: str
    name: str
    address: str
    chain: str


class StoreSelection(BaseModel):
    location_id: str = Field(min_length=1, max_length=32)


class PricingStatus(BaseModel):
    """Whether the Kroger integration is configured, and against which store.

    `enabled` being false is a normal state, not a failure: pricing is opt-in
    and the rest of the app does not depend on it. `enabled` with no `store`
    is the half-configured state - credentials present, nowhere to price
    against - and prices cannot be shown until a store is chosen.
    """

    enabled: bool
    store: StoreOut | None = None


# Why a line's number is what it is, when the reason is a problem. One
# vocabulary for both halves of the arithmetic: the recipe side
# (`services.lint`) and the product side (`kroger.pricing`). Ordered most
# serious first; a line shows only the first that applies.
LineIssue = Literal[
    "amount_in_name", "no_amount", "check_line", "no_match", "unsized", "out_of_stock"
]


class IngredientIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    quantity: float | None = Field(default=None, ge=0)
    unit: str | None = Field(default=None, max_length=50)
    # The line as the recipe's page wrote it, kept so a better parser can be
    # run over it later without importing the recipe again. Absent for rows
    # typed by hand.
    source_line: str | None = Field(default=None, max_length=300)


class IngredientOut(IngredientIn):
    model_config = ConfigDict(from_attributes=True)

    id: int
    # The recipe-side problem with this row, if any. See services.lint.
    issue: LineIssue | None = None
    # The ingredient this row is, after merges, and the owner's note on it.
    # Filled in by the recipe routes; null for a row with no ingredient in it.
    key: str | None = None
    note: str | None = None


class RecipeIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = ""
    instructions: str = ""
    prep_minutes: int | None = Field(default=None, ge=0)
    cook_minutes: int | None = Field(default=None, ge=0)
    servings: int | None = Field(default=None, ge=1)
    ingredients: list[IngredientIn] = []
    tags: list[str] = []
    # Which of the plan's slots the recipe is for. Absent means none.
    meals: list[Meal] = []
    # The page the recipe came from. Absent means none: this is a full
    # replacement, so an edit that leaves the field blank takes the link off.
    source_url: str | None = Field(default=None, max_length=2048)

    @field_validator("source_url", mode="before")
    @classmethod
    def _blank_source_is_none(cls, value: object) -> object:
        """An emptied form field is no link rather than a link to nowhere."""
        if isinstance(value, str):
            return value.strip() or None
        return value

    @field_validator("source_url")
    @classmethod
    def _source_is_a_web_page(cls, value: str | None) -> str | None:
        """Only http and https. The recipe page renders this as a link, where
        any other scheme is either useless or a script, and a link with no
        scheme at all would resolve as a path inside this app.

        Checked rather than converted: past its tracking parameters the link
        is kept exactly as given, so the edit form shows back what was pasted
        into it. See services.recipe_source.
        """
        if value is None:
            return None
        try:
            HttpUrl(value)
        except ValueError:
            raise ValueError("must be an http or https link") from None
        return without_tracking(value)

    def normalized_meals(self) -> list[Meal]:
        """The meals once each, in the plan's order."""
        return [meal for meal in MEAL_ORDER if meal in self.meals]

    def normalized_tags(self) -> list[str]:
        seen: dict[str, None] = {}
        for tag in self.tags:
            cleaned = tag.strip().lower()[:MAX_TAG_LENGTH]
            if cleaned:
                seen.setdefault(cleaned, None)
        return list(seen)


class RecipeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: str
    instructions: str
    image_filename: str | None
    prep_minutes: int | None
    cook_minutes: int | None
    servings: int | None
    source_url: str | None
    # The source site's name for "View original on ...", or its bare host
    # when it is off the search allowlist. Null exactly when the URL is.
    source_label: str | None
    created_at: datetime
    updated_at: datetime
    ingredients: list[IngredientOut]
    tags: list[str]
    meals: list[Meal]


class ServingCost(BaseModel):
    """What a serving costs at today's prices, over the lines that could be priced.

    `priced` of `total_lines` says how much of the recipe the figure covers,
    so a serving priced from part of a recipe never reads as the whole.
    """

    per_serving: float
    priced: int
    total_lines: int


class RecipeSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: str
    image_filename: str | None
    prep_minutes: int | None
    cook_minutes: int | None
    servings: int | None
    tags: list[str] = []
    meals: list[Meal] = []
    # Whole percent off at the chosen store, only on the recipe list and only
    # for a recipe that qualifies as on sale.
    sale_percent: int | None = None
    # Only on the recipe list, and only for a recipe with servings and at least
    # one priced line.
    serving_cost: ServingCost | None = None


class RecipePage(BaseModel):
    """One page of recipes plus the numbers a pager needs.

    `total` counts everything matching the filters, not the page, so the client
    can say how much is left without asking for it.
    """

    items: list[RecipeSummary]
    total: int
    page: int
    per_page: int


class TagCount(BaseModel):
    """A tag and how many recipes carry it, for the filter bar.

    The bar can no longer be derived from the loaded recipes now that a page is
    only ever part of the collection.
    """

    name: str
    count: int


class LabelIn(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]


class LabelOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class LabelUsage(LabelOut):
    # Meals carrying the label; a repeat counts once however long it runs.
    meals: int


class MealPlanEntryIn(BaseModel):
    plan_date: date
    meal: Meal
    recipe_id: int
    servings: int | None = Field(default=None, ge=1)
    label_ids: list[int] = []


class MealPlanEntryUpdate(BaseModel):
    """Changes to a planned meal; only the fields sent are applied.

    Null servings reset to the recipe's own count. A date, a meal or the
    labels cannot be null.
    """

    servings: int | None = Field(default=None, ge=1)
    label_ids: list[int] | None = None
    plan_date: date | None = None
    meal: Meal | None = None

    @model_validator(mode="after")
    def _sent_fields_have_values(self):
        for name in ("label_ids", "plan_date", "meal"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null.")
        return self


class RepeatOut(BaseModel):
    """A meal that repeats on chosen weekdays (0 = Monday ... 6 = Sunday)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    weekdays: list[int]
    starts_on: date
    ends_on: date | None

    @field_validator("weekdays", mode="before")
    @classmethod
    def _weekdays_from_mask(cls, value):
        return from_mask(value) if isinstance(value, int) else value


class StartRepeat(BaseModel):
    weekdays: list[int]
    # The owner's today, which decides what counts as a day that has passed.
    today: date


class RepeatDayChange(BaseModel):
    """A change to a repeated meal on one day, or from that day on.

    A field left out stays as it is; null servings are the recipe's own
    count. The days change only from a day on, since a single date has no
    weekdays to change.
    """

    scope: Literal["day", "from"]
    # The owner's today: a change from a day on is refused for a past day.
    today: date
    servings: int | None = Field(default=None, ge=1)
    label_ids: list[int] | None = None
    weekdays: list[int] | None = None

    @model_validator(mode="after")
    def _days_change_from_a_day_on(self):
        for name in ("label_ids", "weekdays"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null.")
        if self.scope == "day" and "weekdays" in self.model_fields_set:
            raise ValueError("The days of a repeat change from a day on, not for one day.")
        return self


class StopRepeat(BaseModel):
    # The owner's today: a repeat is not stopped on a day that has passed.
    today: date


class MoveRepeatDay(BaseModel):
    plan_date: date
    meal: Meal


class PlannedMealOut(BaseModel):
    """A meal on the plan, named by `key` for as long as it is shown.

    `entry_id` is the stored row behind it, for the writes that take one.
    """

    model_config = ConfigDict(from_attributes=True)

    key: str
    entry_id: int | None
    plan_date: date
    meal: Meal
    servings: int | None
    recipe: RecipeSummary
    repeat: RepeatOut | None = None
    labels: list[LabelOut] = []


class PantryItemIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    in_stock: bool = True


class PantryItemUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    in_stock: bool | None = None


class PantryItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    in_stock: bool


class GroceryRecipeUse(BaseModel):
    """One recipe's call for an ingredient a grocery line stands for.

    `ingredient_id` names the row in that recipe, not the merged line: a
    grocery item is several recipes' ingredients aggregated by canonical name,
    and only the id says which of them this use was. It is what lets the app
    open the recipe on the ingredient the shopper was reading, since the
    displayed grocery name is a pick among the variants and need not match any
    recipe's own wording.
    """

    recipe_id: int
    recipe_title: str
    ingredient_id: int
    quantity: float | None
    unit: str | None
    # The day and the meal this use is for. `meal_key` names the meal rather
    # than the row behind it (`PlannedMeal.cover_key`), so what a send covered
    # follows the meal when it moves.
    plan_date: date
    meal_key: str


class ItemPrice(BaseModel):
    """What one grocery line costs at the chosen store.

    The description and size are Kroger's and are shown as returned. `promo`
    is present only when the item is actually on offer - it is absent rather
    than zero the rest of the time, which is most of the time.
    """

    product_id: str
    description: str
    size: str
    regular: float
    promo: float | None = None
    aisle: str = ""
    # False when Kroger says the shelf is empty today. The product is still
    # the right one and still priced; it just cannot be ordered until it is
    # back, and the line says so rather than quietly sending nothing.
    in_stock: bool = True
    # What covering the week's requirement costs, which is ours rather than
    # Kroger's: a weight-sold item's price is a rate, so three pounds of it is
    # three times the figure on the shelf, and a package smaller than the
    # requirement has to be bought more than once.
    estimated: float | None = None
    # A small picture of the package, Kroger's own, or "" when it has none.
    image: str = ""


class CostLine(BaseModel):
    """What one ingredient costs a recipe.

    `cost` is absent when the line could not be priced. `whole_package`
    says the figure is the price of a package rather than the share the
    recipe uses, which happens when the amount cannot be related to the
    package - "1 bunch parsley" against a bunch is right that way, "2 sprigs"
    is not, and nothing can tell them apart, so the figure is shown with
    the reason beside it rather than hidden inside the total.
    """

    ingredient_id: int
    name: str
    # The identity a product is chosen under, so the recipe page can offer
    # the same correction the grocery list does.
    key: str = ""
    cost: float | None = None
    whole_package: bool = False
    # The line whose whole package this one is costed in, when one recipe
    # names a product twice and neither amount relates to it: one package
    # is bought, so one is charged, and this line's `cost` is nothing.
    in_package_of: int | None = None
    product: ItemPrice | None = None
    # Whether a person chose the product, or chose that there is none.
    hand_picked: bool = False


class RecipeCost(BaseModel):
    """What a recipe costs to cook, and how much of it that figure covers.

    Never a total that implies completeness. `priced` against `total_lines`
    travels with every figure, because "$8.40" for a recipe with three
    unpriced ingredients reads exactly like "$8.40" for one fully priced.
    """

    store: StoreOut
    total: float
    per_serving: float | None = None
    priced: int
    total_lines: int
    lines: list[CostLine]


# Why an ingredient is left out of a recipe's nutrition, most serious first.
# The first three are the recipe-side reasons `services.lint` finds for
# pricing too, so a row that is wrong is wrong in one vocabulary everywhere.
NutritionIssue = Literal["amount_in_name", "check_line", "no_amount", "no_food", "unweighable"]


class NutrientsOut(BaseModel):
    """Calories, the three macronutrients and sodium, for some amount of food."""

    kcal: float
    protein_g: float
    fat_g: float
    carbs_g: float
    sodium_mg: float


class RecipeRef(BaseModel):
    """A recipe named where something reaches it."""

    id: int
    title: str


class FoodOut(BaseModel):
    """A USDA food, described in USDA's words."""

    fdc_id: int
    description: str
    category: str


class FoodChoice(FoodOut):
    """A food offered to choose from, with what 100 g of it holds."""

    per_100g: NutrientsOut


class NutritionLine(BaseModel):
    """How one ingredient enters a recipe's nutrition, or why it does not.

    `measured` is false for an ingredient a recipe honestly leaves unmeasured
    - "salt, to taste" - which is not counted and is not a fault. Otherwise
    the line is counted only when it has a `food` and its amount could be
    turned into `grams` of it, and `issue` says which of those failed.
    `food` is shown even on a line with an issue, since a wrong food is as
    much a reason to look as a missing one.
    """

    ingredient_id: int
    name: str
    # The identity a food is chosen under; see nutrition.defaults.nutrition_key.
    key: str
    # The ingredient the line stands for, after merges and without state
    # words: what its Ingredients page is addressed by.
    ingredient_key: str = ""
    measured: bool = True
    # A person said this ingredient does not count. Left out of the figure
    # like one left to taste, and named beside it the same way.
    skipped: bool = False
    # With its figures per 100 g, so the food picker can list the food in
    # force first even when a search does not turn it up.
    food: FoodChoice | None = None
    hand_picked: bool = False
    grams: float | None = None
    # For the recipe's whole amount of this ingredient, not a serving.
    nutrients: NutrientsOut | None = None
    issue: NutritionIssue | None = None


class RecipeNutrition(BaseModel):
    """A recipe's nutrition per serving, or the reasons there is none.

    `per_serving` is withheld - null, not partial - unless every measured
    ingredient was counted and the recipe says how many it serves. A total
    that leaves out the ingredients it could not weigh is a smaller number
    that looks exactly like a right one, so it is never given. `counted`
    against `total_lines` says how far off it is; `lines` says why.
    """

    servings: int | None
    per_serving: NutrientsOut | None
    counted: int
    total_lines: int
    lines: list[NutritionLine]


class FoodMatchSelection(BaseModel):
    """Say which food an ingredient means, for every recipe that uses it.

    A null `fdc_id` says it does not count at all.
    """

    key: str = Field(min_length=1, max_length=300)
    fdc_id: int | None


class DayCost(BaseModel):
    plan_date: date
    total: float
    priced: int
    total_lines: int


class EntryCost(BaseModel):
    """What one planned meal costs, at its planned servings.

    The figures a day is summed from, kept so the planner can show each meal
    its own. Coverage rides along for the same reason it does on the day: a
    meal with an ingredient nothing priced costs at least this, not this.
    """

    key: str
    total: float
    priced: int
    total_lines: int


class PlanCost(BaseModel):
    """What a range of planned meals costs, and what the shopping for it costs.

    The two are different numbers on purpose. `total` prices the share of a
    package each meal uses, scaled to its planned servings; `grocery_total`
    prices the whole packages the grocery list would buy for the same days,
    from today in the current week and leaving out what a send covers.
    The gap between them is the pantry surplus the shopper is left holding,
    which is worth seeing rather than hiding.
    """

    store: StoreOut
    total: float
    priced: int
    total_lines: int
    days: list[DayCost]
    entries: list[EntryCost]
    grocery_total: float | None = None


# What a doubtful row stands in the way of: the recipe's price, and the
# shopping that the same amounts drive, or its nutrition.
Affects = Literal["price", "nutrition"]


class IngredientIssue(BaseModel):
    """One reason a row needs a look, and what it stands in the way of.

    A row the recipe itself has wrong - the amount inside the name - is wrong
    for the price and the nutrition alike, and is one reason with one fix. A
    row the shop and the food tables each failed on in their own way -
    nothing matched, and no food chosen - is two reasons with two fixes, and
    is listed once for each. Said here rather than left to the page, so the
    rule for which reason touches what is written down once.
    """

    ingredient_id: int
    name: str
    issue: LineIssue | NutritionIssue
    affects: list[Affects]


class RecipeAttention(BaseModel):
    """A recipe with rows that will price, shop or count wrongly."""

    recipe: RecipeSummary
    issues: list[IngredientIssue]
    # Nutrition is given per serving, so a recipe that does not say how many
    # it serves has no figure however well its rows are counted. Only set
    # for a recipe with something to count.
    no_servings: bool = False


class MatchSelection(BaseModel):
    """A hand-picked product for one ingredient.

    A null `product_id` means "do not price this line", for the ingredients no
    product answers - "salt to taste", a garnish - so they stop counting
    against coverage instead of sitting there as a permanent near-miss.
    """

    canonical_key: str = Field(min_length=1, max_length=300)
    product_id: str | None = Field(default=None, max_length=32)


class GroceryPricing(BaseModel):
    """The trip's total, and how much of the list it actually covers.

    `priced` against `total_lines` is not decoration. A total that silently
    leaves out what could not be matched looks exactly like a complete one,
    and the gap is discovered at the till.
    """

    store: StoreOut
    total: float
    # What the same trip would have cost without this week's offers. Zero is
    # the ordinary answer, so the client shows it only when there is one.
    saved: float = 0.0
    priced: int
    total_lines: int


# What a shopper can say about a line: "to_buy" is the default and is what the
# absence of a mark means. "have" is the one mark - enough at home already, or
# no longer needed - and takes the line out of the estimate and the cart. There
# was once a tick as well; see ADR 14.
MarkStatus = Literal["to_buy", "have"]

# What a line is: a mark, or "sent" when what the line needs has gone to the
# Kroger cart already (ADR 15). "have" wins over "sent".
GroceryStatus = Literal["to_buy", "have", "sent"]


class SentInfo(BaseModel):
    """The sends that cover a grocery line, in one answer.

    A fact about this app's requests, not about the cart. `uncertain` is true
    when any of them is a send Kroger has not answered yet: its lines are held
    back, and the shopper is yet to say whether they arrived.
    """

    line_ids: list[int]
    description: str
    quantity: int
    sent_at: datetime
    uncertain: bool = False


class GroceryItem(BaseModel):
    key: str
    name: str
    # Aggregated amounts, one entry per distinct unit (e.g. "2 cups" + "1 tbsp").
    amounts: list[str]
    uses: list[GroceryRecipeUse]
    status: GroceryStatus = "to_buy"
    # True when this line comes from the pantry restock list, not a recipe.
    from_pantry: bool = False
    # The owner's note on the ingredient, shown beside the line.
    note: str | None = None
    pantry_item_id: int | None = None
    # Why the number is doubtful, when it is. The list endpoint fills in the
    # recipe-side reasons, which need no store; the prices endpoint adds the
    # product-side ones. The most serious one is kept.
    issue: LineIssue | None = None
    # Absent when pricing is off, or when nothing confident matched.
    price: ItemPrice | None = None
    # Whether a person chose the product for this line - or chose that it
    # should have none - rather than the matcher. A remembered choice the
    # shopper cannot see is indistinguishable from a guess, and the way back
    # to the automatic pick only makes sense for a line that has left it.
    hand_picked: bool = False
    # What covers the line from earlier sends, and when the line is only partly
    # covered, what is left to get, as amounts ("½ lb").
    sent: SentInfo | None = None
    still: list[str] = []
    # What the line still needs after the sends that cover it, kept for the
    # estimate and the cart and left out of the answer. None where nothing has
    # worked it out, which is all of the line's uses.
    remaining_uses: list[GroceryRecipeUse] | None = Field(default=None, exclude=True)
    remaining: Measure | None = Field(default=None, exclude=True)


class GroceryList(BaseModel):
    start: date
    end: date
    items: list[GroceryItem]
    # Planned ingredients already stocked in the pantry: nothing to buy by
    # default, but shown with their amounts so the cook can decide otherwise.
    in_pantry: list[GroceryItem]
    pantry_restock: list[GroceryItem]
    # Absent whenever prices could not be attached, for any reason.
    pricing: GroceryPricing | None = None
    # The latest send among the lines the list holds as sent.
    sent_at: datetime | None = None


class LinePricing(BaseModel):
    """What the store says about one grocery line, keyed to the list."""

    key: str
    price: ItemPrice | None = None
    hand_picked: bool = False
    issue: LineIssue | None = None


class GroceryPrices(BaseModel):
    """The prices for a list, served after the list itself.

    The list is the product and is served at once, from the database alone.
    This is the garnish, fetched second, so the page never waits on Kroger
    to show what to buy. `pricing` is absent for the same reasons it is
    absent from a list - off, no store, unreachable, nothing matched.
    """

    pricing: GroceryPricing | None = None
    lines: list[LinePricing]


class CheaperOption(BaseModel):
    """The same thing as a grocery line's product, for less this trip.

    `product.estimated` is what it would cost to cover the week's amount,
    worked out the way the line's own estimate is, and `saves` is the
    difference. Only ever a product that is the same thing to buy - another
    brand or size, never another cut (`matching.alike`).
    """

    key: str
    product: ItemPrice
    saves: float


class GroceryMark(BaseModel):
    """Say what a line is on the days of the list it is marked on.

    "to_buy" takes off every mark that shares a day with them.
    """

    key: str = Field(min_length=1, max_length=300)
    status: MarkStatus
    start: date
    end: date

    @model_validator(mode="after")
    def _ends_after_it_starts(self) -> "GroceryMark":
        if self.end < self.start:
            raise ValueError("end must be on or after start")
        return self


# How the order is to be collected. Kroger's own two values, sent per item.
Modality = Literal["PICKUP", "DELIVERY"]


class UncertainSend(BaseModel):
    """A send Kroger did not answer, as the shopper is asked about it.

    `names` are the products it put in the cart, as Kroger describes them,
    since that is what the shopper will look for there.
    """

    id: str
    sent_at: datetime
    names: list[str]


class CartStatus(BaseModel):
    """Whether a grocery list can be sent to a real Kroger cart.

    Three states again, and the client needs all three. `configured` false
    means the app was not set up for it - credentials, or the redirect URI the
    sign-in needs - and there is nothing to offer. Configured but not
    `connected` means nobody has signed in yet, which is the state a button
    can fix. Both true is the working state.

    `last_sent_at` is not decoration either. The Cart API cannot be read back
    and nothing can be removed from it, so sending twice orders twice, and the
    only thing standing between the shopper and that is knowing it already
    went.

    `uncertain` are the sends Kroger has not answered: what each was and when,
    so the page can ask whether they arrived. A pasted list records none.
    """

    configured: bool
    connected: bool
    connected_at: datetime | None = None
    last_sent_at: datetime | None = None
    uncertain: list[UncertainSend] = []
    # The callback this server will hand Kroger, so the settings page can show
    # the one string that has to be registered on the Kroger app. A mismatch
    # is refused by Kroger before the browser ever comes back, so the app
    # cannot detect it and can only make it easy to check. Not a secret: it is
    # a public URL that appears in the address bar during the sign-in.
    redirect_uri: str = ""


class CartLine(BaseModel):
    """One line as it would be ordered.

    Carries what the shopper needs to check it before it is sent: their own
    word for the ingredient, Kroger's for the product, how many, and the
    amount the meals asked for that the count is meant to cover. The
    quantity is worked out from that amount and is not always one, and a
    number with the reason for it beside it - "2 × 1 lb, for 1½ lb" - can be
    checked where a bare "2" can only be trusted.
    """

    key: str
    name: str
    upc: str
    description: str
    size: str
    quantity: int
    # The week's requirement as the grocery list shows it, one entry per unit.
    amounts: list[str] = []
    # Why the count is what it is, when it could not be worked out: the
    # amount could not be related to the package, so it is one, and the
    # stepper is the shopper's to use knowingly.
    issue: LineIssue | None = None
    # Kroger's picture of the package, so the review can be checked at a
    # glance as well as read. "" when there is none.
    image: str = ""
    # The ways of collecting it Kroger says this store does not offer for the
    # product. A warning only: the line still goes, and Kroger may not say.
    unavailable: list[Modality] = []


# The most of one product a single send will order. There is no recipe that
# needs more; a number past this is a slipped finger on a stepper.
MAX_CART_QUANTITY = 99


class SentLine(BaseModel):
    """A line this app already sent to the cart for the meals on the list.

    A fact about this app's request, not about the cart, which cannot be
    read: the shopper may have taken it out again on kroger.com. So it is
    "sent" and never "in your cart".
    """

    key: str
    name: str
    description: str
    quantity: int
    sent_at: datetime


# Why a line cannot go to the cart. Nothing at the store matched it (or the
# shopper chose nothing); the product is out today; or the product has no UPC,
# which is what the cart is addressed by.
CartProblem = Literal["no_match", "out_of_stock", "not_orderable"]


class LeftOut(BaseModel):
    """A line that cannot go to the cart, and so is the shopper's to buy.

    Named rather than counted, because a number is not something a shopper
    can do anything about and a list of names is. The amount the meals asked
    for travels with it, since after a send this is what gets added by hand
    on kroger.com, and "fish sauce, 2 tbsp" is a shopping list where "fish
    sauce" is half of one. The problem tells an empty shelf this morning from
    a line nothing matched, which want different advice.
    """

    key: str
    name: str
    amounts: list[str] = []
    problem: CartProblem


class CartPlan(BaseModel):
    """What sending the list would order, and what it would leave behind.

    `left_out` are the lines that cannot go, and `sent` the lines a previous
    send already put in the cart and this one therefore leaves out
    unless asked.
    """

    lines: list[CartLine]
    left_out: list[LeftOut] = []
    sent: list[SentLine] = []


def _orderable_counts(quantities: dict[str, int]) -> dict[str, int]:
    for key, count in quantities.items():
        if not 1 <= count <= MAX_CART_QUANTITY:
            raise ValueError(f"quantity for {key!r} must be between 1 and {MAX_CART_QUANTITY}")
    return quantities


class CartRequest(BaseModel):
    """Send the list for a date range, rather than a list of products.

    The server rebuilds the list and re-picks the products, so what is ordered
    is what the app itself would have priced. Taking UPCs and quantities from
    the client would make the cart something the page could be persuaded to
    fill with anything.
    """

    start: date
    end: date
    modality: Modality = "PICKUP"
    # Made once for each review the shopper opens. A send is stored under it
    # before Kroger is asked, so asking again with the same one - after a
    # retry, or a double press - gets the first answer and orders nothing.
    send_id: UUID
    # Lines the shopper left out of this send, by key. They stay to buy.
    skip: list[str] = []
    # Counts the shopper set by hand in the review, by line key. Only the
    # count: the product still comes from the server's own plan, and a key
    # the plan does not carry is ignored rather than ordered. The arithmetic
    # behind the automatic count is bounded by the density table, and a
    # person reading "1 × 12 ct, for 24 eggs" can do the sum it could not.
    quantities: dict[str, int] = {}
    # Lines already sent that the shopper wants sent again anyway,
    # by key. Without this a second send leaves them out, which is the only
    # guard there is against ordering the first send twice.
    resend: list[str] = []

    @field_validator("quantities")
    @classmethod
    def _counts_are_orderable(cls, quantities: dict[str, int]) -> dict[str, int]:
        return _orderable_counts(quantities)

    @model_validator(mode="after")
    def _range_runs_forwards(self) -> "CartRequest":
        # Checked here rather than in the route so it cannot end up behind
        # another precondition. A malformed request is a malformed request
        # whether or not an account happens to be connected.
        if self.end < self.start:
            raise ValueError("end must be on or after start")
        return self


# What became of a send: "sent" went and Kroger answered, "nothing" had
# nothing to send and stored nothing, and "uncertain" was asked of Kroger
# and not answered, so it may or may not be in the cart.
CartOutcome = Literal["sent", "nothing", "uncertain"]


class CartResult(BaseModel):
    """What actually went to Kroger.

    `left_out` is planned again at the send rather than taken from the
    review, so it is what the shopper still has to buy, not what the review
    expected them to.

    `sent` are the lines earlier sends already cover, which this one left out
    and did not order again: named on every path, nothing sent included, so
    "nothing to send" can say why. `send_id` is the id of the stored send, as
    asked; None for a pasted list, which stores none.

    `sent_at` is absent when nothing went. A time stamped on a send of nothing
    would make the page warn that a list is already in the cart when none is,
    and that warning is the only guard against ordering twice.
    """

    outcome: CartOutcome = "sent"
    send_id: str | None = None
    added: int
    left_out: list[LeftOut] = []
    sent: list[SentLine] = []
    sent_at: datetime | None = None


class Arrived(BaseModel):
    """The shopper's word on whether an uncertain send reached the cart."""

    arrived: bool


class ArrivedResult(BaseModel):
    """`sent` when the send now stands as sent, `removed` when it was taken back
    and its lines are to buy again."""

    id: str
    state: Literal["sent", "removed"]


class Received(BaseModel):
    """Whether sent lines arrived, by `SentInfo.line_ids`."""

    ids: list[int]
    received: bool


class ReceivedResult(BaseModel):
    """How many lines were found and set."""

    updated: int


class PastedLine(BaseModel):
    """One line of a pasted shopping list, as it would be ordered.

    Unlike a grocery list's review, a line that cannot be sent stays in its
    place with the reason, rather than being listed by name underneath:
    the review is the only place a pasted line can be put right, so the
    product picker has to be reachable from the line itself.
    """

    key: str
    # The shopper's own words, without the bullet or the count.
    name: str
    quantity: int
    # The amount the count is meant to cover, when one was written: "2 lb".
    amount: str | None = None
    product: ItemPrice | None = None
    hand_picked: bool = False
    problem: CartProblem | None = None
    # "unsized" when the amount could not be related to the package, so the
    # count is one by default rather than worked out.
    issue: LineIssue | None = None
    # As on `CartLine`: ways of collecting it the store is known not to offer.
    unavailable: list[Modality] = []


class PastePlan(BaseModel):
    """What sending a pasted list would order, line by line, in its order.

    `ticked` names the lines that were already ticked off in the paste and
    so are left out, so nothing disappears without saying so.
    """

    lines: list[PastedLine]
    ticked: list[str] = []


# Longer than any shopping list, and short enough that a paste of the wrong
# thing is refused rather than read.
MAX_PASTE_CHARACTERS = 20_000


class PasteRequest(BaseModel):
    text: str = Field(max_length=MAX_PASTE_CHARACTERS)


class PasteSend(PasteRequest):
    """Send a pasted list: the text again, not the lines on screen.

    As with `CartRequest`, the server reads the text and picks the products
    itself, so what is ordered is what it would have shown. The counts the
    shopper set and the lines they took out are all that come from the page.
    """

    modality: Modality = "PICKUP"
    quantities: dict[str, int] = {}
    removed: list[str] = []

    @field_validator("quantities")
    @classmethod
    def _counts_are_orderable(cls, quantities: dict[str, int]) -> dict[str, int]:
        return _orderable_counts(quantities)


class CartSignIn(BaseModel):
    """Where to send the browser to grant cart access."""

    url: str


class ImportRequest(BaseModel):
    url: HttpUrl


class RecipeSearchRequest(BaseModel):
    query: str = Field(min_length=2, max_length=100)


class RecipeTextRequest(BaseModel):
    """A recipe pasted in as text. Its length and emptiness are checked by the
    reader rather than here, so a refusal comes back as a sentence the form
    can show instead of a validation error. See services.recipe_text."""

    text: str


class RecipeDraft(BaseModel):
    """Parsed but unsaved recipe returned by the URL importer, the recipe
    search and the pasted-text reader; the client prefills the form with it so
    the user can review before saving."""

    title: str
    description: str = ""
    instructions: str = ""
    prep_minutes: int | None = None
    cook_minutes: int | None = None
    servings: int | None = None
    ingredients: list[IngredientIn] = []
    # Suggested from the page's own category and cuisine, spelled the way the
    # recipe box already spells them. Only suggestions: the form shows them
    # for the person to keep or drop, and nothing is tagged until they save.
    tags: list[str] = []
    # Suggested from the page's category the same way, and as provisional.
    meals: list[Meal] = []
    image_url: str | None = None
    # The page the recipe came from. Absent only for pasted text that names
    # no link, which has no page.
    source_url: str | None = None
    # The saved recipe imported from this same page, if there is one, so the
    # page can offer it instead of a second copy. Set by the route, which is
    # what can see the recipe box. See routes.import_recipe.
    saved_recipe_id: int | None = None
    # Human-readable name of the site this came from ("Budget Bytes"), for the
    # comparison tabs. Falls back to the bare host for anything off the
    # allowlist. Set by the caller, which is what knows the allowlist.
    source_label: str = ""

    @field_validator("source_url")
    @classmethod
    def _source_without_tracking(cls, value: str | None) -> str | None:
        """The form saves this link as the recipe's source and shows it as the
        one it will save, so the tags a shared link arrives with come off here,
        once, for the importer, the search and pasted text alike. The page
        itself is fetched at the link as given, before a draft exists."""
        return without_tracking(value) if value is not None else None


# The parts of a recipe the form cannot do without, named when a pasted text
# did not seem to have one.
RecipePart = Literal["title", "ingredients", "instructions"]


class PastedRecipeDraft(RecipeDraft):
    """A draft read from pasted text rather than a page.

    A page either carries a recipe's data or it does not, and an import
    without it is refused. Pasted text is read by how recipes are written
    down, so it can come out partly read: a note with no ingredients list, a
    list with no title. What was found is still worth having, so it is
    returned with `missing` naming what was not, for the form to say so
    rather than leave a blank field to be noticed.
    """

    missing: list[RecipePart] = []


class ImageFromUrl(BaseModel):
    url: HttpUrl


class PickIn(BaseModel):
    week_start: date
    recipe_id: int


class PickOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    week_start: date
    recipe: RecipeSummary
    # Chosen by the app's week of suggestions rather than by the owner.
    suggested: bool = False


class SuggestIn(BaseModel):
    """A week to suggest dinners for, and the owner's today: the server's
    clock may already be on tomorrow during a US evening."""

    week_start: date
    today: date


class TurnDownIn(BaseModel):
    today: date


class SuggestionReason(BaseModel):
    kind: Literal["share", "sale", "fresh"]
    text: str


class SuggestionNote(BaseModel):
    """Why a suggestion is in the week, and its estimated cost: what its
    priced ingredients come to, null when none could be priced. Fewer
    `priced` than `total_lines` makes the cost a floor, as on the planner."""

    cost: float | None = None
    priced: int = 0
    total_lines: int = 0
    reasons: list[SuggestionReason] = []


class SuggestionsOut(BaseModel):
    """What the Picks panel needs to offer suggestions for a week.

    `offered` is false for a week already over. `open_nights` is how many
    nights the next suggestion would fill. `notes` explain each suggested
    pick, by pick id, against the week as it stands.
    """

    offered: bool
    open_nights: int
    notes: dict[int, SuggestionNote] = {}


# Which side of a merge keeps a thing both sides have: the name being merged
# away ("from") or the one it is merged into ("to").
MergeSide = Literal["from", "to"]
MergeNeed = Literal["product", "food", "staple"]


class MergeChoices(BaseModel):
    """What to keep where both names have one and no rule can decide.

    Only asked for when both sides hold a hand-picked product (or food) and
    they differ, or both are staples. See services.merges.
    """

    product: MergeSide | None = None
    food: MergeSide | None = None
    staple: MergeSide | None = None


# How an ingredient stands at the chosen store, read from the picks already
# made - never a search (ADR 6). "unseen" is an ingredient no list has
# priced yet; "no_match" is one a search found nothing for; "not_priced" is
# a person saying it is not to be priced, which is a decision, not a fault.
ProductStatus = Literal["picked", "auto", "not_priced", "no_match", "unseen"]
# How an ingredient is counted: its code default, a person's pick, a person
# saying it does not count, or no food at all.
FoodStatus = Literal["default", "picked", "skipped", "none"]
# What the Needs a look view groups an ingredient under.
IngredientProblem = Literal["merge", "no_match", "no_food", "fix_line"]
MergeReason = Literal["describing", "counting", "synonym", "spacing"]


class IngredientStaple(BaseModel):
    id: int
    name: str
    in_stock: bool


class IngredientProduct(BaseModel):
    status: ProductStatus
    # Absent when Kroger could not be asked; the status still says whether
    # a product is picked.
    product: ItemPrice | None = None


class IngredientFood(BaseModel):
    status: FoodStatus
    food: FoodChoice | None = None


class IngredientFoodEntry(IngredientFood):
    """The food one of an ingredient's nutrition keys counts as.

    An ingredient is one grocery line but can be more than one food: "cooked
    rice" is chosen under `cooked-rice`, apart from rice (ADR 8). `state` is
    the word that sets this key apart, or null for the ingredient's own.
    `line_count` is how many recipe lines are counted under it; none for a
    staple's own food, or a choice kept on a key no line uses.
    """

    key: str
    state: str | None = None
    line_count: int = 0


class IngredientSummary(BaseModel):
    """One ingredient, as the list shows it."""

    key: str
    name: str
    # Names merged into this one, as their recipes write them.
    also_called: list[str] = []
    recipe_count: int
    staple: IngredientStaple | None = None
    # Null when pricing is off or no store is chosen: there is nothing to say.
    product: IngredientProduct | None = None
    food: IngredientFood
    problems: list[IngredientProblem] = []
    # The owner's advice about it, shown on every line that is it.
    note: str | None = None
    # Titles of the recipes planned in the asked range that use it; empty
    # when no range was asked.
    planned_recipes: list[str] = []


class IngredientLine(BaseModel):
    """A recipe line that stands for the ingredient, as the recipe writes it."""

    ingredient_id: int
    recipe_id: int
    recipe_title: str
    name: str
    quantity: float | None
    unit: str | None
    source_line: str | None
    issue: LineIssue | None = None


class MergeSuggestion(BaseModel):
    from_key: str
    from_name: str
    to_key: str
    to_name: str
    reason: MergeReason


class MergedName(BaseModel):
    key: str
    name: str


class IngredientDetail(IngredientSummary):
    """One ingredient's own page."""

    lines: list[IngredientLine]
    # One for each key its lines are counted under, its own first, so the
    # page changes the food a "no food" line is actually missing.
    foods: list[IngredientFoodEntry] = []
    merged: list[MergedName] = []
    suggestions: list[MergeSuggestion] = []
    # Set when the page was asked for under a name merged into this one, so
    # the client can show the target's address instead.
    redirected_from: str | None = None


class IngredientList(BaseModel):
    ingredients: list[IngredientSummary]
    suggestions: list[MergeSuggestion] = []


class ProductSide(BaseModel):
    product: ItemPrice | None = None
    hand_picked: bool
    not_priced: bool = False


class FoodSide(BaseModel):
    food: FoodOut | None = None
    hand_picked: bool
    skipped: bool = False


class StapleSide(BaseModel):
    name: str
    in_stock: bool


# Each side as it stands, and which side the merge keeps. `keeps` is null
# exactly when the owner has to choose, which is also when `needs` names it.
class ProductConflict(BaseModel):
    from_side: ProductSide | None = None
    to_side: ProductSide | None = None
    keeps: MergeSide | None = None


class FoodConflict(BaseModel):
    from_side: FoodSide | None = None
    to_side: FoodSide | None = None
    keeps: MergeSide | None = None


class StapleConflict(BaseModel):
    from_side: StapleSide | None = None
    to_side: StapleSide | None = None
    keeps: MergeSide | None = None


class MergePreview(BaseModel):
    """What merging one ingredient into another would change, before it does."""

    from_key: str
    from_name: str
    to_key: str
    to_name: str
    # Recipes with lines under the name going away. They keep their wording.
    recipes: list[RecipeRef]
    product: ProductConflict | None = None
    food: FoodConflict | None = None
    staple: StapleConflict | None = None
    needs: list[MergeNeed] = []


class MergeRequest(BaseModel):
    from_key: str = Field(min_length=1, max_length=300)
    to_key: str = Field(min_length=1, max_length=300)


class MergeIn(MergeRequest):
    choices: MergeChoices = MergeChoices()


class NoteIn(BaseModel):
    """An ingredient's note as the page saves it. Blank removes it."""

    text: str = Field(max_length=2000)


class DismissRequest(BaseModel):
    key_a: str = Field(min_length=1, max_length=300)
    key_b: str = Field(min_length=1, max_length=300)


class LineEdit(BaseModel):
    """A recipe line as it should read, addressed by its id."""

    id: int
    name: str = Field(min_length=1, max_length=200)
    quantity: float | None = Field(default=None, ge=0)
    unit: str | None = Field(default=None, max_length=50)


class LineEdits(BaseModel):
    lines: list[LineEdit] = Field(min_length=1, max_length=200)


class EditedLine(LineEdit):
    recipe_id: int
    issue: LineIssue | None = None
    # The ingredient the line now stands for, so the page can say when it
    # moved to another one.
    key: str


class RereadRequest(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=200)


class Reread(BaseModel):
    id: int
    before: LineEdit
    after: LineEdit
    # Whether the website's own line was read, or the line rebuilt from its
    # amount, unit and name because the original was never kept.
    from_source: bool


class SearchIn(BaseModel):
    """A search the Recipes page ran: the box's text and tokens.

    Bounded the way the list's own filters are, since each token is a
    restriction when the search is replayed.
    """

    text: str = Field(default="", max_length=100)
    tags: list[TagName] = Field(default_factory=list, max_length=MAX_TAG_FILTERS)
    ingredients: list[IngredientKey] = Field(default_factory=list, max_length=MAX_TAG_FILTERS)
    on_sale: bool = False


class IngredientName(BaseModel):
    key: str
    name: str


class RecipeFacets(BaseModel):
    """What the quick row offers, counted within the list's filters."""

    tags: list[TagCount]
    # None says there is nothing to know about sales (pricing off, no store),
    # which is not the same as none being on sale.
    on_sale: int | None
    # The ingredient filters, each under the key it was asked for by - a
    # bookmark may hold one merged away since - and named as it is now.
    ingredients: list[IngredientName]


class IngredientSuggestion(BaseModel):
    key: str
    name: str
    count: int


class SearchSuggestions(BaseModel):
    """What typing into the search box offers, grouped as the dropdown is."""

    ingredients: list[IngredientSuggestion]
    tags: list[TagCount]
    recipes: list[RecipeRef]


class RecentSearch(BaseModel):
    """A remembered search, ready to put back in the box."""

    signature: str
    text: str
    tags: list[str]
    ingredients: list[IngredientName]
    on_sale: bool
