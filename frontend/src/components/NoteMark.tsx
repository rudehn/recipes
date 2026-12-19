import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";

/** The least gap kept between an open note and the side of the screen, in px. */
const EDGE = 12;

/** Between the mark and the note under it, in px. */
const GAP = 6;

/**
 * Where the visible window ends: the top of the phone's tab bar when it is
 * showing, else the bottom of the window. A hidden bar measures at 0.
 */
function floor(): number {
  const bar = document.querySelector('[data-slot="tab-bar"]')?.getBoundingClientRect().top;
  return bar && bar > 0 && bar < window.innerHeight ? bar : window.innerHeight;
}

/**
 * The yellow (!) beside a line whose ingredient has a note, and the note on a tap.
 *
 * The note is the owner's advice about the ingredient ("check the label says
 * 100% buckwheat"), kept once on its page and shown wherever a line is that
 * ingredient: a recipe, the cook checklist, the grocery list. The mark only
 * says there is one; the text waits for a tap so the line stays short.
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
  return (
    <InfoMark label={`Note about ${name}`}>
      <span className="note-text">{note}</span>
      {ingredientKey && (
        <Link className="note-edit" to={`/ingredients/${ingredientKey}`}>
          Edit note
        </Link>
      )}
    </InfoMark>
  );
}

/**
 * A small round mark that opens a few words on a tap: the (!) of a note, of a
 * product the shopper chose, or the $ of a cheaper one.
 *
 * Its click goes no further than the mark. On the cook checklist it sits
 * beside a checkbox, and on the grocery list beside controls of the row's
 * own, and reading what it says must not set any of them off.
 */
export function InfoMark({
  label,
  glyph = "!",
  tone = "note",
  children,
}: {
  /** What the mark is, read out in place of its glyph. */
  label: string;
  glyph?: string;
  /** "note" is the yellow (!); "saving" is green, for money to be saved. */
  tone?: "note" | "saving";
  /** What the mark opens. */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLSpanElement>(null);
  const mark = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const id = useId();

  // Fixed to the window rather than hung from the mark, so a panel that clips
  // its overflow (the cook checklist's) cannot cut it off. Under the mark,
  // starting at its left edge and pulled in from the right of the screen; above
  // it when there is no room below, as on a phone's last rows, where the tab
  // bar covers the bottom of the window. Placed again on a scroll, a resize,
  // or the page shifting under it (prices arriving), since a fixed box does
  // not move with the page; closed once the mark is scrolled out of sight.
  useLayoutEffect(() => {
    if (!open) {
      setPlace(null);
      return;
    }
    function measure() {
      const at = mark.current?.getBoundingClientRect();
      const box = popover.current;
      if (!at || !box) return;
      const right = document.documentElement.clientWidth - EDGE - box.offsetWidth;
      const left = Math.max(EDGE, Math.min(at.left, right));
      const below = at.bottom + GAP;
      const fits = below + box.offsetHeight <= floor() - EDGE;
      const top = fits ? below : Math.max(EDGE, at.top - GAP - box.offsetHeight);
      setPlace({ top, left });
    }
    measure();
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    const shifts = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    shifts?.observe(document.body);
    const seen =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) setOpen(false);
          });
    if (mark.current) seen?.observe(mark.current);
    return () => {
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
      shifts?.disconnect();
      seen?.disconnect();
    };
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
        className={`note-mark${tone === "saving" ? " saving" : ""}`}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={toggle}
      >
        {glyph}
      </button>
      {open && (
        <span
          className="note-popover"
          id={id}
          role="note"
          ref={popover}
          // Hidden for the one frame before it is measured, not drawn in the wrong place.
          style={place ?? { visibility: "hidden" }}
        >
          {children}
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
export function NoteBadge({ id, className }: { id?: string; className?: string }) {
  return (
    <span id={id} className={className ? `note-mark ${className}` : "note-mark"} role="img" aria-label="Has a note">
      !
    </span>
  );
}
