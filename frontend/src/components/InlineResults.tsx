import { Button } from "@rudehn/ui";
import { ChevronDown } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { CARD_LIST } from "../cardList";
import { useRefocus } from "../useRefocus";

/** Results a page's search shows before "Show N more": the likeliest few, and the card stays short. */
const FIRST = 5;

/**
 * A page's search results, the first few and the rest behind "Show N more".
 *
 * A search returns some 25 rows, which on a page is a wall that pushes all
 * else down; the first few are nearly always the answer. Each search starts
 * at its first few again, since what was opened was another search's list.
 * `row` draws one result as the list's `li`; a caller lists the choice in
 * force first, so it is always among the few.
 */
export function InlineResults<T>({
  items,
  search,
  row,
}: {
  items: T[];
  /** The search the results are for. */
  search: string;
  row: (item: T) => ReactNode;
}) {
  // The search whose rest was asked for, so another search closes it again.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const refocus = useRefocus();
  const shown = openFor === search ? items : items.slice(0, FIRST);

  function showRest() {
    // The button goes with the press; focus goes on to the first row it brought in.
    refocus(() => list.current?.children[FIRST]?.querySelector<HTMLElement>("button"));
    setOpenFor(search);
  }

  return (
    <>
      <ul ref={list} className={CARD_LIST}>
        {shown.map(row)}
      </ul>
      {/* Stands out by its fill's inset, as the Ingredients page's do, so its
          chevron lines up with the text above. */}
      {items.length > shown.length && (
        <Button variant="ghost" className="-ms-2 self-start px-2" onClick={showRest}>
          <ChevronDown aria-hidden="true" />
          Show {items.length - shown.length} more
        </Button>
      )}
    </>
  );
}
