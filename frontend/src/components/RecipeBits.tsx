import { Badge, Dialog } from "@rudehn/ui";
import { Clock } from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { api, imageUrl, type RecipeSummary } from "../api";
import { chipsThatFit } from "../chipFit";
import { descriptionParagraphs } from "../description";
import { EMPTY_SEARCH, toFilters, type Search } from "../recipeSearch";
import { useAppliedSearch } from "../useAppliedSearch";
import { dialogPresence, type DialogPresence } from "../useDialogData";
import { errorMessage, useLoad } from "../useLoad";
import { RecipeSearchBox } from "./RecipeSearchBox";

/** How many matches the picker shows before asking for a narrower search. */
const PICKER_LIMIT = 20;

/** A description as the paragraphs it was written in. See description.ts. */
export function DescriptionParagraphs({ text }: { text: string }) {
  return (
    <>
      {descriptionParagraphs(text).map((paragraph, i) => (
        <p key={i}>{paragraph}</p>
      ))}
    </>
  );
}

export function TimeChips({
  recipe,
}: {
  recipe: Pick<RecipeSummary, "prep_minutes" | "cook_minutes" | "servings">;
}) {
  const total = (recipe.prep_minutes ?? 0) + (recipe.cook_minutes ?? 0);
  return (
    <div className="chips">
      {total > 0 && (
        <Badge variant="info" icon={<Clock aria-hidden="true" />}>
          {total} min
        </Badge>
      )}
      {recipe.servings != null && <Badge>Serves {recipe.servings}</Badge>}
    </div>
  );
}

/** How many of a recipe's tags a card names before counting the rest. */
const CARD_TAGS = 3;

/**
 * A recipe's tags on its card: the first few by name and a count of the rest,
 * so a recipe tagged a dozen ways is still a card and not a tag cloud. The
 * count names what it stands for on hover. Nothing at all for an untagged
 * recipe, rather than an empty row holding space open.
 *
 * Always one line. A chip that would wrap is given up to the count instead
 * (see chipFit), which takes measuring: every candidate chip and the count
 * stay rendered, the ones not shown laid out out of sight as "spare", so the
 * row can be measured again whenever the card's width changes.
 */
export function TagChips({ tags }: { tags: readonly string[] }) {
  const row = useRef<HTMLDivElement>(null);
  const candidates = tags.slice(0, CARD_TAGS);
  const [kept, setKept] = useState(candidates.length);

  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const measure = () => {
      const chips = [...el.children] as HTMLElement[];
      setKept(
        chipsThatFit({
          // A tag already cut short reports its cut width; its name's
          // scrollWidth says how much more it wants.
          widths: chips.slice(0, -1).map((chip) => {
            const name = chip.firstElementChild as HTMLElement | null;
            return chip.offsetWidth + (name ? name.scrollWidth - name.clientWidth : 0);
          }),
          total: tags.length,
          plus: chips[chips.length - 1].offsetWidth,
          gap: parseFloat(getComputedStyle(el).columnGap) || 0,
          room: el.clientWidth,
        }),
      );
    };
    measure();
    // Absent under jsdom, which lays nothing out to measure anyway.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [tags]);

  if (tags.length === 0) return null;
  const counted = tags.length - kept;
  return (
    <div className="card-tags" ref={row}>
      {/* Tags are not a status, so no check: green only sets them apart
          from the facts. The name is a span of its own because a flex
          box draws no ellipsis on its bare text. */}
      {candidates.map((tag, i) => (
        <Badge key={tag} variant="success" icon={false} className={i < kept ? undefined : "spare"}>
          <span className="card-tag-name">{tag}</span>
        </Badge>
      ))}
      <Badge
        variant="success"
        icon={false}
        className={counted > 0 ? undefined : "spare"}
        title={counted > 0 ? tags.slice(kept).join(", ") : undefined}
      >
        +{Math.max(counted, 1)}
      </Badge>
    </div>
  );
}

export function RecipePhoto({
  recipe,
  className = "photo",
}: {
  recipe: Pick<RecipeSummary, "image_filename" | "title">;
  className?: string;
}) {
  const url = imageUrl(recipe.image_filename);
  if (url) return <img className={className} src={url} alt={recipe.title} />;
  return (
    <div className="photo-placeholder" aria-hidden>
      🍽️
    </div>
  );
}

/**
 * The "+ Add" picker: the Recipes page's search box over the first matches.
 * The typing searches before it is entered, as it does there, and a recipe
 * chosen from the box's own suggestions is the one picked.
 */
export function RecipePickerModal({
  title,
  onPick,
  onClose,
  open = true,
  onOpenChangeComplete,
}: DialogPresence & {
  title: string;
  onPick: (recipe: RecipeSummary) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState<Search>(EMPTY_SEARCH);
  const [draft, setDraft] = useState("");
  const applied = useAppliedSearch(search, draft);
  // A modal paging through recipes would be a worse way to find one than
  // typing, so it shows the first screenful of matches and asks for more
  // letters instead of a page number.
  const { data: matches, error } = useLoad(
    useCallback(
      () => api.listRecipes({ ...toFilters(applied), per_page: PICKER_LIMIT }),
      [applied],
    ),
  );
  const [pickError, setPickError] = useState<string | null>(null);

  const found = matches?.items ?? [];
  const hidden = (matches?.total ?? 0) - found.length;

  /** A suggested recipe is usually among the matches; otherwise it is asked for. */
  async function pickById(id: number) {
    setPickError(null);
    const listed = found.find((r) => r.id === id);
    if (listed) return onPick(listed);
    try {
      onPick(await api.getRecipe(id));
    } catch (cause) {
      setPickError(errorMessage(cause, "Could not load that recipe."));
    }
  }

  const searchBox = useRef<HTMLInputElement>(null);

  // Escape, the focus trap and the focus restore belong to the Dialog.
  return (
    <Dialog
      title={title}
      className="recipe-picker-dialog"
      {...dialogPresence({ open, onOpenChangeComplete })}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      initialFocus={searchBox}
    >
      <div className="modal-search bg-popover">
        <RecipeSearchBox
          inputRef={searchBox}
          quietFocus
          search={search}
          onChange={setSearch}
          draft={draft}
          onDraft={setDraft}
          onChooseRecipe={pickById}
        />
      </div>
      <div className="modal-list">
        {pickError && <p className="modal-note">{pickError}</p>}
        {found.map((r) => (
          <button key={r.id} className="modal-recipe" onClick={() => onPick(r)}>
            {r.image_filename ? (
              <img src={imageUrl(r.image_filename)!} alt="" />
            ) : (
              <span className="thumb-placeholder">🍽️</span>
            )}
            <span>{r.title}</span>
          </button>
        ))}
        {found.length === 0 && (
          <p className="modal-note">
            {error ? `Could not load your recipes. ${error}` : "No recipes found."}
          </p>
        )}
        {hidden > 0 && (
          <p className="modal-note">
            {hidden} more {hidden === 1 ? "match" : "matches"} - keep typing to narrow.
          </p>
        )}
      </div>
    </Dialog>
  );
}
