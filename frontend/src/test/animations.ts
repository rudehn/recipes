import { onTestFinished } from "vitest";

/**
 * Holds every dialog's transition until `finish` is called.
 *
 * jsdom runs no animations, so a closing Dialog unmounts at once and the
 * moment between a sheet's Close and its unmounting - the one a fast second
 * tap lands in - never exists in a test. Base UI waits on the elements'
 * `getAnimations()`; one that never finishes keeps the dialog closing.
 */
export function holdAnimations(): { finish: () => void } {
  let finish!: () => void;
  const finished = new Promise<void>((done) => (finish = done));
  const had = Object.getOwnPropertyDescriptor(Element.prototype, "getAnimations");
  Object.defineProperty(Element.prototype, "getAnimations", {
    configurable: true,
    value: () => [{ finished }],
  });
  onTestFinished(() => {
    finish();
    if (had) Object.defineProperty(Element.prototype, "getAnimations", had);
    else delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
  });
  return { finish };
}
