import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

type Target = () => HTMLElement | null | undefined;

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
 * its target already has focus, and when the component unmounts; otherwise it
 * would fire on some later, unrelated change.
 *
 * The target must be drawn by a render of the component that owns the hook,
 * since only those renders look at the request.
 */
export function useRefocus(): (target: Target) => void {
  const pending = useRef<Target | null>(null);

  useLayoutEffect(() => {
    if (!pending.current) return;
    const target = pending.current();
    if (target && target === document.activeElement) {
      pending.current = null;
      return;
    }
    const onPage = document.activeElement === null || document.activeElement === document.body;
    if (!onPage || !target?.isConnected) return;
    pending.current = null;
    target.focus();
  });

  useEffect(() => {
    const drop = () => {
      pending.current = null;
    };
    document.addEventListener("focusin", drop);
    return () => {
      document.removeEventListener("focusin", drop);
      drop();
    };
  }, []);

  return useCallback((target: Target) => {
    pending.current = target;
  }, []);
}
