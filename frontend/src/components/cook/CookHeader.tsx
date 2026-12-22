import { Button, cn } from "@rudehn/ui";
import { Sun, X } from "lucide-react";
import type { MouseEvent } from "react";
import { Link } from "react-router-dom";

import type { WakeLockState } from "../../useWakeLock";

/** Exit, the recipe's title, and whether the screen is being kept on. */
export function CookHeader({
  title,
  recipeId,
  wake,
  compact,
  onExit,
}: {
  title: string;
  recipeId: number;
  wake: WakeLockState;
  /** A phone: the wake mark is its icon alone. */
  compact: boolean;
  onExit: (event: MouseEvent) => void;
}) {
  const on = wake === "on";
  const words = on ? "Screen stays on" : "Screen may sleep";
  return (
    <header className="flex min-h-15 items-center gap-3 border-0 border-b border-solid border-border bg-card px-6 py-2 phone:gap-2 phone:px-3">
      <Button variant="outline" onClick={onExit} render={<Link to={`/recipes/${recipeId}`} />}>
        <X aria-hidden="true" /> Exit
      </Button>
      <h1 className="m-0 line-clamp-2 min-w-0 flex-1 font-sans text-xl leading-snug font-semibold tracking-normal break-words phone:text-base">
        {title}
      </h1>
      <span
        className={cn(
          "flex shrink-0 items-center gap-1.5 text-sm font-medium",
          on ? "text-success-text" : "text-muted-foreground",
          compact && "size-11 justify-center",
        )}
        title={
          on
            ? "Cook mode is keeping your screen from locking"
            : "This browser did not let cook mode keep the screen on"
        }
      >
        <Sun aria-hidden="true" className={cn("size-4", !on && "opacity-50")} />
        <span className={cn(compact && "sr-only")}>{words}</span>
      </span>
    </header>
  );
}
