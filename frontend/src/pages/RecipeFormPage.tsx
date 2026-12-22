import { PageHeader } from "@rudehn/ui";
import { useCallback } from "react";
import { useParams } from "react-router-dom";

import { api, type Recipe } from "../api";
import { RecipeForm } from "../components/form/RecipeForm";
import { LoadFailure } from "../components/LoadError";
import { useLoad } from "../useLoad";
import { PAGE_HEADER } from "../components/shell/styles";

export default function RecipeFormPage() {
  const { id } = useParams();
  const isEdit = id !== undefined;

  // The recipe being edited. A new recipe has nothing to load, and so makes no request.
  const stored = useLoad<Recipe | null>(
    useCallback(() => (isEdit ? api.getRecipe(Number(id)) : Promise.resolve(null)), [id, isEdit]),
  );
  // Only this recipe's own: the one loaded before a change of recipe is still held while the
  // next loads, and must neither be shown nor saved over it.
  const loaded = stored.data?.id === Number(id) ? stored.data : null;
  const waiting = isEdit && (stored.loading || (!stored.error && !loaded));

  return (
    <>
      <PageHeader className={PAGE_HEADER} title={isEdit ? "Edit recipe" : "New recipe"} />

      {waiting ? (
        <p className="m-0 py-8 text-center text-muted-foreground">Loading recipe…</p>
      ) : isEdit && (stored.error || !loaded) ? (
        <LoadFailure
          what="this recipe"
          message={stored.error ?? ""}
          onRetry={stored.reload}
          showing={false}
        />
      ) : (
        // Keyed by the recipe, so another recipe is another form with its own fields.
        <RecipeForm key={id ?? "new"} id={id} stored={loaded} />
      )}
    </>
  );
}
