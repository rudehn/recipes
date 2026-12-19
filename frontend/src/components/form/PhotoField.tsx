/**
 * The recipe's photo: a preview, and the buttons that choose, replace or remove it.
 */

import { Button, cn, Fieldset } from "@rudehn/ui";
import { useEffect, useRef, useState } from "react";

/**
 * The address of a chosen file's preview, made once per file and let go when the
 * file changes, goes, or the form closes. In an effect rather than in render, which
 * would make a new one on every keystroke in the form. Run twice under StrictMode,
 * the first is let go before the second is made, so none is left behind.
 */
function useObjectUrl(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  return url;
}

export function PhotoField({
  file,
  url,
  onChoose,
  onRemove,
}: {
  /** The photo chosen here, not yet saved. */
  file: File | null;
  /** The imported or stored photo, shown when none is chosen. */
  url: string | null;
  onChoose: (file: File | null) => void;
  onRemove: () => void;
}) {
  const chosen = useObjectUrl(file);
  const shown = file ? chosen : url;
  const hasPhoto = file !== null || url !== null;
  const input = useRef<HTMLInputElement>(null);

  return (
    <Fieldset legend="Photo">
      <div className="flex items-center gap-5 phone:flex-wrap phone:gap-3">
        {shown && (
          <img
            className="aspect-4/3 w-37 rounded-sm object-cover shadow-sm phone:w-30"
            src={shown}
            alt="Recipe preview"
          />
        )}
        {/* min-w-0: a flex item is at least as wide as its content, and the buttons'
            should shrink beside the preview, not widen the page. */}
        <div className="flex min-w-0 flex-col items-start gap-2">
          {/* The platform's file control draws a grey box and "No file chosen" in its
              own type, so it is kept for its picker and reached through a label drawn
              as one of the app's buttons. Clipped rather than hidden, the input still
              takes focus and carries the label's words as its name; the label draws the
              Button's own keyboard ring for it. */}
          <Button
            size="sm"
            variant="outline"
            render={<label />}
            className={cn(
              "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2",
              "has-[input:focus-visible]:outline-ring",
            )}
          >
            <input
              ref={input}
              type="file"
              className="sr-only"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => onChoose(e.target.files?.[0] ?? null)}
            />
            {hasPhoto ? "Replace photo" : "Choose photo"}
          </Button>
          {hasPhoto && (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                // An input that keeps its file does not report the same one chosen again.
                if (input.current) input.current.value = "";
                onRemove();
              }}
            >
              Remove photo
            </Button>
          )}
        </div>
      </div>
    </Fieldset>
  );
}
