/**
 * The recipe form: the fields of a new recipe or of a stored one, and saving it.
 */

import {
  Alert,
  Button,
  Checkbox,
  cn,
  Field,
  Fieldset,
  Input,
  Textarea,
} from "@rudehn/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import {
  api,
  imageUrl,
  type Meal,
  type Recipe,
  type RecipeDraft,
  type RecipeInput,
  type RecipePart,
} from "../../api";
import { IngredientRows } from "./IngredientRows";
import { ImportBox, PrefilledNote } from "./ImportBox";
import { emptyRow, toRows, type IngredientDraft } from "./ingredientDrafts";
import { askedImport, type ImportMode } from "./importMode";
import { PhotoField } from "./PhotoField";
import { FORM_ABOVE_TAB_BAR } from "./styles";
import { MEAL_LABELS, MEALS } from "../planner/plan";
import { TagInput } from "../TagInput";
import { parseQuantity } from "../../quantity";
import { smoothly } from "../../smoothly";
import { errorMessage, useLoad } from "../../useLoad";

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

/**
 * The form for one recipe: a new one, or the stored one given. Keyed by the page on which
 * recipe it is, so another recipe is another form and starts from its own fields.
 */
export function RecipeForm({ id, stored }: { id: string | undefined; stored: Recipe | null }) {
  const isEdit = id !== undefined;
  // The new recipe once it is saved, when its photo then was not: saving again
  // finishes that recipe rather than making a second one.
  const [created, setCreated] = useState<number | null>(null);
  const recipeId = isEdit ? Number(id) : created;
  // The last save kept everything but the photo, so leaving loses only that.
  const [photoFailed, setPhotoFailed] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  // Set when arriving from the recipe search having picked a result.
  const pickedDraft = (location.state as { draft?: RecipeDraft } | null)?.draft;

  const [title, setTitle] = useState(stored?.title ?? "");
  const [description, setDescription] = useState(stored?.description ?? "");
  const [instructions, setInstructions] = useState(stored?.instructions ?? "");
  const [prep, setPrep] = useState(stored?.prep_minutes?.toString() ?? "");
  const [cook, setCook] = useState(stored?.cook_minutes?.toString() ?? "");
  const [servings, setServings] = useState(stored?.servings?.toString() ?? "");
  const [rows, setRows] = useState<IngredientDraft[]>(() =>
    stored ? toRows(stored.ingredients) : [emptyRow()],
  );
  const [tags, setTags] = useState<string[]>(stored?.tags ?? []);
  const [meals, setMeals] = useState<Meal[]>(stored?.meals ?? []);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const existingImage = stored?.image_filename ?? null;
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
  const [sourceUrl, setSourceUrl] = useState(stored?.source_url ?? "");
  // The recipe already saved from the page the current draft came from.
  const [savedRecipeId, setSavedRecipeId] = useState<number | null>(null);
  // Every tag in the box, for the tag field to suggest. A failure only costs
  // the suggestions: tags can still be typed.
  const { data: tagsInBox } = useLoad(useCallback(() => api.listRecipeTags(), []));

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
    if (error) errorBanner.current?.scrollIntoView({ block: "center", behavior: smoothly() });
  }, [error, attempts]);

  // On a phone the pasted recipe fills the screen and the form it was read
  // into sits below it, so reading would look like it did nothing. The title
  // is brought up just far enough to be seen, with what was missing above it;
  // a form already on screen, as under a desktop's box, does not move.
  useEffect(() => {
    if (textsRead === 0) return;
    titleField.current?.scrollIntoView({ block: "nearest", behavior: smoothly() });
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
    setPhotoFailed(false);
    let saved: Recipe | null = null;
    try {
      saved =
        recipeId !== null
          ? await api.updateRecipe(recipeId, payload)
          : await api.createRecipe(payload);
      if (imageFile) {
        await api.uploadImage(saved.id, imageFile);
      } else if (importedImageUrl && !removeImage) {
        // Best effort: a recipe without its photo is still worth saving.
        await api.imageFromUrl(saved.id, importedImageUrl).catch(() => undefined);
      } else if (removeImage && saved.image_filename) {
        // Asked of the server's copy: an upload whose reply was lost still landed.
        await api.deleteImage(saved.id);
      }
      navigate(`/recipes/${saved.id}`);
    } catch (e) {
      const reason = errorMessage(e, "Something went wrong.");
      if (saved) {
        if (!isEdit) setCreated(saved.id);
        setPhotoFailed(true);
        setError(
          imageFile
            ? `The recipe is saved, but its photo is not: ${reason}`
            : `The recipe is saved, but its old photo is still there: ${reason}`,
        );
      } else {
        setError(reason);
      }
      setSaving(false);
    }
  }

  // The photo shown when none is chosen: the importer's, else the stored one, unless removed.
  const photoUrl = removeImage ? null : (importedImageUrl ?? imageUrl(existingImage));

  return (
    <>
      {!isEdit && pickedDraft && (
        <PrefilledNote draft={pickedDraft} savedRecipeId={savedRecipeId} />
      )}

      {/* Gone once the recipe is saved: another one read into the form would be
          saved over it. */}
      {recipeId === null && !pickedDraft && (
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
            className={cn("max-w-none", FORM_ABOVE_TAB_BAR)}
          >
            {error}
          </Alert>
        )}

        <Field label="Title" ref={titleField} className={cn("max-w-none", FORM_ABOVE_TAB_BAR)}>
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

        {/* Equal shares that may shrink (min-w-0), so the three stay on one row even on a
            320px phone: with a floor of 130px Servings dropped to a row of its own and
            stretched twice as wide as the two above it. */}
        <div className="flex gap-4">
          <Field label="Prep (min)" className="max-w-none min-w-0 flex-1">
            <Input
              type="number"
              min="0"
              value={prep}
              onChange={(e) => setPrep(e.target.value)}
            />
          </Field>
          <Field label="Cook (min)" className="max-w-none min-w-0 flex-1">
            <Input
              type="number"
              min="0"
              value={cook}
              onChange={(e) => setCook(e.target.value)}
            />
          </Field>
          <Field label="Servings" className="max-w-none min-w-0 flex-1">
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
            {saving ? "Saving…" : recipeId !== null ? "Save changes" : "Create recipe"}
          </Button>
          <Button
            variant="outline"
            render={<Link to={recipeId !== null ? `/recipes/${recipeId}` : "/recipes"} />}
          >
            {photoFailed ? "Go to recipe" : "Cancel"}
          </Button>
        </div>
      </form>
    </>
  );
}
