/**
 * The box above a new recipe's form that fills it in: from a link, from pasted
 * text, or, for a draft picked out of search, a note saying where it came from.
 */

import {
  Alert,
  Button,
  Input,
  Textarea,
  TextLink,
  ToggleGroup,
  type ToggleGroupOption,
} from "@rudehn/ui";
import { useState } from "react";
import { Link } from "react-router-dom";

import { api, type RecipeDraft, type RecipePart } from "../../api";

export type ImportMode = "link" | "text";

/** The import the Add recipe menu asked for, if it asked: `?import=link` or `?import=text`. */
// Read with the page's own location, so it lives beside the mode it names.
// eslint-disable-next-line react-refresh/only-export-components
export function askedImport(search: string): ImportMode | null {
  const asked = new URLSearchParams(search).get("import");
  return asked === "link" || asked === "text" ? asked : null;
}

const IMPORT_MODES: ToggleGroupOption<ImportMode>[] = [
  { value: "link", label: "From a link" },
  { value: "text", label: "From text" },
];

const MISSING_WORDS: Record<RecipePart, string> = {
  title: "a title",
  ingredients: "an ingredients list",
  instructions: "any steps",
};

/** "Couldn't find a title or an ingredients list - add them below." */
function missingNotice(parts: readonly RecipePart[]): string {
  const words = parts.map((part) => MISSING_WORDS[part]);
  const list =
    words.length > 1 ? `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}` : words[0];
  const fill = parts.length === 1 && parts[0] === "title" ? "add one below" : "add them below";
  return `Couldn't find ${list} - ${fill}.`;
}

/** The form's width, with a gap below it. */
const BOX =
  "mb-6 flex max-w-(--legacy-width-prose) flex-col gap-2 rounded-lg border border-dashed " +
  "border-input bg-card px-5 py-4";

const HINT = "text-sm text-muted-foreground";

/**
 * The draft is of a page already saved. Said with a way to the saved one, and
 * no more than said: a second copy to change is a reasonable thing to want, so
 * the form below stays exactly as usable as it was.
 */
function AlreadySaved({ recipeId }: { recipeId: number }) {
  return (
    <Alert role="status" className="max-w-none">
      Already in your box. <Link to={`/recipes/${recipeId}`}>Open the saved recipe</Link>, or
      save a second copy below.
    </Alert>
  );
}

/** The box shown for a draft picked from search, instead of the import choices. */
export function PrefilledNote({
  draft,
  savedRecipeId,
}: {
  draft: RecipeDraft;
  savedRecipeId: number | null;
}) {
  return (
    <div className={BOX}>
      <span className={HINT}>
        Prefilled from{" "}
        {draft.source_url ? (
          <TextLink href={draft.source_url} target="_blank" rel="noreferrer noopener">
            {draft.source_label}
          </TextLink>
        ) : (
          "a search result"
        )}
        . Edit anything you like, then save it to your recipe box.
      </span>
      {savedRecipeId !== null && <AlreadySaved recipeId={savedRecipeId} />}
    </div>
  );
}

export function ImportBox({
  asked,
  savedRecipeId,
  stillMissing,
  onDraft,
}: {
  /** The import the page was opened for, or null. It sets where the box starts and what is focused. */
  asked: ImportMode | null;
  /** The recipe already saved from the page the current draft came from. */
  savedRecipeId: number | null;
  /** What the last text read did not seem to have, and the form still lacks. */
  stillMissing: readonly RecipePart[];
  /** A draft was read, from `from`, with the parts it did not seem to have. */
  onDraft: (draft: RecipeDraft, from: ImportMode, missing: RecipePart[]) => void;
}) {
  const [mode, setMode] = useState<ImportMode>(asked ?? "link");
  const [url, setUrl] = useState("");
  // Kept after reading, so the text can be put right and read again.
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function switchMode(next: ImportMode) {
    setMode(next);
    // The reason one way failed says nothing about the other.
    setError(null);
  }

  async function importLink() {
    if (!url.trim()) return;
    setBusy(true);
    setError(null);
    try {
      onDraft(await api.importRecipe(url.trim()), "link", []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  async function readText() {
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const draft = await api.importRecipeText(text);
      onDraft(draft, "text", draft.missing);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that text.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={BOX}>
      {/* Hugs its options; on a phone it fills the row and they share it equally. */}
      <ToggleGroup
        className="self-start phone:self-stretch phone:*:flex-1"
        label="Import a recipe"
        options={IMPORT_MODES}
        value={mode}
        onValueChange={switchMode}
      />
      {mode === "link" ? (
        <>
          {/* The URL is the long thing in the row and the button is the short one, so on a
              phone the button gives up its place in the line rather than the field giving up
              its last twenty characters to a placeholder that reads "Paste a recipe URL to
              im". */}
          <div className="flex gap-2.5 phone:flex-wrap">
            <Input
              className="min-w-0 flex-1 phone:flex-[1_0_100%]"
              type="url"
              aria-label="Recipe link"
              autoFocus={asked === "link"}
              placeholder="Paste a recipe URL to import, e.g. https://www.budgetbytes.com/…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void importLink();
                }
              }}
            />
            <Button
              className="phone:flex-1"
              variant="primary"
              onClick={importLink}
              disabled={busy || !url.trim()}
            >
              {busy ? "Importing…" : "Import"}
            </Button>
          </div>
          <span className={HINT}>
            Reads the recipe data most cooking sites embed and fills in the form
            below for you to review.
          </span>
        </>
      ) : (
        <>
          {/* Tall enough to read a pasted recipe over before reading it in, and resized
              only vertically: the box is already the width of the form. */}
          <Textarea
            className="block min-h-36 w-full resize-y"
            aria-label="Recipe text"
            autoFocus={asked === "text"}
            placeholder="Paste a recipe: a note, a text file, an AI chat"
            // Grows with what is pasted, up to half a phone's screen;
            // past that the box scrolls, and can be drawn taller.
            rows={Math.min(12, Math.max(6, text.split("\n").length + 1))}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {/* Under the text: what reading it does, and the button that does it. On a phone the
              hint keeps its sentence on as few lines as it can, and the button takes a
              thumb-wide row under it. */}
          <div className="flex items-center gap-4 phone:flex-wrap phone:gap-2.5">
            <span className={`${HINT} flex-1`}>
              Reads the title, ingredients and steps into the form below for you
              to review.
            </span>
            <Button
              className="phone:flex-[1_0_100%]"
              variant="primary"
              onClick={readText}
              disabled={busy || !text.trim()}
            >
              {busy ? "Reading…" : "Read recipe"}
            </Button>
          </div>
          {stillMissing.length > 0 && (
            <Alert role="status" className="max-w-none">{missingNotice(stillMissing)}</Alert>
          )}
        </>
      )}
      {error && <Alert variant="destructive" className="max-w-none">{error}</Alert>}
      {savedRecipeId !== null && <AlreadySaved recipeId={savedRecipeId} />}
    </div>
  );
}
