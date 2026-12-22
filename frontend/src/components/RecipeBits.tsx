import { Dialog, cn } from "@rudehn/ui";
import { useCallback, useRef, useState } from "react";

import { api, imageUrl, type RecipeSummary } from "../api";
import { descriptionParagraphs } from "../description";
import { EMPTY_SEARCH, toFilters, type Search } from "../recipeSearch";
import { useAppliedSearch } from "../useAppliedSearch";
import { dialogPresence, type DialogPresence } from "../useDialogData";
import { errorMessage, useLoad } from "../useLoad";
import { RecipeSearchBox } from "./RecipeSearchBox";
import { PICKER_LIST, PICKER_NOTE, PICKER_SEARCH } from "./pickerStyles";

/** How many matches the picker shows before asking for a narrower search. */
const PICKER_LIMIT = 20;

/** A description as the paragraphs it was written in. See description.ts. */
export function DescriptionParagraphs({ text, className }: { text: string; className?: string }) {
  return (
    <>
      {descriptionParagraphs(text).map((paragraph, i) => (
        <p key={i} className={className}>
          {paragraph}
        </p>
      ))}
    </>
  );
}

/**
 * A recipe's photo, or a placeholder where it has none. The caller sizes it;
 * either way it fills that box, the photo cropped rather than squashed.
 *
 * With `capToFile` the photo is never wider or taller than the file it was
 * saved as, centred in its box: a small photo stretched edge to edge is a
 * blur. That size is the file's, read once it loads, so it is no design value.
 *
 * `decorative` is for a photo beside its recipe's linked title, which has
 * already said the name.
 */
export function RecipePhoto({
  recipe,
  className,
  capToFile = false,
  decorative = false,
}: {
  recipe: Pick<RecipeSummary, "image_filename" | "title">;
  className?: string;
  capToFile?: boolean;
  decorative?: boolean;
}) {
  const [fileSize, setFileSize] = useState<{ maxWidth?: number; maxHeight?: number }>();
  const url = imageUrl(recipe.image_filename);
  if (url) {
    return (
      <img
        className={cn("block w-full bg-muted object-cover", capToFile && "mx-auto", className)}
        style={capToFile ? fileSize : undefined}
        onLoad={
          capToFile
            ? ({ currentTarget: { naturalWidth, naturalHeight } }) =>
                setFileSize({
                  maxWidth: naturalWidth || undefined,
                  maxHeight: naturalHeight || undefined,
                })
            : undefined
        }
        src={url}
        alt={decorative ? "" : recipe.title}
      />
    );
  }
  // An illustration standing in for a photo, not text: decorative, and sized
  // to the box rather than to the type scale.
  return (
    <div
      className={cn("grid w-full place-items-center bg-muted text-4xl select-none", className)}
      aria-hidden="true"
    >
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
      className={cn(
        // The picker holds its height while its matches narrow, rather than
        // shrinking under the search's suggestions, which it would cut short,
        // and jumping about the screen with every letter typed. Its body fills
        // what the title leaves, so the suggestions have that room to drop into.
        "h-[min(76vh,640px)] *:data-[slot=dialog-body]:flex-1",
      )}
      {...dialogPresence({ open, onOpenChangeComplete })}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      initialFocus={searchBox}
    >
      <div className={PICKER_SEARCH}>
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
      <div className={PICKER_LIST}>
        {pickError && <p className={PICKER_NOTE}>{pickError}</p>}
        {found.map((r) => (
          <button
            key={r.id}
            type="button"
            className={cn(
              "flex w-full cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-left",
              "text-foreground outline-ring hover:bg-accent focus-visible:outline-2",
            )}
            onClick={() => onPick(r)}
          >
            <RecipePhoto
              recipe={r}
              decorative
              className="h-10 w-13 shrink-0 rounded-sm text-base"
            />
            <span className="min-w-0 break-words">{r.title}</span>
          </button>
        ))}
        {found.length === 0 && (
          <p className={PICKER_NOTE}>
            {error ? `Could not load your recipes. ${error}` : "No recipes found."}
          </p>
        )}
        {hidden > 0 && (
          <p className={PICKER_NOTE}>
            {hidden} more {hidden === 1 ? "match" : "matches"} - keep typing to narrow.
          </p>
        )}
      </div>
    </Dialog>
  );
}
