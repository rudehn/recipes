import { toISODate } from "./dates";

export type Meal = "breakfast" | "lunch" | "dinner" | "snack";

/** A Kroger store, exactly as Kroger describes it. Never reworded for display. */
export interface Store {
  location_id: string;
  name: string;
  address: string;
  chain: string;
}

/**
 * Whether pricing is available, and against which store.
 *
 * Three states, and they need telling apart: `enabled` false means no
 * credentials and the feature does not exist; `enabled` true with a null
 * `store` means credentials but nowhere to price against, since Kroger
 * returns no price without a store; both set means prices can be shown.
 */
export interface PricingStatus {
  enabled: boolean;
  store: Store | null;
}

/**
 * Why a line's number is doubtful, when it is. One vocabulary for both halves
 * of the arithmetic: the recipe side (amount in the name, no amount, a row
 * that is not an ingredient) and the product side (nothing matched, the
 * amount cannot be sized against the package, the shelf is empty today).
 * Ordered most serious first; a line shows only the first that applies.
 */
export type LineIssue =
  | "amount_in_name"
  | "no_amount"
  | "check_line"
  | "no_match"
  | "unsized"
  | "out_of_stock";

/** The recipe-side issues: the fix is on the recipe page, not the shop. */
export const RECIPE_ISSUES: ReadonlySet<LineIssue> = new Set<LineIssue>([
  "amount_in_name",
  "no_amount",
  "check_line",
]);

export interface Ingredient {
  id?: number;
  name: string;
  quantity: number | null;
  unit: string | null;
  /** The line as imported, kept so a better parser can rerun over it. */
  source_line?: string | null;
  /** Set by the server on rows it reads back. */
  issue?: LineIssue | null;
  /** The ingredient this row is, after merges. Set on rows read back. */
  key?: string | null;
  /** The owner's note on that ingredient, if any. Set on rows read back. */
  note?: string | null;
}

export interface RecipeSummary {
  id: number;
  title: string;
  description: string;
  image_filename: string | null;
  prep_minutes: number | null;
  cook_minutes: number | null;
  servings: number | null;
  tags: string[];
  /** Which of the plan's slots it is for, in the plan's order. Apart from tags. */
  meals: Meal[];
  /** How far below regular price its ingredients are right now, whole percent. Null unless it is on sale. */
  sale_percent: number | null;
  /** What a serving costs at current prices. Only on the recipe list; null when none of it is priced. */
  serving_cost: ServingCost | null;
}

/** A recipe's cost per serving; fewer `priced` than `total_lines` makes it a floor. */
export interface ServingCost {
  per_serving: number;
  priced: number;
  total_lines: number;
}

export interface Recipe extends RecipeSummary {
  instructions: string;
  ingredients: Ingredient[];
  /** The page it was imported from. Null for one typed in by hand, or saved before links were kept. */
  source_url: string | null;
  /** That page's site, e.g. "Budget Bytes", or its bare host. Null exactly when the URL is. */
  source_label: string | null;
}

/** One page of a collection. `total` counts every match, not the page. */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  per_page: number;
}

/**
 * A tag and how many recipes carry it, for the filter bar. Asked with
 * filters, the count is within them: what selecting this tag as well would
 * leave, which is zero for a tag none of the remaining recipes carry.
 */
export interface TagCount {
  name: string;
  count: number;
}

/** The filters the recipe list and its tag bar share. */
export interface RecipeFilters {
  /** Matches title, description, tags, and ingredient names. */
  q?: string;
  /** A recipe has to carry every one of these. */
  tags?: readonly string[];
  /** Canonical ingredient keys; a recipe has to use every one of these. */
  ingredients?: readonly string[];
  /** Only recipes that are on sale. */
  onSale?: boolean;
  /** Only recipes for this slot of the plan. */
  meal?: Meal;
  /** Only recipes whose prep plus cook time is at most this many minutes. */
  maxMinutes?: number;
}

export type RecipeSort = "title" | "newest" | "cooked" | "sale";

export interface RecipeQuery extends RecipeFilters {
  sort?: RecipeSort;
  page?: number;
  per_page?: number;
}

/** An ingredient by its canonical key, with the name to show for it. */
export interface IngredientName {
  key: string;
  name: string;
}

/**
 * What a recipe search could add. Tag counts are what choosing that tag would
 * leave. `on_sale` is how many of the matches are on sale: null when there is
 * no sale data (pricing off, no store, Kroger unreachable or too slow), while 0
 * is sale data saying none of them are. `ingredients` names the ingredient
 * filters already applied.
 */
export interface RecipeFacets {
  tags: TagCount[];
  on_sale: number | null;
  ingredients: IngredientName[];
}

/** An ingredient suggestion, with how many recipes choosing it would leave. */
export interface IngredientSuggestion extends IngredientName {
  count: number;
}

/** What typing into the search box offers: ingredients, tags, and recipes to open. */
export interface SearchSuggestions {
  ingredients: IngredientSuggestion[];
  tags: TagCount[];
  recipes: RecipeRef[];
}

/** A search as it is recorded: ingredients by key. */
export interface SearchInput {
  text: string;
  tags: string[];
  ingredients: string[];
  on_sale: boolean;
}

/** A recorded search, with its ingredients named for display. */
export interface RecentSearch {
  signature: string;
  text: string;
  tags: string[];
  ingredients: IngredientName[];
  on_sale: boolean;
}

export interface RecipeInput {
  title: string;
  description: string;
  instructions: string;
  prep_minutes: number | null;
  cook_minutes: number | null;
  servings: number | null;
  ingredients: Omit<Ingredient, "id">[];
  tags: string[];
  meals: Meal[];
  /** Sent only when there is one. A save replaces the recipe, so leaving it out clears it. */
  source_url?: string;
}

export interface RecipeDraft {
  title: string;
  description: string;
  instructions: string;
  prep_minutes: number | null;
  cook_minutes: number | null;
  servings: number | null;
  ingredients: Omit<Ingredient, "id">[];
  /**
   * Suggested from the page's category and cuisine, spelled the way the
   * recipe box already spells them. The form offers them for review; none is
   * saved until the person saves the recipe.
   */
  tags: string[];
  /** Suggested from the page's category, as provisional as its tags. */
  meals: Meal[];
  image_url: string | null;
  /** The page it came from. Null only for pasted text that named no link. */
  source_url: string | null;
  /** The recipe already saved from this same page, so it can be opened instead of copied. */
  saved_recipe_id: number | null;
  /** Display name of the source site, e.g. "Budget Bytes"; empty without a link. */
  source_label: string;
}

/** The parts of a recipe the form cannot do without. */
export type RecipePart = "title" | "ingredients" | "instructions";

/** A draft read from pasted text, which can come out partly read. */
export interface PastedRecipeDraft extends RecipeDraft {
  /** What the text did not seem to have, for the form to point out. */
  missing: RecipePart[];
}

/** A meal planned for the same weekdays every week (0 = Monday ... 6 = Sunday). */
export interface Repeat {
  id: number;
  weekdays: number[];
  starts_on: string;
  ends_on: string | null;
}

/**
 * Which days a change to a repeated meal covers: only its own day, or that
 * day and every one of the repeat's days after it.
 */
export type Scope = "day" | "from";

/** A marker the owner puts on planned meals ("Dad", "Kids"). Not a recipe tag. */
export interface Label {
  id: number;
  name: string;
}

/** A label with the number of planned meals it is on. */
export interface LabelUsage extends Label {
  meals: number;
}

export interface PlannedMeal {
  // Names the meal for as long as it is shown; "e<id>" for a stored row,
  // "r<repeat id>-<date>" for a repeat's day with no row of its own.
  key: string;
  // The stored row behind the meal, for the writes that take one.
  entry_id: number | null;
  plan_date: string;
  meal: Meal;
  // Planned servings; null means the recipe's own serving count.
  servings: number | null;
  recipe: RecipeSummary;
  // The repeat the meal belongs to; null for a one-off meal.
  repeat: Repeat | null;
  // The labels on the meal, by name.
  labels: Label[];
}

/**
 * A recipe chosen for a week, to be placed on its days. Kept per week, by its
 * Monday. Not `Pick`, which would hide TypeScript's own in every file using it.
 */
export interface PlanPick {
  id: number;
  week_start: string;
  recipe: RecipeSummary;
  /** Chosen by the week's suggestions rather than by the owner. */
  suggested: boolean;
}

/** One line of why a suggestion is in the week. */
export interface SuggestionReason {
  kind: "share" | "sale" | "fresh";
  text: string;
}

/** A suggestion's estimated cost, null when none of it is priced. */
export interface SuggestionNote {
  cost: number | null;
  /** Of its ingredient lines, how many are priced; fewer than all makes `cost` a floor. */
  priced: number;
  total_lines: number;
  reasons: SuggestionReason[];
}

/**
 * What the Picks panel needs to offer suggestions: whether the week is still
 * ahead, how many nights the next suggestion fills, and a note on each
 * suggested pick, keyed by pick id.
 */
export interface WeekSuggestions {
  offered: boolean;
  open_nights: number;
  notes: Record<string, SuggestionNote>;
}

export interface PantryItem {
  id: number;
  name: string;
  in_stock: boolean;
}

/**
 * How an ingredient stands at the chosen store, read from picks already made.
 * "unseen": no list has priced it yet. "no_match": a search found nothing.
 * "not_priced": a person said not to price it, which is a decision, not a fault.
 */
export type ProductStatus =
  "picked" | "auto" | "not_priced" | "no_match" | "unseen";
/** Its code default, a person's pick, a person saying it does not count, or none. */
export type FoodStatus = "default" | "picked" | "skipped" | "none";
/**
 * What is wrong with an ingredient: a badge on its row in All ingredients,
 * and a Show filter in Needs a look. "merge" alone is a Might be the same
 * pair, not counted there as needing a look.
 */
export type IngredientProblem = "merge" | "no_match" | "no_food" | "fix_line";
export type MergeReason = "describing" | "counting" | "synonym" | "spacing";

export interface IngredientStaple {
  id: number;
  name: string;
  in_stock: boolean;
}

export interface IngredientProduct {
  status: ProductStatus;
  /** Null when Kroger could not be asked; the status still says what was picked. */
  product: ItemPrice | null;
}

export interface IngredientFood {
  status: FoodStatus;
  food: FoodChoice | null;
}

/**
 * The food one of an ingredient's nutrition keys counts as. "Cooked rice" is
 * rice to buy and a food of its own, chosen under `cooked-rice` (ADR 8);
 * `state` is the word that sets the key apart, null for the ingredient's own.
 */
export interface IngredientFoodEntry extends IngredientFood {
  key: string;
  state: string | null;
  /** How many recipe lines are counted under this key; 0 for a staple's own, or a choice no line reaches. */
  line_count: number;
}

/** One ingredient, as the list shows it. */
export interface IngredientSummary {
  key: string;
  name: string;
  /** Names merged into this one, as their recipes write them. */
  also_called: string[];
  recipe_count: number;
  staple: IngredientStaple | null;
  /** Null when pricing is off or no store is chosen. */
  product: IngredientProduct | null;
  food: IngredientFood;
  problems: IngredientProblem[];
  /** The owner's advice about it, shown on every line that is it. */
  note?: string | null;
  /** Titles of the recipes planned in the asked range that use it; empty without a range. */
  planned_recipes: string[];
}

/** A recipe line that stands for the ingredient, as the recipe writes it. */
export interface IngredientLine {
  ingredient_id: number;
  recipe_id: number;
  recipe_title: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  source_line: string | null;
  issue: LineIssue | null;
}

export interface MergeSuggestion {
  from_key: string;
  from_name: string;
  to_key: string;
  to_name: string;
  reason: MergeReason;
}

export interface MergedName {
  key: string;
  name: string;
}

/** One ingredient's own page. */
export interface IngredientDetail extends IngredientSummary {
  lines: IngredientLine[];
  /** Its own food first, then one for each state word its lines use. */
  foods: IngredientFoodEntry[];
  merged: MergedName[];
  suggestions: MergeSuggestion[];
  /** Set when the page was asked for under a name merged into this one. */
  redirected_from: string | null;
}

export interface IngredientList {
  ingredients: IngredientSummary[];
  suggestions: MergeSuggestion[];
}

/** Which side of a merge keeps a thing both sides have. */
export type MergeSide = "from" | "to";
export type MergeNeed = "product" | "food" | "staple";

export interface MergeChoices {
  product?: MergeSide;
  food?: MergeSide;
  staple?: MergeSide;
}

export interface ProductSide {
  product: ItemPrice | null;
  hand_picked: boolean;
  not_priced: boolean;
}

export interface FoodSide {
  food: Food | null;
  hand_picked: boolean;
  skipped: boolean;
}

export interface StapleSide {
  name: string;
  in_stock: boolean;
}

/** Each side as it stands, and which the merge keeps; null keeps means "you choose". */
export interface Conflict<T> {
  from_side: T | null;
  to_side: T | null;
  keeps: MergeSide | null;
}

export interface MergePreview {
  from_key: string;
  from_name: string;
  to_key: string;
  to_name: string;
  /** Recipes with lines under the name going away. They keep their wording. */
  recipes: RecipeRef[];
  product: Conflict<ProductSide> | null;
  food: Conflict<FoodSide> | null;
  staple: Conflict<StapleSide> | null;
  needs: MergeNeed[];
}

/** A recipe line as it should read, addressed by its id. */
export interface LineEdit {
  id: number;
  name: string;
  quantity: number | null;
  unit: string | null;
}

export interface EditedLine extends LineEdit {
  recipe_id: number;
  issue: LineIssue | null;
  /** The ingredient the line now stands for. */
  key: string;
}

export interface Reread {
  id: number;
  before: LineEdit;
  after: LineEdit;
  /** True when the website's own line was read; false when rebuilt from its parts. */
  from_source: boolean;
}

/**
 * One recipe's call for an ingredient a grocery line stands for.
 *
 * `ingredient_id` is the row in that recipe rather than the merged line, so a
 * grocery row can open the recipe on the ingredient it came from. Matching by
 * name could not: the line's name is a pick among the variants the recipes
 * used, and the merge is by canonical name, which is the server's rule.
 */
export interface GroceryRecipeUse {
  recipe_id: number;
  recipe_title: string;
  ingredient_id: number;
  quantity: number | null;
  unit: string | null;
  /** The day and the meal this use is for; what a send covered follows the meal. */
  plan_date: string;
  meal_key: string;
}

/** What one line costs at the chosen store. Kroger's wording, shown as returned. */
export interface ItemPrice {
  product_id: string;
  description: string;
  size: string;
  regular: number;
  /** Present only when the item is actually on offer. */
  promo: number | null;
  aisle: string;
  /** False when Kroger says the shelf is empty today. Still the right product, still priced. */
  in_stock: boolean;
  /**
   * What covering the week's requirement costs - ours, not Kroger's.
   *
   * A weight-sold item's price is a rate, so three pounds of chicken is three
   * times the shelf figure, and a package smaller than the requirement has to
   * be bought more than once. `regular` stays Kroger's untouched.
   */
  estimated: number | null;
  /** Kroger's small picture of the package, or "" when it has none. */
  image?: string;
}

/**
 * The list's total, and how much of the list it covers.
 *
 * Absent whenever nothing could be priced, which covers pricing being off, no
 * store chosen, Kroger being unreachable, and nothing matching. Present only
 * when at least one line has a price, so a total is never a claim that the
 * shopping is free.
 */
export interface GroceryPricing {
  store: Store;
  total: number;
  /** What this week's offers took off the total. Usually zero. */
  saved: number;
  priced: number;
  total_lines: number;
}

/**
 * What one ingredient costs a recipe. `cost` is null when it could not be
 * priced. `whole_package` says the figure is a whole package rather than the
 * share used, because the amount could not be related to the package.
 */
export interface CostLine {
  ingredient_id: number;
  name: string;
  /** The identity a product is chosen under; the one the grocery list uses too. */
  key: string;
  cost: number | null;
  whole_package: boolean;
  /**
   * The line whose whole package this one is costed in, when a recipe names
   * one product twice: one package is bought, so this line's cost is nothing.
   */
  in_package_of?: number | null;
  product: ItemPrice | null;
  /** Whether a person chose the product, or chose that there is none. */
  hand_picked: boolean;
}

/**
 * What a recipe costs to cook. `priced` against `total_lines` is part of the
 * number: "$8.40" with three ingredients unpriced reads exactly like "$8.40"
 * fully priced.
 */
export interface RecipeCost {
  store: Store;
  total: number;
  per_serving: number | null;
  priced: number;
  total_lines: number;
  lines: CostLine[];
}

/**
 * Why an ingredient is left out of a recipe's nutrition, most serious first.
 * The first three are the recipe-side reasons pricing uses too; the fix for
 * those is editing the line. "no_food" is fixed by choosing one, and
 * "unweighable" by either.
 */
export type NutritionIssue =
  "amount_in_name" | "check_line" | "no_amount" | "no_food" | "unweighable";

/** Calories, the three macronutrients and sodium, for some amount of food. */
export interface Nutrients {
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  sodium_mg: number;
}

/** A USDA food, in USDA's words. */
export interface Food {
  fdc_id: number;
  description: string;
  category: string;
}

/** A recipe named where something reaches it: which recipes a choice changes. */
export interface RecipeRef {
  id: number;
  title: string;
}

/** A food offered to choose from, with what 100 g of it holds. */
export interface FoodChoice extends Food {
  per_100g: Nutrients;
}

/**
 * How one ingredient enters a recipe's nutrition, or why it does not.
 * `measured` is false for an ingredient left to taste, which is not counted
 * and is not a fault. `nutrients` is for the recipe's whole amount.
 */
export interface NutritionLine {
  ingredient_id: number;
  name: string;
  /** The identity a food is chosen under, shared by every recipe using it. */
  key: string;
  /** The ingredient the line stands for; its Ingredients page's address. */
  ingredient_key: string;
  measured: boolean;
  /** A person said this ingredient does not count. Not counted, not a fault. */
  skipped: boolean;
  /** With its figures per 100 g, so the picker can list it first. */
  food: FoodChoice | null;
  hand_picked: boolean;
  grams: number | null;
  nutrients: Nutrients | null;
  issue: NutritionIssue | null;
}

/**
 * A recipe's nutrition. `per_serving` is null - never partial - until every
 * measured ingredient is counted and the recipe says how many it serves.
 */
export interface RecipeNutrition {
  servings: number | null;
  per_serving: Nutrients | null;
  counted: number;
  total_lines: number;
  lines: NutritionLine[];
}

export interface DayCost {
  plan_date: string;
  total: number;
  priced: number;
  total_lines: number;
}

/** One planned meal's cost at its planned servings: what its day is summed from. */
export interface EntryCost {
  key: string;
  total: number;
  priced: number;
  total_lines: number;
}

/**
 * What a range of planned meals costs to cook, and what shopping for it
 * costs. `total` prices the share of each package the meals use;
 * `grocery_total` prices the whole packages the list would buy. The gap is
 * the pantry surplus.
 */
export interface PlanCost {
  store: Store;
  total: number;
  priced: number;
  total_lines: number;
  days: DayCost[];
  entries: EntryCost[];
  grocery_total: number | null;
}

/**
 * What a doubtful row stands in the way of: the recipe's price, and the
 * shopping the same amounts drive, or its nutrition.
 */
export type Affects = "price" | "nutrition";

/**
 * One reason a row needs a look, and what it stands in the way of. A row the
 * recipe has wrong is one reason affecting both; a row the shop and the food
 * tables each failed on comes twice, once for each, since each has its own fix.
 */
export interface IngredientIssue {
  ingredient_id: number;
  name: string;
  issue: LineIssue | NutritionIssue;
  affects: Affects[];
}

/** A recipe with rows that will price, shop or count wrongly. */
export interface RecipeAttention {
  recipe: RecipeSummary;
  issues: IngredientIssue[];
  /**
   * The recipe does not say how many it serves, so nutrition per serving has
   * nothing to divide by. Only set for a recipe with something to count.
   */
  no_servings: boolean;
}

/**
 * What a line is on these days. "to_buy" is the default. "have" is the one
 * mark the shopper makes - enough at home already, or no longer needed - and
 * takes the line out of the estimate and the cart. "sent" is not a mark: an
 * earlier send covers every meal on the list that needs the line (ADR 15).
 */
export type GroceryStatus = "to_buy" | "have" | "sent";

/** The marks a shopper can make; "sent" only ever comes from a send. */
export type MarkStatus = Exclude<GroceryStatus, "sent">;

/**
 * The sends that cover a line, in one answer. A fact about this app's
 * requests, not about the cart. `uncertain` is true while Kroger has not
 * answered one of them.
 */
export interface SentInfo {
  line_ids: number[];
  description: string;
  quantity: number;
  sent_at: string;
  uncertain: boolean;
}

export interface GroceryItem {
  key: string;
  name: string;
  amounts: string[];
  uses: GroceryRecipeUse[];
  status: GroceryStatus;
  from_pantry: boolean;
  pantry_item_id: number | null;
  /** The owner's note on the ingredient. */
  note?: string | null;
  /**
   * Why the number is doubtful. The list carries the recipe-side reasons,
   * which need no store; the prices response adds the product-side ones.
   */
  issue: LineIssue | null;
  /** Absent when pricing is off, or when nothing confident matched this line. */
  price: ItemPrice | null;
  /**
   * Whether a person chose this line's product, or chose that it should have
   * none, rather than the matcher. The choice is remembered either way; this
   * is what lets the page say so.
   */
  hand_picked: boolean;
  /** What covers the line from earlier sends; null when none does. */
  sent: SentInfo | null;
  /** When the line is only partly covered, the amounts left to get. */
  still: string[];
}

/** What the store says about one grocery line, keyed to the list. */
export interface LinePricing {
  key: string;
  price: ItemPrice | null;
  hand_picked: boolean;
  issue: LineIssue | null;
}

/**
 * The prices for a list, fetched after the list itself.
 *
 * The list is served from the database alone and shown at once; this is the
 * garnish, and the page never waits on Kroger to show what to buy.
 */
export interface GroceryPrices {
  pricing: GroceryPricing | null;
  lines: LinePricing[];
}

/**
 * The same thing as a line's product, for less on these days: another brand or
 * size, never another cut. `product.estimated` is what it would cost to cover
 * the week's amount, and `saves` is the difference from the line's own.
 */
export interface CheaperOption {
  key: string;
  product: ItemPrice;
  saves: number;
}

export interface GroceryList {
  start: string;
  end: string;
  items: GroceryItem[];
  /** Planned ingredients the pantry already has. Not bought unless asked for. */
  in_pantry: GroceryItem[];
  pantry_restock: GroceryItem[];
  pricing: GroceryPricing | null;
  /** The latest send among the lines the list holds as sent. */
  sent_at: string | null;
}

/** How a Kroger order is to be collected. */
export type Modality = "PICKUP" | "DELIVERY";

/** A send Kroger did not answer, as the shopper is asked about it. */
export interface UncertainSend {
  id: string;
  sent_at: string;
  /** The products it put in the cart, as Kroger describes them. */
  names: string[];
}

/**
 * Whether the grocery list can be sent to a real Kroger cart.
 *
 * Three states, as with pricing, and again they need telling apart.
 * `configured` false means the app was never set up for it - that needs a
 * redirect URI as well as credentials, because the sign-in is a browser round
 * trip. Configured but not `connected` is the state a button fixes.
 *
 * `last_sent_at` is load bearing rather than informational. Kroger's cart
 * cannot be read back and nothing can be removed from it, so sending twice
 * orders twice, and knowing the first one went is the only thing that
 * prevents it. `uncertain` are the sends Kroger did not answer, which the
 * shopper is asked about.
 */
export interface CartStatus {
  configured: boolean;
  connected: boolean;
  connected_at: string | null;
  last_sent_at: string | null;
  uncertain: UncertainSend[];
  /**
   * The callback the server will hand Kroger, and the exact string that has to
   * be registered on the Kroger app. Empty when unconfigured.
   *
   * Shown rather than guessed from `window.location.origin`, because it is the
   * server's setting that Kroger checks, and the two disagreeing is precisely
   * the case worth seeing. A mismatch is refused at Kroger before the browser
   * comes back, so the app can never detect it - only make it easy to check.
   */
  redirect_uri: string;
}

/** One line as it would be ordered: your word for it, Kroger's, and how many. */
export interface CartLine {
  key: string;
  name: string;
  upc: string;
  description: string;
  size: string;
  quantity: number;
  /**
   * The week's requirement the quantity is meant to cover, as the grocery
   * list shows it. "2 × 1 lb, for 1½ lb" can be checked; a bare "2" can only
   * be trusted.
   */
  amounts: string[];
  /** Why the count is one by default rather than worked out, when it is. */
  issue: LineIssue | null;
  /** Kroger's small picture of the package, or "" when it has none. */
  image?: string;
  /** Ways of collecting it the store is known not to offer. A warning only. */
  unavailable: Modality[];
}

/**
 * A line an earlier send already put in the cart for these meals. A fact about
 * this app's request, not the cart, which cannot be read: it is "sent",
 * never "in your cart".
 */
export interface SentLine {
  key: string;
  name: string;
  description: string;
  quantity: number;
  sent_at: string;
}

/** Why a line cannot go to the cart. */
export type CartProblem = "no_match" | "out_of_stock" | "not_orderable";

/**
 * A line that cannot go to the cart, and so is the shopper's to buy.
 *
 * Named rather than counted, because a count is not something you can shop
 * from, and with the amount the meals asked for, because after a send this is
 * what gets added by hand on kroger.com.
 */
export interface LeftOut {
  key: string;
  name: string;
  amounts: string[];
  problem: CartProblem;
}

/**
 * What sending the list would order, and what it would leave behind.
 *
 * `sent` already went for these meals and are left out unless asked for again.
 */
export interface CartPlan {
  lines: CartLine[];
  left_out: LeftOut[];
  sent: SentLine[];
}

/**
 * What actually went to Kroger.
 *
 * `sent_at` is null when nothing did. The server re-plans as it sends, so a
 * line that has gone since the review can leave this at zero, and a time
 * stamped on a send of nothing would make the page warn about a duplicate
 * order that was never placed.
 */
export interface CartResult {
  /**
   * "sent" went and Kroger answered; "nothing" had nothing to send; "uncertain"
   * was asked of Kroger and not answered, so it may or may not be in the cart.
   */
  outcome: "sent" | "nothing" | "uncertain";
  /** The stored send; null for a pasted list, which stores none. */
  send_id: string | null;
  added: number;
  left_out: LeftOut[];
  /** Lines earlier sends cover, left out and not ordered again. On every path. */
  sent: SentLine[];
  sent_at: string | null;
}

/**
 * One line of a pasted shopping list, as it would be ordered.
 *
 * A line that cannot be sent stays in its place with the reason, because the
 * review is the only place a pasted line can be put right.
 */
export interface PastedLine {
  key: string;
  /** The shopper's own words, without the bullet or the count. */
  name: string;
  quantity: number;
  /** The amount the count is meant to cover, when one was written: "2 lb". */
  amount: string | null;
  product: ItemPrice | null;
  hand_picked: boolean;
  problem: CartProblem | null;
  /** "unsized" when the count is one by default rather than worked out. */
  issue: LineIssue | null;
  unavailable: Modality[];
}

/** What sending a pasted list would order, and the lines already ticked in it. */
export interface PastePlan {
  lines: PastedLine[];
  ticked: string[];
}

/**
 * The request never reached the server, so there is no answer to report.
 *
 * Worth its own type because it is the one failure that is usually about to
 * stop being true: the app is reached over Tailscale, and a launch from the
 * iOS home screen routinely fires its first request before the tunnel has
 * finished coming up. Callers retry this and nothing else - an HTTP status is
 * the server's considered answer, and asking again will not change it.
 */
export class NetworkError extends Error {
  constructor(cause: unknown) {
    // Browsers word this for developers ("Load failed", "Failed to fetch");
    // the cause is kept for the console and this stands in for the user.
    super("Could not reach the server.");
    this.name = "NetworkError";
    this.cause = cause;
  }
}

/**
 * The server answered, and the answer was no. Its status lets a page tell
 * "there is nothing here" (404) from "something went wrong", which a bare
 * message cannot. `message` is still the server's sentence, so every place
 * that shows `errorMessage(e)` reads the same as before.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    detail: string,
    /** The reason came from the API's own JSON `detail`, so it was our server that answered. */
    readonly detailed = false,
  ) {
    super(detail);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(path, {
      headers:
        init?.body instanceof FormData
          ? undefined
          : { "Content-Type": "application/json" },
      ...init,
    });
  } catch (cause) {
    throw new NetworkError(cause);
  }
  if (!resp.ok) {
    let detail = resp.statusText;
    let detailed = false;
    try {
      // FastAPI puts the human-readable reason in `detail`; anything else on
      // the wire is not something we can show, so statusText stands.
      const body: unknown = await resp.json();
      if (body && typeof body === "object" && "detail" in body) {
        if (typeof body.detail === "string") {
          detail = body.detail;
          detailed = true;
        }
      }
    } catch {
      // keep statusText
    }
    throw new ApiError(resp.status, detail, detailed);
  }
  if (resp.status === 204) return undefined as T;
  // The server is the only source of these shapes, so the caller's `T` is the
  // contract; there is nothing here to validate it against.
  return resp.json() as Promise<T>;
}

export function imageUrl(filename: string | null): string | null {
  return filename ? `/api/images/${filename}` : null;
}

type QueryValue = string | number | null | undefined;

/**
 * A "?a=1&b=2" string, dropping the params the caller left unset. A list is
 * repeated as one param per value ("?tag=a&tag=b"), which is how the server
 * reads a list from a query string.
 */
function queryString(
  params: Record<string, QueryValue | readonly string[]>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const each of Array.isArray(value) ? value : [value]) {
      if (each !== undefined && each !== null && each !== "") {
        search.append(key, String(each));
      }
    }
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

/** The query params every recipe search endpoint shares. */
function filterParams({ q, tags, ingredients, onSale, meal, maxMinutes }: RecipeFilters) {
  return {
    q,
    tag: tags,
    ingredient: ingredients,
    on_sale: onSale ? "true" : undefined,
    meal,
    max_minutes: maxMinutes,
  };
}

export const api = {
  listRecipes: ({ sort, page, per_page, ...filters }: RecipeQuery = {}) =>
    request<Page<RecipeSummary>>(
      `/api/recipes${queryString({
        ...filterParams(filters),
        sort,
        // Recently cooked reads plans up to today, and today is this device's:
        // the server's clock may already be on tomorrow.
        today: sort === "cooked" ? toISODate(new Date()) : undefined,
        page,
        per_page,
      })}`,
    ),
  recipeFacets: (filters: RecipeFilters = {}) =>
    request<RecipeFacets>(
      `/api/recipes/facets${queryString(filterParams(filters))}`,
    ),
  suggestRecipes: (text: string, filters: RecipeFilters = {}) =>
    request<SearchSuggestions>(
      `/api/recipes/suggest${queryString({ text, ...filterParams(filters) })}`,
    ),
  recentSearches: (limit = 5) =>
    request<RecentSearch[]>(`/api/recipes/searches${queryString({ limit })}`),
  recordSearch: (search: SearchInput) =>
    request<void>("/api/recipes/searches", {
      method: "POST",
      body: JSON.stringify(search),
    }),
  forgetSearch: (signature: string) =>
    request<void>(`/api/recipes/searches${queryString({ signature })}`, {
      method: "DELETE",
    }),
  listRecipeTags: ({ q, tags }: RecipeFilters = {}) =>
    request<TagCount[]>(`/api/recipes/tags${queryString({ q, tag: tags })}`),
  getRecipe: (id: number) => request<Recipe>(`/api/recipes/${id}`),
  createRecipe: (data: RecipeInput) =>
    request<Recipe>("/api/recipes", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  duplicateRecipe: (id: number) =>
    request<Recipe>(`/api/recipes/${id}/duplicate`, { method: "POST" }),
  updateRecipe: (id: number, data: RecipeInput) =>
    request<Recipe>(`/api/recipes/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteRecipe: (id: number) =>
    request<void>(`/api/recipes/${id}`, { method: "DELETE" }),
  uploadImage: (id: number, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<Recipe>(`/api/recipes/${id}/image`, {
      method: "POST",
      body: form,
    });
  },
  deleteImage: (id: number) =>
    request<Recipe>(`/api/recipes/${id}/image`, { method: "DELETE" }),
  imageFromUrl: (id: number, url: string) =>
    request<Recipe>(`/api/recipes/${id}/image-from-url`, {
      method: "POST",
      body: JSON.stringify({ url }),
    }),
  importRecipe: (url: string) =>
    request<RecipeDraft>("/api/import/recipe", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),
  /** A recipe pasted in as text, read into a draft. Nothing is fetched or saved. */
  importRecipeText: (text: string) =>
    request<PastedRecipeDraft>("/api/import/text", {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  searchRecipes: (query: string) =>
    request<RecipeDraft[]>("/api/import/search", {
      method: "POST",
      body: JSON.stringify({ query }),
    }),

  listMealPlan: (start: string, end: string) =>
    request<PlannedMeal[]>(`/api/meal-plan?start=${start}&end=${end}`),
  addMealPlanEntry: (entry: {
    plan_date: string;
    meal: Meal;
    recipe_id: number;
    servings?: number | null;
    label_ids?: number[];
  }) =>
    request<PlannedMeal>("/api/meal-plan", {
      method: "POST",
      body: JSON.stringify(entry),
    }),
  /** Changes only what the patch names; a null count is the recipe's own. */
  updateMealPlanEntry: (
    id: number,
    patch: {
      servings?: number | null;
      label_ids?: number[];
      plan_date?: string;
      meal?: Meal;
    },
  ) =>
    request<PlannedMeal>(`/api/meal-plan/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteMealPlanEntry: (id: number) =>
    request<void>(`/api/meal-plan/${id}`, { method: "DELETE" }),

  // A repeat's days are judged against the owner's today, not the server's,
  // so each write that can be refused for a passed day carries it, as an ISO
  // date from this device's clock.
  /** Makes a one-off meal repeat on these weekdays, from its own day on. */
  startRepeat: (entryId: number, weekdays: number[], today: string) =>
    request<Repeat>(`/api/meal-plan/${entryId}/repeat`, {
      method: "POST",
      body: JSON.stringify({ weekdays, today }),
    }),
  /**
   * Changes a repeated meal on its day, or from it on. Only what the change
   * names is sent; a null count is the recipe's own, and the weekdays only
   * change from a day on.
   */
  changeRepeatDay: (
    repeatId: number,
    day: string,
    change: {
      scope: Scope;
      servings?: number | null;
      label_ids?: number[];
      weekdays?: number[];
    },
    today: string,
  ) =>
    request<void>(`/api/meal-plan/repeats/${repeatId}/days/${day}`, {
      method: "PATCH",
      body: JSON.stringify({ ...change, today }),
    }),
  removeRepeatDay: (
    repeatId: number,
    day: string,
    scope: Scope,
    today: string,
  ) =>
    request<void>(
      `/api/meal-plan/repeats/${repeatId}/days/${day}${queryString({ scope, today })}`,
      { method: "DELETE" },
    ),
  /** Ends a repeat after this day, which keeps its meal as a one-off. */
  stopRepeat: (repeatId: number, day: string, today: string) =>
    request<PlannedMeal>(
      `/api/meal-plan/repeats/${repeatId}/days/${day}/stop`,
      {
        method: "POST",
        body: JSON.stringify({ today }),
      },
    ),
  /** Moves one day of a repeat to another cell, where it is a one-off. */
  moveRepeatDay: (
    repeatId: number,
    day: string,
    plan_date: string,
    meal: Meal,
  ) =>
    request<PlannedMeal>(
      `/api/meal-plan/repeats/${repeatId}/days/${day}/move`,
      {
        method: "POST",
        body: JSON.stringify({ plan_date, meal }),
      },
    ),

  /** A week's picks, in the order they were added; `week` is its Monday. */
  listPicks: (week: string) =>
    request<PlanPick[]>(`/api/meal-plan/picks${queryString({ week })}`),
  /** Picks a recipe for the week; picking it again answers the pick it already has. */
  addPick: (week: string, recipeId: number) =>
    request<PlanPick>("/api/meal-plan/picks", {
      method: "POST",
      body: JSON.stringify({ week_start: week, recipe_id: recipeId }),
    }),
  removePick: (id: number) =>
    request<void>(`/api/meal-plan/picks/${id}`, { method: "DELETE" }),
  /**
   * Suggests dinners for the week's open nights in place of the open
   * suggestions it had; answers the week's picks. `today` is the owner's.
   */
  suggestDinners: (week: string, today: string) =>
    request<PlanPick[]>("/api/meal-plan/suggestions", {
      method: "POST",
      body: JSON.stringify({ week_start: week, today }),
    }),
  /** Whether the week can be suggested for, its open nights, and why each suggestion is in it. */
  weekSuggestions: (week: string, today: string) =>
    request<WeekSuggestions>(
      `/api/meal-plan/suggestions${queryString({ week, today })}`,
    ),
  /**
   * Removes a pick; a suggestion is turned down for its week and the next best
   * takes its place. Answers the week's picks.
   */
  turnDownPick: (id: number, today: string) =>
    request<PlanPick[]>(`/api/meal-plan/picks/${id}/turn-down`, {
      method: "POST",
      body: JSON.stringify({ today }),
    }),

  listLabels: () => request<LabelUsage[]>("/api/labels"),
  createLabel: (name: string) =>
    request<Label>("/api/labels", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  renameLabel: (id: number, name: string) =>
    request<Label>(`/api/labels/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }),
  deleteLabel: (id: number) =>
    request<void>(`/api/labels/${id}`, { method: "DELETE" }),

  listPantry: () => request<PantryItem[]>("/api/pantry"),
  addPantryItem: (name: string, in_stock: boolean) =>
    request<PantryItem>("/api/pantry", {
      method: "POST",
      body: JSON.stringify({ name, in_stock }),
    }),
  updatePantryItem: (
    id: number,
    data: Partial<Pick<PantryItem, "name" | "in_stock">>,
  ) =>
    request<PantryItem>(`/api/pantry/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deletePantryItem: (id: number) =>
    request<void>(`/api/pantry/${id}`, { method: "DELETE" }),

  /** Every ingredient seen whole. Never searches Kroger. */
  listIngredients: (range?: { start: string; end: string }) =>
    request<IngredientList>(`/api/ingredients${queryString(range ?? {})}`),
  previewMerge: (from_key: string, to_key: string) =>
    request<MergePreview>("/api/ingredients/merges/preview", {
      method: "POST",
      body: JSON.stringify({ from_key, to_key }),
    }),
  merge: (from_key: string, to_key: string, choices: MergeChoices) =>
    request<void>("/api/ingredients/merges", {
      method: "POST",
      body: JSON.stringify({ from_key, to_key, choices }),
    }),
  /** Edit recipe lines in place, keeping their ids. All or nothing. */
  editLines: (lines: LineEdit[]) =>
    request<EditedLine[]>("/api/recipe-ingredients", {
      method: "PATCH",
      body: JSON.stringify({ lines }),
    }),
  /** What today's importer makes of each line. Saves nothing. */
  rereadLines: (ids: number[]) =>
    request<Reread[]>("/api/recipe-ingredients/reread", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
  unmerge: (from_key: string) =>
    request<void>(`/api/ingredients/merges/${encodeURIComponent(from_key)}`, {
      method: "DELETE",
    }),
  /** "Not the same": the pair is never suggested again. */
  dismissSuggestion: (key_a: string, key_b: string) =>
    request<void>("/api/ingredients/suggestions/dismiss", {
      method: "POST",
      body: JSON.stringify({ key_a, key_b }),
    }),
  /** One ingredient; a name merged away answers with its target. */
  ingredient: (key: string) =>
    request<IngredientDetail>(`/api/ingredients/${encodeURIComponent(key)}`),
  /** Keep a note on the ingredient; blank text removes it. */
  setIngredientNote: (key: string, text: string) =>
    request<void>(`/api/ingredients/${encodeURIComponent(key)}/note`, {
      method: "PUT",
      body: JSON.stringify({ text }),
    }),

  groceryList: (start: string, end: string) =>
    request<GroceryList>(`/api/grocery-list?start=${start}&end=${end}`),
  /** The prices for the same list, fetched after it. Empty when pricing is off. */
  groceryPrices: (start: string, end: string) =>
    request<GroceryPrices>(
      `/api/grocery-list/prices?start=${start}&end=${end}`,
    ),
  /**
   * Say what a line is on the days of the list it was marked on. "to_buy"
   * takes off every mark that shares a day with them.
   */
  markGroceryItem: (key: string, status: MarkStatus, start: string, end: string) =>
    request<void>("/api/grocery-list/mark", {
      method: "POST",
      body: JSON.stringify({ key, status, start, end }),
    }),
  /**
   * Cheaper products for the same lines, fetched after the prices: it costs
   * a search a line. Empty whenever it cannot be answered.
   */
  groceryCheaper: (start: string, end: string) =>
    request<CheaperOption[]>(`/api/grocery-list/cheaper?start=${start}&end=${end}`),

  pricingStatus: () => request<PricingStatus>("/api/pricing/status"),
  /** Recipes with ingredient rows that will price or shop wrongly, most first. */
  recipesAttention: () => request<RecipeAttention[]>("/api/recipes/attention"),
  /** What a recipe costs to cook. Null when there is nothing to price it with. */
  recipeCost: (id: number) =>
    request<RecipeCost | null>(`/api/recipes/${id}/cost`),
  /** Nutrition per serving, and every ingredient's part in it. Always answered. */
  recipeNutrition: (id: number) =>
    request<RecipeNutrition>(`/api/recipes/${id}/nutrition`),
  searchFoods: (q: string) =>
    request<FoodChoice[]>(`/api/nutrition/foods${queryString({ q })}`),
  /** Every recipe a food choice for this ingredient reaches, by title. */
  nutritionUses: (key: string) =>
    request<RecipeRef[]>(`/api/nutrition/uses${queryString({ key })}`),
  /** Pin a food to an ingredient, for every recipe that uses it. Null: it does not count. */
  chooseFood: (key: string, fdc_id: number | null) =>
    request<void>("/api/nutrition/match", {
      method: "PUT",
      body: JSON.stringify({ key, fdc_id }),
    }),
  /** Back to the ingredient's default food, or to none. */
  forgetFood: (key: string) =>
    request<void>(`/api/nutrition/match${queryString({ key })}`, {
      method: "DELETE",
    }),
  /**
   * What the meals in a range cost to cook, day by day, and what is left to
   * shop for from `shopStart` (the list's first day). Null when pricing is off.
   */
  planCost: (start: string, end: string, shopStart: string) =>
    request<PlanCost | null>(
      `/api/meal-plan/cost${queryString({ start, end, shop_start: shopStart })}`,
    ),
  /** `q` searches words of the person's own instead of the ingredient's name. */
  matchAlternatives: (key: string, q?: string) =>
    request<ItemPrice[]>(`/api/pricing/alternatives${queryString({ key, q })}`),
  /** `product_id` null marks the line as one not to price. */
  setMatch: (canonical_key: string, product_id: string | null) =>
    request<void>("/api/pricing/match", {
      method: "PUT",
      body: JSON.stringify({ canonical_key, product_id }),
    }),
  /** Drop a remembered pick, hand-made or not, so the matcher chooses again. */
  forgetMatch: (key: string) =>
    request<void>(`/api/pricing/match?key=${encodeURIComponent(key)}`, {
      method: "DELETE",
    }),
  searchStores: (zip: string) =>
    request<Store[]>(`/api/pricing/stores?zip=${encodeURIComponent(zip)}`),
  selectStore: (location_id: string) =>
    request<Store>("/api/pricing/store", {
      method: "PUT",
      body: JSON.stringify({ location_id }),
    }),
  clearStore: () => request<void>("/api/pricing/store", { method: "DELETE" }),

  cartStatus: () => request<CartStatus>("/api/cart/status"),
  /** Where to send the browser so Kroger can ask about granting cart access. */
  cartSignInUrl: () => request<{ url: string }>("/api/cart/sign-in"),
  disconnectCart: () =>
    request<void>("/api/cart/connection", { method: "DELETE" }),
  /** What sending this range would order. A read: nothing reaches the cart. */
  cartPreview: (start: string, end: string) =>
    request<CartPlan>(`/api/cart/preview${queryString({ start, end })}`),
  /**
   * Send the list for a date range.
   *
   * A range rather than the lines on screen: the server rebuilds the list and
   * re-picks the products, so what is ordered is what it would have priced.
   * The one thing it takes from here is a count per line the shopper changed
   * in the review, which cannot put anything in the cart the plan did not
   * already carry. Sent only when there is one, so an untouched review sends
   * exactly what it always did.
   *
   * `sendId` is made once for each review. The server stores the send under
   * it before Kroger is asked, so asking again with the same one gets the
   * first answer and orders nothing.
   */
  addToCart: (
    start: string,
    end: string,
    modality: Modality,
    sendId: string,
    options: { quantities?: Record<string, number>; resend?: string[]; skip?: string[] } = {},
  ) => {
    const { quantities = {}, resend = [], skip = [] } = options;
    return request<CartResult>("/api/cart/add", {
      method: "POST",
      body: JSON.stringify({
        start,
        end,
        modality,
        send_id: sendId,
        ...(Object.keys(quantities).length > 0 ? { quantities } : {}),
        ...(resend.length > 0 ? { resend } : {}),
        ...(skip.length > 0 ? { skip } : {}),
      }),
    });
  },
  /** The shopper's word on whether a send Kroger did not answer reached the cart. */
  sendArrived: (id: string, arrived: boolean) =>
    request<{ id: string; state: "sent" | "removed" }>(
      `/api/cart/sends/${encodeURIComponent(id)}/arrived`,
      { method: "POST", body: JSON.stringify({ arrived }) },
    ),
  /** Say that sent lines did, or did not, arrive; one that did not is to buy again. */
  linesReceived: (ids: number[], received: boolean) =>
    request<{ updated: number }>("/api/cart/lines/received", {
      method: "POST",
      body: JSON.stringify({ ids, received }),
    }),
  /** What sending a pasted shopping list would order. A read: nothing reaches the cart. */
  pastePreview: (text: string) =>
    request<PastePlan>("/api/cart/paste/preview", {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  /**
   * Send a pasted shopping list.
   *
   * The text again rather than the lines on screen: the server reads it and
   * picks the products itself. The counts changed in the review and the lines
   * taken out are all that come from here.
   */
  pasteToCart: (
    text: string,
    modality: Modality,
    quantities: Record<string, number> = {},
    removed: string[] = [],
  ) =>
    request<CartResult>("/api/cart/paste/add", {
      method: "POST",
      body: JSON.stringify({
        text,
        modality,
        ...(Object.keys(quantities).length > 0 ? { quantities } : {}),
        ...(removed.length > 0 ? { removed } : {}),
      }),
    }),
};
