/**
 * Builders for the API shapes pages render.
 *
 * Each takes a partial override so a test states only the field it is about -
 * a serving-scaling test says `servings: 4` and ignores prep time - and the
 * rest stays valid.
 */

import { mockBackend, type RouteHandler, type Routes } from "./backend";

import type {
  CartLine,
  CartResult,
  CartPlan,
  CartStatus,
  FoodChoice,
  GroceryItem,
  GroceryList,
  GroceryPrices,
  IngredientDetail,
  IngredientLine,
  IngredientList,
  IngredientSummary,
  ItemPrice,
  LabelUsage,
  LeftOut,
  Meal,
  MergeSuggestion,
  Page,
  PantryItem,
  PastedLine,
  PastedRecipeDraft,
  PastePlan,
  PlanCost,
  PlannedMeal,
  Recipe,
  RecipeDraft,
  RecipeFacets,
  RecipeSummary,
  SentInfo,
  Store,
  TagCount,
} from "../api";

let nextId = 1;

function id(): number {
  return nextId++;
}

export function recipeSummary(overrides: Partial<RecipeSummary> = {}): RecipeSummary {
  return {
    id: id(),
    title: "Weeknight chicken curry",
    description: "Fast and warming.",
    image_filename: null,
    prep_minutes: 10,
    cook_minutes: 20,
    servings: 4,
    tags: [],
    meals: [],
    sale_percent: null,
    serving_cost: null,
    ...overrides,
  };
}

/**
 * A page of `items`. `total` defaults to what was passed, which is what a test
 * wants unless it is specifically about there being more to load.
 */
export function page<T>(items: T[], overrides: Partial<Page<T>> = {}): Page<T> {
  return { items, total: items.length, page: 1, per_page: 24, ...overrides };
}

export function tagCount(name: string, count = 1): TagCount {
  return { name, count };
}

export function recipeFacets(overrides: Partial<RecipeFacets> = {}): RecipeFacets {
  return { tags: [], on_sale: null, ingredients: [], ...overrides };
}

export function recipe(overrides: Partial<Recipe> = {}): Recipe {
  return {
    ...recipeSummary(),
    instructions: "Season the chicken\nSimmer the sauce",
    ingredients: [{ id: id(), name: "chicken thighs", quantity: 2, unit: "lb" }],
    // Typed in by hand, like every recipe saved before links were kept.
    source_url: null,
    source_label: null,
    ...overrides,
  };
}

export function recipeDraft(overrides: Partial<RecipeDraft> = {}): RecipeDraft {
  return {
    title: "Banana bread",
    description: "A classic loaf.",
    instructions: "Mash the bananas\nBake for an hour",
    prep_minutes: 15,
    cook_minutes: 60,
    servings: 8,
    ingredients: [{ name: "bananas", quantity: 3, unit: null }],
    tags: [],
    meals: [],
    image_url: null,
    source_url: "https://www.budgetbytes.com/banana-bread/",
    saved_recipe_id: null,
    source_label: "Budget Bytes",
    ...overrides,
  };
}

/** A draft read from pasted text, which names no page unless the text did. */
export function pastedRecipeDraft(overrides: Partial<PastedRecipeDraft> = {}): PastedRecipeDraft {
  return {
    ...recipeDraft({ source_url: null, source_label: "" }),
    missing: [],
    ...overrides,
  };
}

export function plannedMeal(overrides: Partial<PlannedMeal> = {}): PlannedMeal {
  const entry_id = overrides.entry_id === undefined ? id() : overrides.entry_id;
  return {
    key: `e${entry_id}`,
    entry_id,
    plan_date: "2026-07-27",
    meal: "dinner" as Meal,
    servings: null,
    recipe: recipeSummary(),
    repeat: null,
    labels: [],
    ...overrides,
  };
}

/**
 * What a week costs, with nothing in it priced unless a test says so. The
 * days and meals are the test's to give, since they are what it is about.
 */
export function planCost(overrides: Partial<PlanCost> = {}): PlanCost {
  return {
    store: { location_id: "01400765", name: "Kroger - Riverside", address: "", chain: "KROGER" },
    total: 0,
    priced: 0,
    total_lines: 0,
    days: [],
    entries: [],
    grocery_total: null,
    ...overrides,
  };
}

export function pantryItem(overrides: Partial<PantryItem> = {}): PantryItem {
  return { id: id(), name: "olive oil", in_stock: true, ...overrides };
}

export function groceryItem(overrides: Partial<GroceryItem> = {}): GroceryItem {
  return {
    key: `item-${id()}`,
    name: "chicken thighs",
    amounts: ["2 lb"],
    uses: [],
    status: "to_buy",
    from_pantry: false,
    pantry_item_id: null,
    issue: null,
    // Unpriced by default: pricing is opt-in, so this is the ordinary line.
    price: null,
    hand_picked: false,
    sent: null,
    still: [],
    ...overrides,
  };
}

/** What an earlier send says about a line it covers. */
export function sentInfo(overrides: Partial<SentInfo> = {}): SentInfo {
  return {
    line_ids: [id()],
    description: "Kroger® Chicken Thighs",
    quantity: 1,
    sent_at: "2026-07-26T17:00:00Z",
    uncertain: false,
    ...overrides,
  };
}

/** A line the list holds as sent. */
export function sentItem(overrides: Partial<GroceryItem> = {}): GroceryItem {
  return groceryItem({ status: "sent", sent: sentInfo(), ...overrides });
}

export function groceryList(overrides: Partial<GroceryList> = {}): GroceryList {
  return {
    start: "2026-07-27",
    end: "2026-08-02",
    items: [],
    in_pantry: [],
    pantry_restock: [],
    pricing: null,
    sent_at: null,
    ...overrides,
  };
}

/**
 * Set up but not signed in - the state a button fixes, and the one worth
 * defaulting to, since the other two are the ends of the range.
 */
export function cartStatus(overrides: Partial<CartStatus> = {}): CartStatus {
  return {
    configured: true,
    connected: false,
    connected_at: null,
    last_sent_at: null,
    uncertain: [],
    redirect_uri: "https://recipes.test/api/cart/callback",
    ...overrides,
  };
}

export function cartLine(overrides: Partial<CartLine> = {}): CartLine {
  return {
    key: `line-${id()}`,
    name: "flour",
    upc: "0001111041700",
    description: "Kroger® All Purpose Flour",
    size: "5 lb",
    quantity: 1,
    amounts: ["2 cups"],
    issue: null,
    unavailable: [],
    ...overrides,
  };
}

export function cartPlan(overrides: Partial<CartPlan> = {}): CartPlan {
  return { lines: [], left_out: [], sent: [], ...overrides };
}

/** What a send answered, as the server words it. */
export function cartResult(overrides: Partial<CartResult> = {}): CartResult {
  return {
    outcome: "sent",
    send_id: "11111111-1111-4111-8111-111111111111",
    added: 1,
    left_out: [],
    sent: [],
    sent_at: "2026-07-29T17:00:00Z",
    ...overrides,
  };
}

export function leftOut(overrides: Partial<LeftOut> = {}): LeftOut {
  return { key: "saffron", name: "saffron", amounts: ["1 tsp"], problem: "no_match", ...overrides };
}

export function pastedLine(overrides: Partial<PastedLine> = {}): PastedLine {
  return {
    key: "milk",
    name: "milk",
    quantity: 1,
    amount: null,
    product: itemPrice({ product_id: "0004", description: "Kroger® 2% Milk", size: "1 gal", regular: 3.29 }),
    hand_picked: false,
    problem: null,
    issue: null,
    unavailable: [],
    ...overrides,
  };
}

export function pastePlan(overrides: Partial<PastePlan> = {}): PastePlan {
  return { lines: [], ticked: [], ...overrides };
}

export function itemPrice(overrides: Partial<ItemPrice> = {}): ItemPrice {
  return {
    product_id: "0001",
    description: "Kroger® All Purpose Flour",
    size: "5 lb",
    regular: 2.59,
    promo: null,
    aisle: "AISLE 18",
    in_stock: true,
    estimated: null,
    ...overrides,
  };
}

/**
 * A priced list as the server actually serves it: the list without prices,
 * and the prices for it separately.
 *
 * Tests build a list with prices inline because that is the shape a reader
 * thinks in; this splits it into the two responses the page fetches, so no
 * test mocks a list that carries prices, which the server never sends.
 */
export function splitPrices(list: GroceryList): { list: GroceryList; prices: GroceryPrices } {
  const lines = [...list.items, ...list.pantry_restock].map((item) => ({
    key: item.key,
    price: item.price,
    hand_picked: item.hand_picked,
    issue: item.issue,
  }));
  const strip = (item: GroceryItem): GroceryItem => ({
    ...item,
    price: null,
    hand_picked: false,
    issue: item.issue && ["amount_in_name", "no_amount", "check_line"].includes(item.issue)
      ? item.issue
      : null,
  });
  return {
    list: {
      ...list,
      items: list.items.map(strip),
      in_pantry: list.in_pantry.map(strip),
      pantry_restock: list.pantry_restock.map(strip),
      pricing: null,
    },
    prices: { pricing: list.pricing, lines },
  };
}

/**
 * `mockBackend`, with any "GET /api/grocery-list" route given as a priced
 * list split into the list and prices routes. A prices route given
 * explicitly wins.
 */
export function pricedBackend(routes: Routes) {
  const given = routes["GET /api/grocery-list"];
  if (given === undefined || routes["GET /api/grocery-list/prices"] !== undefined) {
    return mockBackend(routes);
  }
  const resolve = (): GroceryList =>
    (typeof given === "function" ? (given as RouteHandler)(undefined as never) : given) as GroceryList;
  return mockBackend({
    ...routes,
    "GET /api/grocery-list": () => splitPrices(resolve()).list,
    "GET /api/grocery-list/prices": () => splitPrices(resolve()).prices,
  });
}

export function ingredientSummary(overrides: Partial<IngredientSummary> = {}): IngredientSummary {
  return {
    key: "olive-oil",
    name: "olive oil",
    also_called: [],
    recipe_count: 1,
    staple: null,
    product: null,
    food: { status: "default", food: null },
    problems: [],
    planned_recipes: [],
    ...overrides,
  };
}

/** The Ingredients list as the server sends it, already in name order, with no merge suggested. */
export function ingredientList(...ingredients: IngredientSummary[]): IngredientList {
  return { ingredients, suggestions: [] };
}

/** A staple: an ingredient kept in stock, used by no recipe unless told. */
export function staple(
  name: string,
  inStock = true,
  overrides: Partial<IngredientSummary> = {},
): IngredientSummary {
  return ingredientSummary({
    key: name.toLowerCase().replace(/\s+/g, "-"),
    name,
    recipe_count: 0,
    staple: { id: id(), name, in_stock: inStock },
    ...overrides,
  });
}

export function ingredientLine(overrides: Partial<IngredientLine> = {}): IngredientLine {
  return {
    ingredient_id: id(),
    recipe_id: 1,
    recipe_title: "Chili",
    name: "olive oil",
    quantity: 2,
    unit: "tbsp",
    source_line: null,
    issue: null,
    ...overrides,
  };
}

export function ingredientDetail(overrides: Partial<IngredientDetail> = {}): IngredientDetail {
  const summary = ingredientSummary(overrides);
  return {
    ...summary,
    lines: [ingredientLine()],
    // Its own food only, unless a test says its lines use a state word too.
    foods: [{ key: summary.key, state: null, line_count: 1, ...summary.food }],
    merged: [],
    suggestions: [],
    redirected_from: null,
    ...overrides,
  };
}

export function mergeSuggestion(overrides: Partial<MergeSuggestion> = {}): MergeSuggestion {
  return {
    from_key: "ground-cumin",
    from_name: "ground cumin",
    to_key: "cumin",
    to_name: "cumin",
    reason: "describing",
    ...overrides,
  };
}

/** Two stores near 45431, for the Settings page's store search. */
export const riverside: Store = {
  location_id: "01400765",
  name: "Kroger - Kroger Riverside",
  address: "601 Woodman Dr, Dayton, OH 45431",
  chain: "KROGER",
};

export const beavercreek: Store = {
  location_id: "01400811",
  name: "Kroger Marketplace - Beavercreek",
  address: "3165 Dayton Xenia Rd, Beavercreek, OH 45434",
  chain: "KROGER",
};

/** The labels the Settings page lists: one on many meals, one on a single meal. */
export const labelUsages: LabelUsage[] = [
  { id: 1, name: "Dad", meals: 12 },
  { id: 2, name: "Kids", meals: 1 },
];

export function foodChoice(overrides: Partial<FoodChoice> = {}): FoodChoice {
  return {
    fdc_id: 1,
    description: "Flour, wheat",
    category: "Cereal Grains",
    per_100g: { kcal: 364, protein_g: 10, fat_g: 1, carbs_g: 76, sodium_mg: 2 },
    ...overrides,
  };
}
