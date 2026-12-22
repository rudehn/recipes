import { Card, cn } from "@rudehn/ui";
import { ChevronDown } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";

import type { CheaperOption, GroceryItem } from "../../api";
import { counts, type Group } from "../../groceries";
import { FULL_BLEED } from "../detail/styles";
import { PhoneLine, WideLine, type LineActions } from "./GroceryLine";
import { BAND, PLAIN_LIST } from "./styles";

interface GroupsProps extends LineActions {
  /** In the order they are walked; one with no heading for a list A to Z. */
  groups: (Omit<Group, "heading"> & { heading: string | null })[];
  /** What a send covers, and what was Have it when the list loaded: folded away below. */
  folded?: { heading: string; items: GroceryItem[] }[];
  cheaper: ReadonlyMap<string, CheaperOption>;
  canPrice: boolean;
  pending: boolean;
  phone: boolean;
}

/**
 * The list itself, in one card: a band for each stretch of the store with its
 * lines under it. On a phone it runs edge to edge.
 */
export function GroceryGroups({ groups, folded = [], phone, ...line }: GroupsProps) {
  // A line that moves to another group is drawn anew there, which drops the
  // focus if it was on the line. The prices arriving do that to every line.
  const focused = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (focused.current && document.activeElement === document.body) {
      document.getElementById(focused.current)?.focus({ preventScroll: true });
    }
  }, [groups]);

  return (
    <Card
      as="section"
      aria-label="To buy"
      className={cn(
        "min-w-0 overflow-hidden p-0",
        phone && "rounded-none border-x-0 border-t-0 shadow-none",
        phone && FULL_BLEED,
      )}
      onFocus={(e) => {
        // A link or a Fix has no id of its own, so the line's button stands in.
        focused.current =
          e.target.id || e.target.closest("li")?.querySelector("button[aria-pressed]")?.id || null;
      }}
      onBlur={() => {
        focused.current = null;
      }}
    >
      {groups.map(({ heading, items }) => (
        <GroupBand key={heading ?? ""} heading={heading} items={items} phone={phone} {...line} />
      ))}
      {folded
        .filter(({ items }) => items.length > 0)
        .map(({ heading, items }) => (
          <FoldedBand key={heading} heading={heading} items={items} phone={phone} {...line} />
        ))}
    </Card>
  );
}

/**
 * Lines that are done with, under a button that opens them: what is already
 * sent or at home is still there to read, but not in the way of what is left.
 * A real disclosure button, so it is named, focusable and says whether it is open.
 */
function FoldedBand({
  heading,
  items,
  phone,
  cheaper,
  ...line
}: Omit<GroupsProps, "groups" | "folded"> & { heading: string; items: GroceryItem[] }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const Line = phone ? PhoneLine : WideLine;
  return (
    <section className="border-0 border-t border-solid border-border">
      <h2 className="m-0 font-sans text-sm font-semibold tracking-normal text-foreground">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          className={cn(
            "flex min-h-(--control-height-comfortable) w-full items-center justify-between gap-4",
            "bg-muted py-2 text-left text-sm font-semibold text-foreground",
            "outline-ring focus-visible:outline-2 focus-visible:-outline-offset-2",
            phone ? BAND : "px-4",
          )}
          onClick={() => setOpen((was) => !was)}
        >
          {heading} ({items.length})
          <ChevronDown
            aria-hidden="true"
            className={cn("size-4 shrink-0 transition-transform motion-reduce:transition-none", open && "rotate-180")}
          />
        </button>
      </h2>
      <ul id={listId} hidden={!open} className={PLAIN_LIST} aria-label={heading}>
        {items.map((item) => (
          <Line key={item.key} item={item} cheaper={cheaper.get(item.key)} {...line} />
        ))}
      </ul>
    </section>
  );
}

function GroupBand({
  heading,
  items,
  phone,
  cheaper,
  ...line
}: Omit<GroupsProps, "groups" | "folded"> & { heading: string | null; items: GroceryItem[] }) {
  const headingId = useId();
  const Line = phone ? PhoneLine : WideLine;
  const { toBuy, total } = counts(items);
  return (
    <section aria-labelledby={heading ? headingId : undefined}>
      {heading && (
        <div
          className={cn(
            "flex items-baseline justify-between gap-4 bg-muted py-2 text-sm",
            phone ? BAND : "px-4",
          )}
        >
          <h2
            id={headingId}
            className="m-0 font-sans text-sm font-semibold tracking-normal text-foreground"
          >
            {heading}
          </h2>
          <span className="shrink-0 text-muted-foreground">
            {phone ? `${toBuy} left` : `${total} line${total === 1 ? "" : "s"}`}
          </span>
        </div>
      )}
      <ul className={PLAIN_LIST} aria-label={heading ?? "Every line, A to Z"}>
        {items.map((item) => (
          <Line key={item.key} item={item} cheaper={cheaper.get(item.key)} {...line} />
        ))}
      </ul>
    </section>
  );
}
