import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { Link } from "react-router-dom";

/** The least gap kept between an open note and the side of the screen, in px. */
const EDGE = 12;

/**
 * The yellow (!) beside a line whose ingredient has a note, and the note on a tap.
 *
 * The note is the owner's advice about the ingredient ("check the label says
 * 100% buckwheat"), kept once on its page and shown wherever a line is that
 * ingredient: a recipe, the cook checklist, the grocery list. The mark only
 * says there is one; the text waits for a tap so the line stays short.
 *
 * Its click goes no further than the mark. On the cook checklist it sits
 * beside a checkbox, and on the grocery list inside a row that ticks, and
 * reading a note must not tick the ingredient.
 */
export function NoteMark({
  note,
  name,
  ingredientKey,
}: {
  note: string;
  /** The line's ingredient as the row writes it, for the mark's name. */
  name: string;
  /** Where "Edit note" goes. Absent, there is no link. */
  ingredientKey?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLSpanElement>(null);
  const mark = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);
  const id = useId();

  // Hung from the mark's left edge, which near the right of a phone screen
  // would run the note off it: pulled back in by however much it overflows.
  useLayoutEffect(() => {
    if (!open) {
      setShift(0);
      return;
    }
    const box = popover.current?.getBoundingClientRect();
    if (!box) return;
    const room = document.documentElement.clientWidth - EDGE;
    if (box.right > room) setShift(Math.max(EDGE - box.left, room - box.right));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function away(event: PointerEvent) {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      mark.current?.focus();
    }
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  function toggle(event: MouseEvent) {
    // A label around the row would otherwise tick its checkbox.
    event.preventDefault();
    event.stopPropagation();
    setOpen((was) => !was);
  }

  return (
    <span className="note-mark-wrap" ref={wrapper} onClick={(event) => event.stopPropagation()}>
      <button
        ref={mark}
        type="button"
        className="note-mark"
        aria-label={`Note about ${name}`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={toggle}
      >
        !
      </button>
      {open && (
        <span
          className="note-popover"
          id={id}
          role="note"
          ref={popover}
          style={shift ? { left: shift } : undefined}
        >
          <span className="note-text">{note}</span>
          {ingredientKey && (
            <Link className="note-edit" to={`/ingredients/${ingredientKey}`}>
              Edit note
            </Link>
          )}
        </span>
      )}
    </span>
  );
}

/**
 * The same (!) where the whole row is already a link to the ingredient's page,
 * as on the Ingredients list: a button inside a link is not allowed, and the
 * note is one tap away on the page the row opens.
 */
export function NoteBadge() {
  return (
    <span className="note-mark" role="img" aria-label="Has a note">
      !
    </span>
  );
}
