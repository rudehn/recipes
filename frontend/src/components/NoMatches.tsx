import { Button, EmptyState } from "@rudehn/ui";
import { SearchX } from "lucide-react";
import { useCallback } from "react";

import { api } from "../api";
import { resultCount } from "../recipeCards";
import { EMPTY_SEARCH, describe, toFilters, tokensOf, without } from "../recipeSearch";
import type { Search, Token } from "../recipeSearch";
import { useLoad } from "../useLoad";

/** A token as the way out names it: bare, without the box's glyph or quotes. */
function label(t: Token): string {
  switch (t.kind) {
    case "tag":
    case "ingredient":
      return t.name;
    case "sale":
      return "on sale";
    case "text":
      return t.text;
  }
}

/**
 * Where in the box the first token is that, taken out, brings recipes back,
 * and how many. Every token is tried at once and the box's order decides
 * between those that help, so the offer does not depend on which answer
 * lands first. A count that cannot be had is a removal that cannot be
 * promised.
 */
async function firstRemoval(search: Search): Promise<{ at: number; count: number } | null> {
  const counts = await Promise.all(
    tokensOf(search).map((token) =>
      api.listRecipes({ ...toFilters(without(search, token)), per_page: 1 }).then(
        (found) => found.total,
        () => 0,
      ),
    ),
  );
  const at = counts.findIndex((count) => count > 0);
  return at < 0 ? null : { at, count: counts[at] };
}

/**
 * What was searched for, in a sentence: "No dinners match on sale · “zuppa”."
 * The meal names what is counted, as the count above the list does; with
 * nothing else asked, it is the whole story.
 */
function sentence(search: Search): string {
  const asked = [
    describe(search),
    search.maxMinutes !== null ? `${search.maxMinutes} min or less` : "",
  ].filter(Boolean);
  if (asked.length === 0 && search.meal) return `No recipes are marked for ${search.meal}.`;
  const what = resultCount(0, search.meal).replace(/^0 /, "");
  return `No ${what} match ${asked.join(" · ")}.`;
}

/**
 * A way out of No matches. Its words can be a whole tag or typed phrase, so
 * on a phone it wraps inside the screen rather than running off both sides.
 */
const WAY_OUT = "h-auto min-h-(--control-height) max-w-full py-2 text-center whitespace-normal wrap-anywhere";

/**
 * What the Recipes page says when a search matches nothing: the search, named
 * the way the box names it, and the one token to drop to get recipes back.
 * When no single token would, it offers to clear the lot. The meal and time
 * filters each have their own way out beside it.
 */
export function NoMatches({
  search,
  onChange,
}: {
  search: Search;
  onChange: (search: Search) => void;
}) {
  const filtersKey = JSON.stringify(toFilters(search));
  const { data } = useLoad(
    // Asked again only when what is searched for changes, not when an
    // ingredient's name arrives: the removal is kept by its place in the box,
    // so it is named from the search as it is now.
    useCallback(
      async () => ({ key: filtersKey, removal: await firstRemoval(search) }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [filtersKey],
    ),
  );
  // Until the answer for this search arrives, the last one is about another
  // search, and its place in the box and its count would be wrong here.
  const answered = data?.key === filtersKey;
  const removal = answered ? data.removal : null;
  const tokens = tokensOf(search);
  const token = removal ? tokens[removal.at] : undefined;

  return (
    <EmptyState
      icon={<SearchX aria-hidden="true" />}
      title="No matches"
      description={sentence(search)}
      actions={
        <>
          {answered &&
            tokens.length > 0 &&
            (removal && token ? (
              <Button
                variant="outline"
                className={WAY_OUT}
                onClick={() => onChange(without(search, token))}
              >
                Remove “{label(token)}” to see {removal.count}
              </Button>
            ) : (
              <Button variant="outline" className={WAY_OUT} onClick={() => onChange(EMPTY_SEARCH)}>
                Clear the search
              </Button>
            ))}
          {search.meal && (
            <Button variant="outline" onClick={() => onChange({ ...search, meal: null })}>
              Any meal
            </Button>
          )}
          {search.maxMinutes !== null && (
            <Button variant="outline" onClick={() => onChange({ ...search, maxMinutes: null })}>
              Any time
            </Button>
          )}
        </>
      }
    />
  );
}
