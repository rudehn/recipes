import { Button, cn } from "@rudehn/ui";

import { placingTitle, type Placing } from "./placing";
import type { View } from "./week";

/**
 * What is being placed, along the bottom of the window until it is put
 * somewhere. The region is always there: one added with its words already in
 * it is not read out.
 */
export function PlacingBar({
  placing,
  view,
  onCancel,
}: {
  placing: Placing | null;
  view: View;
  onCancel: () => void;
}) {
  return (
    <div
      role="status"
      className={cn(
        "pointer-events-none fixed inset-x-4 bottom-6 z-(--legacy-z-hint) flex justify-center",
        "phone:bottom-[calc(var(--legacy-tabbar)+env(safe-area-inset-bottom)+--spacing(3))]",
      )}
    >
      {placing && (
        <div className="pointer-events-auto flex max-w-full items-center gap-3 rounded-lg border border-solid border-border bg-popover py-2 pr-2 pl-4 text-sm text-popover-foreground shadow-lg">
          <span className="min-w-0 break-words">
            Choose a day{view === "all" && " and meal"} for <strong>{placingTitle(placing)}</strong>
          </span>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}
