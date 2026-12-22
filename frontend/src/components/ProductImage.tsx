import { useState } from "react";

/**
 * Kroger's small picture of a package, beside its description.
 *
 * Descriptions run together - "Kroger® Boneless Skinless Chicken Breast" and
 * "Simple Truth® Boneless Skinless Chicken Breast" - and a picture tells the
 * bag on the shelf apart at a glance. Decorative to a screen reader, since
 * the description beside it already says what it is. Absent rather than a
 * broken frame when there is no picture, or it fails to load.
 */
export function ProductImage({ src }: { src?: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  return (
    <img
      // Square and fixed, whatever Kroger sends, so a row of them is a tidy column.
      className="size-10 flex-none rounded-lg border border-solid border-border/70 bg-card object-contain"
      src={src}
      alt=""
      width={40}
      height={40}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
