import { Button, Card, cn } from "@rudehn/ui";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useId, useState } from "react";

import type { GroceryItem } from "../../api";
import { COMFORTABLE } from "../detail/RecipeActions";
import { NoteMark } from "../NoteMark";
import { DETAIL, PLAIN_LIST, RULED } from "./styles";
import { Uses } from "./Uses";

/**
 * What the meals need that the house already has. Set aside and not dropped:
 * "in stock" says nothing of whether there is enough, and an ingredient that
 * silently never appears is only missed at the stove. So the names are always
 * in sight, with the amounts behind one button.
 */
export function StaplesCard({
  items,
  startOpen,
  onNeedIt,
}: {
  items: GroceryItem[];
  /** For when there is nothing else on the page. */
  startOpen: boolean;
  onNeedIt: (item: GroceryItem) => void;
}) {
  const headingId = useId();
  const listId = useId();
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? startOpen;
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <Card as="section" aria-labelledby={headingId} className={cn("p-4", COMFORTABLE)}>
      <h2
        id={headingId}
        className="m-0 mb-1 font-sans text-base font-semibold tracking-normal text-foreground"
      >
        Staples in stock, set aside
      </h2>
      <p className="m-0 text-sm text-pretty text-muted-foreground">
        {items.map((item) => item.name).join(", ")}. Each has a Need it button if you run low.
      </p>
      <Button
        variant="ghost"
        className="mt-1 -ml-3 text-primary-text"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setToggled(!open)}
      >
        <Chevron aria-hidden="true" />
        {open ? "Hide them" : `Show ${items.length}`}
      </Button>
      {open && (
        <ul id={listId} className={cn(PLAIN_LIST, "mt-1")} aria-labelledby={headingId}>
          {items.map((item) => (
            <li
              key={item.key}
              className={cn(RULED, "flex items-center justify-between gap-3 py-2")}
            >
              <div className="min-w-0">
                <p className="m-0 text-sm text-foreground">
                  <span className="font-medium wrap-anywhere">{item.name}</span>{" "}
                  <span className="text-muted-foreground">{item.amounts.join(" + ")}</span>
                  {item.note && (
                    <NoteMark note={item.note} name={item.name} ingredientKey={item.key} />
                  )}
                </p>
                {item.uses.length > 0 && (
                  <div className={DETAIL}>
                    <Uses item={{ ...item, from_pantry: false }} />
                  </div>
                )}
              </div>
              <Button
                variant="outline"
                className="shrink-0"
                aria-label={`Need it: ${item.name}`}
                onClick={() => onNeedIt(item)}
              >
                Need it
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
