/**
 * The Recipes page's search as data: tags, ingredients, an on-sale flag and at
 * most one piece of text, with a meal and a time limit beside them. The page
 * shows the first four as tokens in the search box and the meal and time as
 * filter pills under it, and keeps them all in the URL, so a search can be
 * bookmarked and survives a reload.
 */

import type { IngredientName, Meal, RecipeFilters, RecipeSort, SearchInput } from "./api";

export interface Search {
  text: string;
  tags: string[];
  ingredients: IngredientName[];
  onSale: boolean;
  /** A slot of the Planner. A filter rather than a token: the page shows it as a chip. */
  meal: Meal | null;
  /** Prep plus cook, at most this many minutes. A filter, like `meal`. */
  maxMinutes: number | null;
}

export const EMPTY_SEARCH: Search = {
  text: "",
  tags: [],
  ingredients: [],
  onSale: false,
  meal: null,
  maxMinutes: null,
};

/** The time filter the "30 min or less" chip sets. */
export const QUICK_MINUTES = 30;

/** A day: the longest time the server takes as a filter. */
const MOST_MINUTES = 1440;

const MEALS: readonly Meal[] = ["breakfast", "lunch", "dinner", "snack"];

export type Token =
  | { kind: "tag"; name: string }
  | { kind: "ingredient"; key: string; name: string }
  | { kind: "sale" }
  | { kind: "text"; text: string };

const DEFAULT_SORT: RecipeSort = "title";
const SORTS: readonly RecipeSort[] = ["title", "newest", "cooked", "sale"];

/** The search's parts in the order the box shows them: tags, ingredients, on sale, text. */
export function tokensOf(s: Search): Token[] {
  const tokens: Token[] = [
    ...s.tags.map((name): Token => ({ kind: "tag", name })),
    ...s.ingredients.map((i): Token => ({ kind: "ingredient", key: i.key, name: i.name })),
  ];
  if (s.onSale) tokens.push({ kind: "sale" });
  if (s.text) tokens.push({ kind: "text", text: s.text });
  return tokens;
}

export function without(s: Search, t: Token): Search {
  switch (t.kind) {
    case "tag":
      return { ...s, tags: s.tags.filter((name) => name !== t.name) };
    case "ingredient":
      return { ...s, ingredients: s.ingredients.filter((i) => i.key !== t.key) };
    case "sale":
      return { ...s, onSale: false };
    case "text":
      return { ...s, text: "" };
  }
}

/**
 * The search with every token gone. The meal and time are filters with pills
 * of their own, outside the box, so emptying the box leaves them on.
 */
export function cleared(s: Search): Search {
  return { ...EMPTY_SEARCH, meal: s.meal, maxMinutes: s.maxMinutes };
}

export function isEmpty(s: Search): boolean {
  return tokensOf(s).length === 0 && s.meal === null && s.maxMinutes === null;
}

/** A search in one line, the way recent searches list it. */
export function describe(s: Search): string {
  return tokensOf(s)
    .map((t) => {
      switch (t.kind) {
        case "tag":
          return t.name;
        case "ingredient":
          return `🥕 ${t.name}`;
        case "sale":
          return "on sale";
        case "text":
          return `“${t.text}”`;
      }
    })
    .join(" · ");
}

/**
 * Reads a search from the URL. An old bookmark's `q` and `tag` land as a text
 * token and tags. The URL carries only an ingredient's key, so its name is the
 * key spelled with spaces until the facets supply the real one.
 */
export function searchFromParams(p: URLSearchParams): Search {
  const meal = p.get("meal");
  const time = p.get("time") ?? "";
  const minutes = Number(time);
  return {
    text: p.get("q") ?? "",
    tags: p.getAll("tag"),
    ingredients: p.getAll("ing").map((key) => ({ key, name: key.replaceAll("-", " ") })),
    onSale: p.get("sale") === "1",
    meal: MEALS.find((each) => each === meal) ?? null,
    // A time the server would refuse is no filter at all, so a hand-edited
    // link still lists recipes rather than failing the page.
    maxMinutes: /^\d+$/.test(time) && minutes > 0 && minutes <= MOST_MINUTES ? minutes : null,
  };
}

export function sortFromParams(p: URLSearchParams): RecipeSort {
  const sort = p.get("sort");
  return SORTS.find((each) => each === sort) ?? DEFAULT_SORT;
}

/** Writes the search and sort into `p`, leaving out whatever is at its default. */
export function writeParams(s: Search, sort: RecipeSort, p: URLSearchParams): URLSearchParams {
  for (const key of ["q", "tag", "ing", "sale", "meal", "time", "sort"]) p.delete(key);
  if (s.text) p.set("q", s.text);
  for (const name of s.tags) p.append("tag", name);
  for (const { key } of s.ingredients) p.append("ing", key);
  if (s.onSale) p.set("sale", "1");
  if (s.meal) p.set("meal", s.meal);
  if (s.maxMinutes) p.set("time", String(s.maxMinutes));
  if (sort !== DEFAULT_SORT) p.set("sort", sort);
  return p;
}

/**
 * The filters to ask the server for. The text token wins; without one, the
 * draft still being typed filters the list live.
 */
export function toFilters(s: Search, draft = ""): RecipeFilters {
  return {
    q: s.text || draft.trim(),
    tags: s.tags,
    ingredients: s.ingredients.map((i) => i.key),
    onSale: s.onSale,
    meal: s.meal ?? undefined,
    maxMinutes: s.maxMinutes ?? undefined,
  };
}

export function toInput(s: Search): SearchInput {
  return {
    text: s.text,
    tags: s.tags,
    ingredients: s.ingredients.map((i) => i.key),
    on_sale: s.onSale,
  };
}
