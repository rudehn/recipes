import {
  Alert,
  Button,
  Checkbox,
  cn,
  Field,
  Fieldset,
  Input,
  PageHeader,
  Textarea,
} from "@rudehn/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import {
  api,
  imageUrl,
  type Meal,
  type Recipe,
  type RecipeDraft,
  type RecipeInput,
  type RecipePart,
} from "../api";
import { ABOVE_TAB_BAR } from "../components/detail/styles";
import { IngredientRows } from "../components/form/IngredientRows";
import { emptyRow, toRows, type IngredientDraft } from "../components/form/ingredientDrafts";
import { ImportBox, PrefilledNote } from "../components/form/ImportBox";
import { askedImport, type ImportMode } from "../components/form/importMode";
import { PhotoField } from "../components/form/PhotoField";
import { LoadFailure } from "../components/LoadError";
import { MEAL_LABELS, MEALS } from "../components/planner/plan";
import { TagInput } from "../components/TagInput";
import { parseQuantity } from "../quantity";
import { useLoad } from "../useLoad";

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

export default function RecipeFormPage() {
  const { id } = useParams();
  const isEdit = id !== undefined;
  const navigate = useNavigate();
  const location = useLocation();
  // Set when arriving from the recipe search having picked a result.
  const pickedDraft = (location.state as { draft?: RecipeDraft } | null)?.draft;

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [prep, setPrep] = useState("");
  const [cook, setCook] = useState("");
  const [servings, setServings] = useState("");
  const [rows, setRows] = useState<IngredientDraft[]>(() => [emptyRow()]);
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

  // The recipe being edited. A new recipe has nothing to load, and so makes no request.
  const stored = useLoad<Recipe | null>(
    useCallback(() => (isEdit ? api.getRecipe(Number(id)) : Promise.resolve(null)), [id, isEdit]),
  );
  const storedRecipe = stored.data;
  // Fills the fields once for each load that succeeds, and so never over what has been typed
  // since: the form is not on screen while it loads, and a load runs again only for another
  // recipe or a retry.
  useEffect(() => {
    if (!storedRecipe) return;
    setTitle(storedRecipe.title);
    setDescription(storedRecipe.description);
    setInstructions(storedRecipe.instructions);
    setPrep(storedRecipe.prep_minutes?.toString() ?? "");
    setCook(storedRecipe.cook_minutes?.toString() ?? "");
    setServings(storedRecipe.servings?.toString() ?? "");
    setTags(storedRecipe.tags);
    setMeals(storedRecipe.meals);
    setExistingImage(storedRecipe.image_filename);
    setRows(toRows(storedRecipe.ingredients));
    setSourceUrl(storedRecipe.source_url ?? "");
  }, [storedRecipe]);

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

  function handleDraft(draft: RecipeDraft, from: ImportMode, notFound: RecipePart[]) {
    applyDraft(draft);
    setMissing(notFound);
    if (from === "text") setTextsRead((n) => n + 1);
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

  // The photo shown when none is chosen: the importer's, else the stored one, unless removed.
  const photoUrl = removeImage ? null : (importedImageUrl ?? imageUrl(existingImage));

  // Until the recipe being edited has come, the form is not shown: its empty fields would be
  // saved over the recipe.
  const waiting = isEdit && (stored.loading || (!stored.error && storedRecipe?.id !== Number(id)));

  return (
    <>
      <PageHeader className="page-header" title={isEdit ? "Edit recipe" : "New recipe"} />

      {waiting ? (
        <p className="m-0 py-8 text-center text-muted-foreground">Loading recipe…</p>
      ) : isEdit && stored.error ? (
        <LoadFailure
          what="this recipe"
          message={stored.error}
          onRetry={stored.reload}
          showing={false}
        />
      ) : (
        <>
          {!isEdit && pickedDraft && (
            <PrefilledNote draft={pickedDraft} savedRecipeId={savedRecipeId} />
          )}

          {!isEdit && !pickedDraft && (
            <ImportBox
              asked={asked}
              savedRecipeId={savedRecipeId}
              stillMissing={stillMissing}
              onDraft={handleDraft}
            />
          )}

          <form className="flex max-w-190 flex-col gap-6" onSubmit={handleSubmit}>
            {error && (
              <Alert
                ref={errorBanner}
                variant="destructive"
                role="alert"
                className={cn("max-w-none", ABOVE_TAB_BAR)}
              >
                {error}
              </Alert>
            )}

            <Field label="Title" ref={titleField} className={cn("max-w-none", ABOVE_TAB_BAR)}>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Weeknight chicken curry"
                // Ready for a recipe typed in, unless an import was asked for.
                autoFocus={!isEdit && asked === null}
              />
            </Field>

            {/* Several lines, since pasted notes and tips land here as their own
                paragraphs; it grows with them, to ten lines. */}
            <Field label="Description" className="max-w-none">
              <Textarea
                autoGrow
                rows={2}
                maxRows={10}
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

            <PhotoField
              file={imageFile}
              url={photoUrl}
              onChoose={(file) => {
                setImageFile(file);
                setRemoveImage(false);
              }}
              onRemove={() => {
                setImageFile(null);
                setImportedImageUrl(null);
                setRemoveImage(true);
              }}
            />

            {/* 96px each, narrow enough that the three share one row on a 360px phone,
                where at 130px Servings dropped to a row of its own and stretched twice as
                wide as the two above it; "Cook (min)" still fits its label. */}
            <div className="flex gap-4">
              <Field label="Prep (min)" className="max-w-none min-w-24 flex-1">
                <Input
                  type="number"
                  min="0"
                  value={prep}
                  onChange={(e) => setPrep(e.target.value)}
                />
              </Field>
              <Field label="Cook (min)" className="max-w-none min-w-24 flex-1">
                <Input
                  type="number"
                  min="0"
                  value={cook}
                  onChange={(e) => setCook(e.target.value)}
                />
              </Field>
              <Field label="Servings" className="max-w-none min-w-24 flex-1">
                <Input
                  type="number"
                  min="1"
                  value={servings}
                  onChange={(e) => setServings(e.target.value)}
                />
              </Field>
            </div>

            <IngredientRows rows={rows} onChange={setRows} />

            <Fieldset
              legend="Meals"
              hint="Which meals this is for. Only dinners are suggested for the week."
            >
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {MEALS.map((meal) => (
                  <Checkbox
                    key={meal}
                    label={MEAL_LABELS[meal]}
                    checked={meals.includes(meal)}
                    onCheckedChange={(checked) =>
                      setMeals((now) =>
                        checked ? [...now, meal] : now.filter((m) => m !== meal),
                      )
                    }
                  />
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

            <div className="flex items-center gap-3 phone:*:flex-1">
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
      )}
    </>
  );
}
