import { type MutableRefObject, useCallback, useEffect, useLayoutEffect, useRef } from "react";

/** Where a request sends focus, looked up when it fires. */
export type Target = () => HTMLElement | null | undefined;

/** A waiting request: where focus goes, and whether moving it may scroll the page. */
interface Request {
  target: Target;
  preventScroll: boolean;
}

/**
 * Whether the last press anywhere in the app was a pointer's (a finger, a
 * mouse, a pen) rather than a key's. Kept once for the whole app, so a hook
 * that mounts after a tap opened its page knows it was a tap.
 *
 * A click says which it was by its `detail`: a real tap or click counts 1 or
 * more, while a key's click, a screen reader's (browse-mode Enter, VO-Space)
 * and Voice Control's count 0, with no pointerdown before them. A click a
 * control sends on from a tap (Base UI's Switch clicks its hidden checkbox,
 * with a detail of 0) is part of that tap, so a detail-0 click during a
 * pointer's click, before the next task, does not count. Capture, so the
 * press is known before any handler that asks for focus runs.
 */
let byPointer = false;
let pointerClicking = false;
if (typeof document !== "undefined") {
  const pointer = (by: boolean) => () => {
    byPointer = by;
  };
  document.addEventListener("pointerdown", pointer(true), true);
  document.addEventListener("keydown", pointer(false), true);
  document.addEventListener(
    "click",
    (event) => {
      if (event.detail > 0) {
        byPointer = true;
        pointerClicking = true;
        setTimeout(() => {
          pointerClicking = false;
        });
      } else if (!pointerClicking) {
        byPointer = false;
      }
    },
    true,
  );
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
 * A request made after a keyboard press, or a click with no pointer behind
 * it (assistive technology), scrolls its target into view, since following
 * the control is the point. One made after a tap or a click moves focus
 * without scrolling: the view stays where the person is, though focus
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
    // Capture, so a press drops a request before any handler can make a new one.
    document.addEventListener("focusin", drop);
    document.addEventListener("pointerdown", drop, true);
    return () => {
      document.removeEventListener("focusin", drop);
      document.removeEventListener("pointerdown", drop, true);
      drop();
    };
  }, []);

  return useCallback((target: Target) => {
    pending.current = { target, preventScroll: byPointer };
  }, []);
}

/**
 * A ref callback that keeps its element in `map` under `key` while it is
 * drawn, so a request can find a row's control by the row.
 */
export function kept<K, E extends HTMLElement>(map: MutableRefObject<Map<K, E>>, key: K) {
  return (el: E | null) => {
    if (el) map.current.set(key, el);
    else map.current.delete(key);
  };
}

/**
 * Where focus goes once the row at `at` in `keys` is gone: the control of
 * the row after it, else of the one before it, else `fallback` (what stands
 * in for the list once none is left).
 */
export function neighbour<K>(
  keys: readonly K[],
  at: number,
  controls: { readonly current: ReadonlyMap<K, HTMLElement> },
  fallback: Target,
): Target {
  const after = keys[at + 1];
  const before = at > 0 ? keys[at - 1] : undefined;
  return () =>
    (after !== undefined && controls.current.get(after)) ||
    (before !== undefined && controls.current.get(before)) ||
    fallback();
}
