import { Combobox, Highlight } from "@rudehn/ui";
import type { ComboboxGroup } from "@rudehn/ui";
import { X } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, Ref } from "react";

import { api } from "../api";
import type { RecentSearch, SearchSuggestions } from "../api";
import { EMPTY_SEARCH, describe, toFilters, tokensOf, without } from "../recipeSearch";
import type { Search, Token } from "../recipeSearch";
import { useDebounced } from "../useDebounced";

/** One row of the dropdown, whatever group it is in. */
type Option =
  | { kind: "recent"; search: Search; signature: string }
  | { kind: "ingredient"; key: string; name: string; count: number }
  | { kind: "tag"; name: string; count: number }
  | { kind: "recipe"; id: number; title: string }
  | { kind: "text" };

/**
 * What the Combobox holds: the search's tokens are its picks, shown as chips,
 * and the dropdown's rows are its items. Picking a row never keeps the row as
 * a chip; it says what to do to the search, which the tokens then show.
 */
type Entry = { kind: "token"; token: Token } | { kind: "option"; option: Option };

const EMPTY_NOTE = "Nothing yet. Searches you open a recipe from show up here.";

function searchOf(recent: RecentSearch): Search {
  return {
    text: recent.text,
    tags: recent.tags,
    ingredients: recent.ingredients,
    onSale: recent.on_sale,
    // A recent search remembers only what the box holds, not the meal and time.
    meal: null,
    maxMinutes: null,
  };
}

function tokenLabel(t: Token): string {
  switch (t.kind) {
    case "tag":
    case "ingredient":
      return t.name;
    case "sale":
      return "on sale";
    case "text":
      return `“${t.text}”`;
  }
}

function tokenKey(t: Token): string {
  // An ingredient by its key: its name can arrive late, and two ingredients
  // can share one.
  return t.kind === "ingredient" ? `token:ingredient:${t.key}` : `token:${t.kind}:${tokenLabel(t)}`;
}

function optionKey(o: Option): string {
  switch (o.kind) {
    case "recent":
      return `option:recent:${o.signature}`;
    case "ingredient":
      return `option:ingredient:${o.key}`;
    case "tag":
      return `option:tag:${o.name}`;
    case "recipe":
      return `option:recipe:${o.id}`;
    case "text":
      return "option:text";
  }
}

function entryKey(e: Entry): string {
  return e.kind === "token" ? tokenKey(e.token) : optionKey(e.option);
}

/**
 * A token's text names its chip's remove button. A row's text names its group
 * as well, and the Combobox picks a row whose text is exactly what Enter was
 * pressed on: no typing is ever "Tag chinese", so Enter always makes the text
 * token, as the typing reads.
 */
function entryText(e: Entry): string {
  if (e.kind === "token") return tokenLabel(e.token);
  const o = e.option;
  switch (o.kind) {
    case "recent":
      return `Recent search ${describe(o.search)}`;
    case "ingredient":
      return `Ingredient ${o.name}`;
    case "tag":
      return `Tag ${o.name}`;
    case "recipe":
      return `Recipe ${o.title}`;
    case "text":
      return "Search for the typing";
  }
}

function recipeCount(count: number): string {
  return `${count} ${count === 1 ? "recipe" : "recipes"}`;
}

/** One glyph width for every row, so the names in a group start in one column. */
function Glyph({ children }: { children: string }) {
  return (
    <span aria-hidden="true" className="w-5 shrink-0 text-center text-muted-foreground">
      {children}
    </span>
  );
}

/**
 * The Recipes page's search field: tokens and the typing in one box, with a
 * dropdown that offers recent searches to an empty box and grouped suggestions
 * to a typed one.
 *
 * The design system's Combobox draws it: the tokens are its chips, the arrow
 * keys move through the rows, and a row is only taken when moved to or tapped.
 * Enter with nothing moved to turns the typing into the search's text token,
 * so the box is free for the next word. The page owns the search and the
 * draft, since it filters the grid by both.
 */
export function RecipeSearchBox({
  search,
  onChange,
  draft,
  onDraft,
  onChooseRecipe,
  inputRef,
  quietFocus: quietFirstFocus,
  placeholder = "Search by name or ingredient",
}: {
  search: Search;
  onChange: (search: Search) => void;
  /** What is typed and not yet a token. */
  draft: string;
  onDraft: (text: string) => void;
  /** A recipe chosen from the suggestions, for the page to open, plan or pick. */
  onChooseRecipe: (id: number) => void;
  /** The box's own field, for a dialog opened to search to give its first focus to. */
  inputRef?: Ref<HTMLInputElement>;
  /**
   * The box's first focus is given, not the reader's doing, as a dialog
   * opened to search gives it.
   */
  quietFocus?: boolean;
  /** What an empty box says, shorter where the box is narrow. */
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [recents, setRecents] = useState<RecentSearch[] | null>(null);
  const [suggested, setSuggested] = useState<{ text: string; found: SearchSuggestions } | null>(
    null,
  );
  const input = useRef<HTMLInputElement>(null);
  // The row the arrow keys are on, for Delete to forget.
  const highlighted = useRef<Entry | null>(null);
  useImperativeHandle(inputRef, () => input.current!, []);
  // A focus given by a dialog was not the reader's doing: the box waits for
  // them to type or click before it offers anything over what is below it,
  // and an Escape straight away is still the dialog's. Until then any focus
  // is quiet, since development StrictMode gives the field its focus twice.
  const quietFocus = useRef(quietFirstFocus ?? false);

  const typed = draft.trim();
  const settled = useDebounced(typed);
  const tokens = tokensOf(search);
  const filtersKey = JSON.stringify(toFilters(search));
  const showingRecents = open && typed === "";

  // Asked for when the empty box gains focus rather than on mount, so the
  // page does not pay for them until someone looks.
  useEffect(() => {
    if (!showingRecents) return;
    let current = true;
    api
      .recentSearches()
      .then((found) => current && setRecents(found))
      .catch(() => current && setRecents(null));
    return () => {
      current = false;
    };
  }, [showingRecents]);

  // What the typing could add, given the tokens already in the box. The draft
  // is left out of the filters: it is what is being completed.
  useEffect(() => {
    if (settled === "") return;
    let current = true;
    api
      .suggestRecipes(settled, toFilters(search))
      .then((found) => current && setSuggested({ text: settled, found }))
      .catch(() => current && setSuggested(null));
    return () => {
      current = false;
    };
    // `search` is read through its key: a new object with the same contents
    // must not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, filtersKey]);

  const option = (o: Option): Entry => ({ kind: "option", option: o });
  const groups: ComboboxGroup<Entry>[] = [];
  if (typed === "") {
    if (recents && recents.length > 0) {
      groups.push({
        label: "Recent searches",
        items: recents.map((r) =>
          option({ kind: "recent", search: searchOf(r), signature: r.signature }),
        ),
      });
    }
  } else {
    // Recipes first, then tags, then ingredients: a search is for a dish more
    // often than for what goes in one. The results list ranks the same way.
    const found = suggested?.found;
    if (found && found.recipes.length > 0) {
      groups.push({
        label: "Recipe",
        items: found.recipes.map((r) => option({ kind: "recipe", id: r.id, title: r.title })),
      });
    }
    if (found && found.tags.length > 0) {
      groups.push({ label: "Tag", items: found.tags.map((t) => option({ kind: "tag", ...t })) });
    }
    if (found && found.ingredients.length > 0) {
      groups.push({
        label: "Ingredient",
        items: found.ingredients.map((i) => option({ kind: "ingredient", ...i })),
      });
    }
    // A group of its own with no label, so it is never read as an ingredient.
    groups.push({ label: "", items: [option({ kind: "text" })] });
  }

  /** Something was chosen: the typing is spent and the dropdown put away. */
  function finish() {
    onDraft("");
    setOpen(false);
    input.current?.focus();
  }

  function takeText(text: string) {
    if (text === "") return;
    onChange({ ...search, text });
    finish();
  }

  function choose(option: Option) {
    switch (option.kind) {
      case "recent":
        // The meal and time chips sit outside the box, so a recent search leaves them be.
        onChange({ ...option.search, meal: search.meal, maxMinutes: search.maxMinutes });
        break;
      case "ingredient":
        if (!search.ingredients.some((i) => i.key === option.key)) {
          onChange({
            ...search,
            ingredients: [...search.ingredients, { key: option.key, name: option.name }],
          });
        }
        break;
      case "tag":
        if (!search.tags.includes(option.name)) {
          onChange({ ...search, tags: [...search.tags, option.name] });
        }
        break;
      case "recipe":
        onChooseRecipe(option.id);
        break;
      case "text":
        takeText(typed);
        return;
    }
    finish();
  }

  /** A row picked adds an entry; a chip's button, or Backspace, drops one. */
  function handleValueChange(next: Entry[]) {
    const picked = next.find((e) => e.kind === "option");
    if (picked?.kind === "option") {
      choose(picked.option);
      return;
    }
    const kept = new Set(next.map(entryKey));
    const dropped = tokens.filter((t) => !kept.has(tokenKey(t)));
    if (dropped.length > 0) onChange(dropped.reduce(without, search));
  }

  function forget(signature: string) {
    const before = recents;
    setRecents((all) => all && all.filter((r) => r.signature !== signature));
    api.forgetSearch(signature).catch(() => setRecents(before));
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    // The keyboard's way to the visible x: forgets the recent search moved to.
    const row = highlighted.current;
    if (e.key !== "Delete" || row?.kind !== "option" || row.option.kind !== "recent") return;
    e.preventDefault();
    forget(row.option.signature);
  }

  function renderItem(entry: Entry): ReactNode {
    if (entry.kind === "token") return null;
    const o = entry.option;
    const text = suggested?.text ?? typed;
    // As wide as the field, then held to the row: the row sizes its content
    // to fit, so this is how a count or the forget button reaches its end.
    const row = "flex w-(--anchor-width) max-w-full items-center gap-2";
    const count = (n: number) => (
      <span className="ml-auto shrink-0 text-xs text-muted-foreground">{recipeCount(n)}</span>
    );
    switch (o.kind) {
      case "recent":
        return (
          <span className={row}>
            <Glyph>↺</Glyph>
            <span className="min-w-0 truncate">{describe(o.search)}</span>
            <button
              type="button"
              aria-label={`Forget ${describe(o.search)}`}
              tabIndex={-1}
              className="ml-auto inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-secondary hover:text-foreground phone:size-11 phone:-my-2.5"
              onClick={(e) => {
                // The row's own click would take the search it forgets.
                e.stopPropagation();
                forget(o.signature);
              }}
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </span>
        );
      case "ingredient":
        return (
          <span className={row}>
            <Glyph>🥕</Glyph>
            <span className="min-w-0 truncate"><Highlight text={o.name} query={text} /></span>
            {count(o.count)}
          </span>
        );
      case "tag":
        return (
          <span className={row}>
            <Glyph>#</Glyph>
            <span className="min-w-0 truncate"><Highlight text={o.name} query={text} /></span>
            {count(o.count)}
          </span>
        );
      case "recipe":
        return <Highlight text={o.title} query={text} />;
      case "text":
        // The row Enter also takes, so it reads quieter than the suggestions.
        return <span className="text-muted-foreground">Search for “{typed}”</span>;
    }
  }

  return (
    <Combobox<Entry>
      ref={input}
      multiple
      aria-label="Search recipes"
      placeholder={placeholder}
      items={groups}
      // The server has already matched the typing.
      filter={null}
      value={tokens.map((token) => ({ kind: "token", token }))}
      onValueChange={handleValueChange}
      itemToString={entryText}
      itemKey={entryKey}
      renderItem={renderItem}
      chipLabel={(e) =>
        e.kind === "token" && (
          <span className="min-w-0 truncate" title={tokenLabel(e.token)}>
            {e.token.kind === "ingredient" ? `🥕 ${e.token.name}` : tokenLabel(e.token)}
          </span>
        )
      }
      inputValue={draft}
      onInputValueChange={(text) => {
        // Base UI empties a multiple combobox's typing whenever its list
        // closes, so the next open starts fresh. Here the typing is half the
        // search, filtering the page as it is typed, so it stays until it is
        // erased or taken: an emptying the field does not show yet is a close.
        if (text === "" && input.current?.value !== "") return;
        if (text !== "") quietFocus.current = false;
        onDraft(text);
      }}
      open={open}
      onOpenChange={(next) => setOpen(next && !quietFocus.current)}
      onItemHighlighted={(entry) => {
        highlighted.current = entry;
      }}
      onCreate={takeText}
      emptyMessage={typed === "" && recents?.length === 0 ? EMPTY_NOTE : null}
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="search"
      onKeyDown={handleKeyDown}
      onFocus={() => {
        if (!quietFocus.current) setOpen(true);
      }}
      onClick={() => {
        quietFocus.current = false;
        setOpen(true);
      }}
      // The typing wraps by its least width rather than by the width a text
      // field picks for itself, so Clear stays on its line. A token is no
      // wider than the box, so a long one is cut short; on a phone its x
      // reaches 6px past itself to a 32px target rather than making the token
      // taller, so the field stays a field's height.
      className={[
        "min-w-0 [&_input]:basis-30 [&_span:has(>button)]:max-w-full",
        "phone:[&_span>button]:relative phone:[&_span>button]:after:absolute",
        "phone:[&_span>button]:after:-inset-1.5",
      ].join(" ")}
      end={
        (tokens.length > 0 || draft !== "") && (
          <button
            type="button"
            className="ml-auto h-6 shrink-0 cursor-pointer rounded-sm px-1.5 text-xs text-muted-foreground hover:text-foreground phone:-my-2.5 phone:min-h-11 phone:min-w-11"
            onClick={() => {
              onChange(EMPTY_SEARCH);
              onDraft("");
              input.current?.focus();
            }}
          >
            Clear
          </button>
        )
      }
    />
  );
}
