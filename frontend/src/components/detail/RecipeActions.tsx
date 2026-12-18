import { Button, Dialog, DialogClose, Menu, MenuItem, cn } from "@rudehn/ui";
import { Copy, Ellipsis, Pencil, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

import type { Recipe } from "../../api";

/** The board draws these buttons a full 44px on every pointer, as the Recipes page's are. */
export const COMFORTABLE = "[--control-height:var(--control-height-comfortable)]";

/** The recipe's edit form: a word beside its pencil, or the pencil alone in a phone's top row. */
export function EditLink({ recipeId, iconOnly = false }: { recipeId: number; iconOnly?: boolean }) {
  const to = `/recipes/${recipeId}/edit`;
  if (iconOnly) {
    return (
      <Button variant="ghost" size="icon" aria-label="Edit" render={<Link to={to} />}>
        <Pencil aria-hidden="true" />
      </Button>
    );
  }
  return (
    <Button variant="ghost" render={<Link to={to} />}>
      <Pencil aria-hidden="true" />
      Edit
    </Button>
  );
}

/**
 * The actions a recipe needs now and then, behind one button: Duplicate, and
 * Delete, which asks first because it also takes the recipe off the plan.
 */
export function MoreActions({
  title,
  duplicating,
  onDuplicate,
  onDelete,
}: {
  title: string;
  /** A copy is being made: one more would be a second copy. */
  duplicating: boolean;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <Menu
        align="end"
        trigger={
          <Button variant="ghost" size="icon" aria-label="More actions">
            <Ellipsis aria-hidden="true" />
          </Button>
        }
      >
        <MenuItem icon={Copy} disabled={duplicating} onClick={onDuplicate}>
          Duplicate
        </MenuItem>
        <MenuItem icon={Trash2} variant="destructive" onClick={() => setConfirming(true)}>
          Delete
        </MenuItem>
      </Menu>
      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Delete ${title}?`}
        description="This also takes it off your plan."
        footer={
          <>
            <DialogClose render={<Button variant="outline">Cancel</Button>} />
            <Button
              variant="destructive"
              onClick={() => {
                setConfirming(false);
                onDelete();
              }}
            >
              Delete
            </Button>
          </>
        }
      />
    </>
  );
}

/**
 * The row of actions under the recipe's title: Start cooking when there are
 * steps to cook from, then Add to plan, a slot its chooser fills. On a
 * desktop Edit and the more-actions menu end the row; on a phone they sit in
 * the page's top row instead, and the two left here take the full width.
 */
export function RecipeActions({
  recipe,
  cookLink,
  phone,
  addToPlan,
  more,
}: {
  recipe: Pick<Recipe, "id">;
  /** Null when the recipe has no steps to cook from. */
  cookLink: string | null;
  phone: boolean;
  addToPlan: ReactNode;
  more: ReactNode;
}) {
  const start = cookLink && (
    <Button variant="primary" render={<Link to={cookLink} />}>
      Start cooking
    </Button>
  );
  if (phone) {
    return (
      <div className={cn("flex flex-col gap-2", COMFORTABLE)}>
        {start}
        {addToPlan}
      </div>
    );
  }
  return (
    <div className={cn("flex flex-wrap items-center gap-2", COMFORTABLE)}>
      {start}
      {addToPlan}
      <EditLink recipeId={recipe.id} />
      {more}
    </div>
  );
}
