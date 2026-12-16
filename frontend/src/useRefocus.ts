import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

type Target = () => HTMLElement | null | undefined;

/** A waiting request: where focus goes, and whether moving it may scroll the page. */
interface Request {
  target: Target;
  preventScroll: boolean;
}

/**
 * Puts keyboard focus back where an action left it. An action that unmounts
 * the control holding focus (a deleted row, a closed form, a button replaced
 * by what it did) would drop focus to the page; calling the returned function
 * names where focus goes instead.
 *
 * Each call records one pending request, replacing any earlier one. After
 * every render of the component that owns the hook, the request fires once
 * focus is on the page and `target()` returns an element that is drawn: that
 * element takes focus. While focus is still on a control the request waits,
 * since it was made before that control unmounted. It is dropped when focus
 * moves anywhere on purpose (a person, or a dialog handing focus back), when
 * a pointer is pressed (a click on blank space puts focus on the page with
 * no focusin), when its target already has focus, and when the component
 * unmounts; otherwise it would fire on some later, unrelated change.
 *
 * A request made after a keyboard press scrolls its target into view, since
 * following the control is the point. One made after a tap or a click moves
 * focus without scrolling: the view stays where the person is, though focus
 * is there for the next Tab and for assistive technology.
 *
 * The target must be drawn by a render of the component that owns the hook,
 * since only those renders look at the request; and the action that removes
 * the focused control must re-render the owner, by setting its state. A
 * target that never appears keeps the request waiting until it does, or
 * until one of the drops above.
 */
export function useRefocus(): (target: Target) => void {
  const pending = useRef<Request | null>(null);
  // Whether the last press was a pointer's (a finger, a mouse, a pen) rather than a key.
  const byPointer = useRef(false);

  useLayoutEffect(() => {
    if (!pending.current) return;
    const { target: find, preventScroll } = pending.current;
    const target = find();
    if (target && target === document.activeElement) {
      pending.current = null;
      return;
    }
    const onPage = document.activeElement === null || document.activeElement === document.body;
    if (!onPage || !target?.isConnected) return;
    pending.current = null;
    target.focus({ preventScroll });
  });

  useEffect(() => {
    const drop = () => {
      pending.current = null;
    };
    const onPointer = () => {
      byPointer.current = true;
      drop();
    };
    const onKey = () => {
      byPointer.current = false;
    };
    // Capture, so the press is known before any handler that asks for focus runs.
    document.addEventListener("focusin", drop);
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("focusin", drop);
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
      drop();
    };
  }, []);

  return useCallback((target: Target) => {
    pending.current = { target, preventScroll: byPointer.current };
  }, []);
}
