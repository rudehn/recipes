import {
  Alert,
  Button,
  Field,
  Fieldset,
  Input,
  PageHeader,
  Textarea,
  ToggleGroup,
  type ToggleGroupOption,
} from "@rudehn/ui";
import { Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import {
  api,
  imageUrl,
  type Ingredient,
  type Meal,
  type RecipeDraft,
  type RecipeInput,
  type RecipePart,
} from "../api";
import { MEAL_LABELS, MEALS } from "../components/planner/plan";
import { TagInput } from "../components/TagInput";
import { FieldRow } from "../components/ui";
import { formatAmount, parseQuantity } from "../quantity";
import { moveItem } from "../reorder";
import { useAutoGrow } from "../useAutoGrow";
import { useDragReorder } from "../useDragReorder";
import { errorMessage, useLoad } from "../useLoad";

interface IngredientDraft {
  /** The row's own, for as long as the form is open: rows move, so their place is not one. */
  id: number;
  quantity: string;
  unit: string;
  name: string;
  /** The line as imported, carried through untouched so it is not lost on save. */
  source_line: string | null;
}

let lastRowId = 0;

function emptyRow(): IngredientDraft {
  return { id: ++lastRowId, quantity: "", unit: "", name: "", source_line: null };
}

/** Ingredients as editable text, quantities shown as the fractions the rest of
 *  the app displays so editing a recipe doesn't turn "¾" into "0.75". */
function toRows(ingredients: Omit<Ingredient, "id">[]): IngredientDraft[] {
  if (ingredients.length === 0) return [emptyRow()];
  return ingredients.map((i) => ({
    id: ++lastRowId,
    quantity: i.quantity != null ? formatAmount(i.quantity) : "",
    unit: i.unit ?? "",
    name: i.name,
    source_line: i.source_line ?? null,
  }));
}

/** The six dots a row is dragged by. Drawn rather than typed: "⠿" is a braille
 *  character, and how big and how dark it comes out is up to each platform's font. */
function GripGlyph() {
  return (
    <svg className="drag-handle-glyph" viewBox="0 0 10 16" aria-hidden="true">
      {[3, 8, 13].map((y) =>
        [2.5, 7.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" />),
      )}
    </svg>
  );
}

/**
 * Whether the recipe page could open this as a link back to the original.
 *
 * The field's own type="url" already stops anything that is not an address,
 * but an ftp: or javascript: address is one, and the server would refuse it
 * with a reply that says nothing useful. Said here, in the form's words.
 */
function isWebLink(text: string): boolean {
  try {
    const { protocol } = new URL(text);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

type ImportMode = "link" | "text";

/** The import the Add recipe menu asked for, if it asked: `?import=link` or `?import=text`. */
function askedImport(search: string): ImportMode | null {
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

export default function RecipeFormPage() {
  const { id } = useParams();
  const isEdit = id !== undefined;
  const navigate = useNavigate();
  const location = useLocation();
  // Set when arriving from the recipe search having picked a result.
  const pickedDraft = (location.state as { draft?: RecipeDraft } | null)?.draft;

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const descriptionField = useAutoGrow(description);
  const [instructions, setInstructions] = useState("");
  const [prep, setPrep] = useState("");
  const [cook, setCook] = useState("");
  const [servings, setServings] = useState("");
  const [rows, setRows] = useState<IngredientDraft[]>(() => [emptyRow()]);
  const rowList = useRef<HTMLDivElement>(null);
  // Said aloud after a row is moved, since a screen reader would not see it go.
  const [rowMoved, setRowMoved] = useState("");
  const reorder = useDragReorder(rowList, rows.length, (from, to) => {
    setRows((rows) => moveItem(rows, from, to));
    const name = rows[from].name.trim() || "Ingredient";
    setRowMoved(`${name} moved to ${to + 1} of ${rows.length}`);
  });
  const [tags, setTags] = useState<string[]>([]);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [existingImage, setExistingImage] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const errorBanner = useRef<HTMLDivElement>(null);
  // Counts saves, so a second refusal for the same reason is shown again.
  const [attempts, setAttempts] = useState(0);
  // Read once, as the page opens: the menu chose where to start, and the
  // switcher is the cook's from then on.
  const [asked] = useState(() => askedImport(location.search));
  const [importMode, setImportMode] = useState<ImportMode>(asked ?? "link");
  const [importUrl, setImportUrl] = useState("");
  // Kept after reading, so the text can be put right and read again.
  const [importText, setImportText] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  // What the last text read did not seem to have.
  const [missing, setMissing] = useState<RecipePart[]>([]);
  // Counts texts read, so each one can bring the form it filled into view.
  const [textsRead, setTextsRead] = useState(0);
  const titleField = useRef<HTMLDivElement>(null);
  // Photo URL captured by the importer; downloaded server-side on save.
  const [importedImageUrl, setImportedImageUrl] = useState<string | null>(null);
  const [sourceUrl, setSourceUrl] = useState("");
  // The recipe already saved from the page the current draft came from.
  const [savedRecipeId, setSavedRecipeId] = useState<number | null>(null);
  // Every tag in the box, for the tag field to suggest. A failure only costs
  // the suggestions: tags can still be typed.
  const { data: tagsInBox } = useLoad(useCallback(() => api.listRecipeTags(), []));

  useEffect(() => {
    if (!isEdit) return;
    api
      .getRecipe(Number(id))
      .then((r) => {
        setTitle(r.title);
        setDescription(r.description);
        setInstructions(r.instructions);
        setPrep(r.prep_minutes?.toString() ?? "");
        setCook(r.cook_minutes?.toString() ?? "");
        setServings(r.servings?.toString() ?? "");
        setTags(r.tags);
        setMeals(r.meals);
        setExistingImage(r.image_filename);
        setRows(toRows(r.ingredients));
        setSourceUrl(r.source_url ?? "");
      })
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [id, isEdit]);

  const applyDraft = useCallback((draft: RecipeDraft) => {
    setTitle(draft.title);
    setDescription(draft.description);
    setInstructions(draft.instructions);
    setPrep(draft.prep_minutes?.toString() ?? "");
    setCook(draft.cook_minutes?.toString() ?? "");
    setServings(draft.servings?.toString() ?? "");
    setRows(toRows(draft.ingredients));
    // Suggestions from the page, shown as chips like any other tag: they
    // are the person's to drop, and nothing is tagged until they save.
    setTags(draft.tags);
    setMeals(draft.meals);
    // A photo from an earlier draft was that recipe's, so it goes either way.
    // One chosen by hand goes only for a draft that brings its own: pasted
    // text never does, and reading it again must not take the choice away.
    setImportedImageUrl(draft.image_url);
    if (draft.image_url) {
      setImageFile(null);
      setRemoveImage(false);
    }
    setSourceUrl(draft.source_url ?? "");
    setSavedRecipeId(draft.saved_recipe_id);
  }, []);

  useEffect(() => {
    if (pickedDraft) applyDraft(pickedDraft);
  }, [pickedDraft, applyDraft]);

  // The save button is at the foot of a long form and the reason it refused
  // is at the head, so without this a refusal looks like a button that does
  // nothing. Centred rather than at the top, where the sticky header sits.
  useEffect(() => {
    if (error) errorBanner.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [error, attempts]);

  // On a phone the pasted recipe fills the screen and the form it was read
  // into sits below it, so reading would look like it did nothing. The title
  // is brought up just far enough to be seen, with what was missing above it;
  // a form already on screen, as under a desktop's box, does not move.
  useEffect(() => {
    if (textsRead === 0) return;
    titleField.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [textsRead]);

  function updateRow(index: number, patch: Partial<IngredientDraft>) {
    setRows((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function removeRow(index: number) {
    setRows((rows) => (rows.length > 1 ? rows.filter((_, i) => i !== index) : rows));
  }

  function switchImportMode(mode: ImportMode) {
    setImportMode(mode);
    // The reason one way failed says nothing about the other.
    setImportError(null);
  }

  async function handleImport() {
    if (!importUrl.trim()) return;
    setImporting(true);
    setImportError(null);
    try {
      applyDraft(await api.importRecipe(importUrl.trim()));
      setMissing([]);
    } catch (e) {
      setImportError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setImporting(false);
    }
  }

  async function handleReadText() {
    if (!importText.trim()) return;
    setImporting(true);
    setImportError(null);
    try {
      const draft = await api.importRecipeText(importText);
      applyDraft(draft);
      setMissing(draft.missing);
      setTextsRead((n) => n + 1);
    } catch (e) {
      setImportError(e instanceof Error ? e.message : "Could not read that text.");
    } finally {
      setImporting(false);
    }
  }

  // Pointed out only while it is still missing, so the notice goes as the
  // form is filled in rather than nagging about a title already typed.
  const stillMissing = missing.filter((part) =>
    part === "title"
      ? !title.trim()
      : part === "ingredients"
        ? !rows.some((row) => row.name.trim())
        : !instructions.trim(),
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAttempts((n) => n + 1);

    const ingredients = rows
      .filter((r) => r.name.trim())
      .map((r) => ({
        name: r.name.trim(),
        quantity: parseQuantity(r.quantity),
        unit: r.unit.trim() === "" ? null : r.unit.trim(),
        // Only rows that came from an import have one; a typed row sends
        // nothing rather than a null the server would store as nothing.
        ...(r.source_line ? { source_line: r.source_line } : {}),
      }));
    if (ingredients.some((i) => i.quantity !== null && !Number.isFinite(i.quantity))) {
      setError("Ingredient quantities must be numbers or fractions like 1 1/2.");
      return;
    }

    const source = sourceUrl.trim();
    const payload: RecipeInput = {
      title: title.trim(),
      description: description.trim(),
      instructions: instructions.trim(),
      prep_minutes: prep.trim() === "" ? null : Number(prep),
      cook_minutes: cook.trim() === "" ? null : Number(cook),
      servings: servings.trim() === "" ? null : Number(servings),
      ingredients,
      tags,
      meals: MEALS.filter((meal) => meals.includes(meal)),
      // Like an ingredient's source line, sent only when there is one. A save
      // replaces the recipe, so an emptied field takes a stored link off.
      ...(source ? { source_url: source } : {}),
    };
    if (!payload.title) {
      setError("Give your recipe a title.");
      return;
    }
    if (source && !isWebLink(source)) {
      setError("Source links must start with http:// or https://.");
      return;
    }

    setSaving(true);
    try {
      const recipe = isEdit
        ? await api.updateRecipe(Number(id), payload)
        : await api.createRecipe(payload);
      if (imageFile) {
        await api.uploadImage(recipe.id, imageFile);
      } else if (importedImageUrl && !removeImage) {
        // Best effort: a recipe without its photo is still worth saving.
        await api.imageFromUrl(recipe.id, importedImageUrl).catch(() => undefined);
      } else if (removeImage && existingImage) {
        await api.deleteImage(recipe.id);
      }
      navigate(`/recipes/${recipe.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setSaving(false);
    }
  }

  const previewUrl = imageFile
    ? URL.createObjectURL(imageFile)
    : !removeImage
      ? (importedImageUrl ?? imageUrl(existingImage))
      : null;

  return (
    <>
      <PageHeader className="page-header" title={isEdit ? "Edit recipe" : "New recipe"} />

      {!isEdit && pickedDraft && (
        <div className="import-box">
          <span className="hint">
            Prefilled from{" "}
            {pickedDraft.source_url ? (
              <a href={pickedDraft.source_url} target="_blank" rel="noreferrer noopener">
                {pickedDraft.source_label}
              </a>
            ) : (
              "a search result"
            )}
            . Edit anything you like, then save it to your recipe box.
          </span>
          {savedRecipeId !== null && <AlreadySaved recipeId={savedRecipeId} />}
        </div>
      )}

      {!isEdit && !pickedDraft && (
        <div className="import-box">
          <ToggleGroup
            className="import-switcher"
            label="Import a recipe"
            options={IMPORT_MODES}
            value={importMode}
            onValueChange={switchImportMode}
          />
          {importMode === "link" ? (
            <>
              <div className="import-row">
                <Input
                  type="url"
                  aria-label="Recipe link"
                  autoFocus={asked === "link"}
                  placeholder="Paste a recipe URL to import, e.g. https://www.budgetbytes.com/…"
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleImport();
                    }
                  }}
                />
                <Button
                  variant="primary"
                  onClick={handleImport}
                  disabled={importing || !importUrl.trim()}
                >
                  {importing ? "Importing…" : "Import"}
                </Button>
              </div>
              <span className="hint">
                Reads the recipe data most cooking sites embed and fills in the form
                below for you to review.
              </span>
            </>
          ) : (
            <>
              <textarea
                className="import-text"
                aria-label="Recipe text"
                autoFocus={asked === "text"}
                placeholder="Paste a recipe: a note, a text file, an AI chat"
                // Grows with what is pasted, up to half a phone's screen;
                // past that the box scrolls, and can be drawn taller.
                rows={Math.min(12, Math.max(6, importText.split("\n").length + 1))}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
              />
              <div className="import-actions">
                <span className="hint">
                  Reads the title, ingredients and steps into the form below for you
                  to review.
                </span>
                <Button
                  variant="primary"
                  onClick={handleReadText}
                  disabled={importing || !importText.trim()}
                >
                  {importing ? "Reading…" : "Read recipe"}
                </Button>
              </div>
              {stillMissing.length > 0 && (
                <Alert role="status" className="max-w-none">{missingNotice(stillMissing)}</Alert>
              )}
            </>
          )}
          {importError && <Alert variant="destructive" className="max-w-none">{importError}</Alert>}
          {savedRecipeId !== null && <AlreadySaved recipeId={savedRecipeId} />}
        </div>
      )}

      <form className="form" onSubmit={handleSubmit}>
        {error && (
          <Alert ref={errorBanner} variant="destructive" role="alert" className="max-w-none">
            {error}
          </Alert>
        )}

        <Field label="Title" ref={titleField} className="max-w-none">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Weeknight chicken curry"
            // Ready for a recipe typed in, unless an import was asked for.
            autoFocus={!isEdit && asked === null}
          />
        </Field>

        {/* Several lines, since pasted notes and tips land here as their
            own paragraphs; it grows with them. See useAutoGrow. */}
        <Field label="Description" className="max-w-none">
          <Textarea
            ref={descriptionField}
            className="description-input"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="A short note about this dish (optional)"
          />
        </Field>

        <Field label="Source link" className="max-w-none">
          <Input
            type="url"
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
            placeholder="Link to the original recipe (optional)"
          />
        </Field>

        <Fieldset legend="Photo">
          <div className="image-drop">
            {previewUrl && <img src={previewUrl} alt="Recipe preview" />}
            <div className="image-drop-actions">
              {/* The platform's file control draws a grey box and "No file
                  chosen" in its own type, so it is kept for its picker and
                  reached through a label drawn as one of the app's buttons.
                  Clipped rather than hidden, the input still takes focus and
                  carries the label's words as its name; the label draws the
                  Button's own keyboard ring for it. */}
              <Button
                size="sm"
                variant="outline"
                render={<label />}
                className="file-pick has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ring"
              >
                <input
                  type="file"
                  className="visually-hidden"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    setImageFile(e.target.files?.[0] ?? null);
                    setRemoveImage(false);
                  }}
                />
                {previewUrl ? "Replace photo" : "Choose photo"}
              </Button>
              {(imageFile || importedImageUrl || (existingImage && !removeImage)) && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    setImageFile(null);
                    setImportedImageUrl(null);
                    setRemoveImage(true);
                  }}
                >
                  Remove photo
                </Button>
              )}
            </div>
          </div>
        </Fieldset>

        <FieldRow>
          <Field label="Prep (min)" className="max-w-none">
            <Input
              type="number"
              min="0"
              value={prep}
              onChange={(e) => setPrep(e.target.value)}
            />
          </Field>
          <Field label="Cook (min)" className="max-w-none">
            <Input
              type="number"
              min="0"
              value={cook}
              onChange={(e) => setCook(e.target.value)}
            />
          </Field>
          <Field label="Servings" className="max-w-none">
            <Input
              type="number"
              min="1"
              value={servings}
              onChange={(e) => setServings(e.target.value)}
            />
          </Field>
        </FieldRow>

        <Fieldset
          legend="Ingredients"
          hint={
            <>
              Quantity and unit are optional; leave them blank for “to taste”.
              Fractions like “1 1/2” and “3/4” work.
            </>
          }
        >
          <div className="ingredient-rows" ref={rowList}>
            {rows.map((row, i) => (
              <div
                className={reorder.dragging === i ? "ingredient-row dragged" : "ingredient-row"}
                key={row.id}
                style={reorder.rowStyle(i)}
              >
                <Button
                  size="icon"
                  variant="ghost"
                  className="drag-handle"
                  aria-label={`Move ${row.name.trim() || "ingredient"}`}
                  title="Drag to reorder, or use the arrow keys"
                  {...reorder.handleProps(i)}
                >
                  <GripGlyph />
                </Button>
                <input
                  aria-label="Quantity"
                  placeholder="Qty"
                  value={row.quantity}
                  onChange={(e) => updateRow(i, { quantity: e.target.value })}
                />
                <input
                  aria-label="Unit"
                  placeholder="Unit"
                  value={row.unit}
                  onChange={(e) => updateRow(i, { unit: e.target.value })}
                />
                <input
                  aria-label="Ingredient name"
                  placeholder="Ingredient"
                  value={row.name}
                  onChange={(e) => updateRow(i, { name: e.target.value })}
                />
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Remove ingredient"
                  onClick={() => removeRow(i)}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
          <p className="visually-hidden" role="status">
            {rowMoved}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRows((rows) => [...rows, emptyRow()])}
          >
            <Plus aria-hidden="true" />
            Add ingredient
          </Button>
        </Fieldset>

        <Fieldset
          legend="Meals"
          hint="Which meals this is for. Only dinners are suggested for the week."
        >
          <div className="meal-choices-row">
            {MEALS.map((meal) => (
              <label key={meal}>
                <input
                  type="checkbox"
                  checked={meals.includes(meal)}
                  onChange={(e) =>
                    setMeals((now) =>
                      e.target.checked ? [...now, meal] : now.filter((m) => m !== meal),
                    )
                  }
                />
                {MEAL_LABELS[meal]}
              </label>
            ))}
          </div>
        </Fieldset>

        <Fieldset
          legend="Tags"
          hint="Enter or a comma adds one, e.g. quick, vegetarian, weeknight."
        >
          <TagInput
            label="Tags"
            tags={tags}
            onChange={setTags}
            suggestions={tagsInBox?.map((t) => t.name) ?? []}
          />
        </Fieldset>

        <Field
          label="Instructions"
          hint="One step per line; they will be numbered automatically."
          className="max-w-none"
        >
          <Textarea
            rows={8}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder={"Preheat the oven to 400°F\nSeason the chicken\n…"}
          />
        </Field>

        <div className="form-actions">
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "Saving…" : isEdit ? "Save changes" : "Create recipe"}
          </Button>
          <Button
            variant="outline"
            render={<Link to={isEdit ? `/recipes/${id}` : "/recipes"} />}
          >
            Cancel
          </Button>
        </div>
      </form>
    </>
  );
}
