import { useCallback, useState } from "react";

/**
 * What a dialog shows, kept while it slides out.
 *
 * A page renders a dialog only while it has something to show in it: a line
 * to price, a meal to change. Taking that away unmounted the dialog at once,
 * so it vanished instead of playing its exit. This keeps the last thing shown
 * until the dialog says its exit is over, and spreads `open` and
 * `onOpenChangeComplete` onto it:
 *
 *   const { data: line, dialog } = useDialogData(picking);
 *   {line && <ProductPickerModal line={line} {...dialog} onClose={() => setPicking(null)} />}
 *
 * The dialog must stay mounted for as long as `data` is not null, open or
 * closing, and render its Dialog with `dialogPresence(...)`: unmounted early,
 * it never reports its exit, and `data` is held for good.
 *
 * Null, undefined and false are nothing to show. Pass state, or a value that
 * keeps its identity while it is unchanged: one rebuilt on every render is
 * taken as new on every render.
 */
export function useDialogData<T>(value: T | null | undefined | false) {
  const live = value === null || value === undefined || value === false ? null : value;
  const [kept, setKept] = useState<T | null>(live);
  // Adjusting state while rendering, so the dialog never renders a frame
  // without it (react.dev, "Storing information from previous renders").
  if (live !== null && live !== kept) setKept(live);

  const onOpenChangeComplete = useCallback((open: boolean) => {
    if (!open) setKept(null);
  }, []);

  return {
    /** What to show: the live value while open, the last one while closing. */
    data: live ?? kept,
    dialog: { open: live !== null, onOpenChangeComplete },
  };
}

/** The props `useDialogData` gives a dialog; a dialog rendered without them is open. */
export interface DialogPresence {
  open?: boolean;
  onOpenChangeComplete?: (open: boolean) => void;
}

/**
 * A Dialog's props for its presence: open, told when its transition ends,
 * and inert while it closes. A closing sheet is still on screen for its
 * slide; inert, a second tap on what closed it (Remove, Save, a row) lands
 * nowhere rather than doing it again, and the keyboard cannot reach it.
 */
export function dialogPresence({ open = true, onOpenChangeComplete }: DialogPresence) {
  return { open, onOpenChangeComplete, ...(!open && { inert: "" }) };
}
