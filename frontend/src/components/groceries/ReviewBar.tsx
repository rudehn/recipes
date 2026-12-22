import { Button, cn } from "@rudehn/ui";
import { ShoppingCart } from "lucide-react";

/**
 * On a phone, the way to the review stays under the thumb: a button fixed
 * above the tab bar and clear of the home indicator. The page keeps room for
 * it (`ReviewBarSpace`) and a toast stands above it, so it covers neither the
 * last line nor the note.
 */
export function ReviewBar({ count, onReview }: { count: number; onReview: () => void }) {
  return (
    <div
      data-slot="review-bar"
      className={cn(
        "pointer-events-none fixed z-20 font-sans tracking-normal",
        "right-(--page-gutter-right) left-(--page-gutter-left)",
        "bottom-[calc(var(--tab-bar-height)+env(safe-area-inset-bottom)+--spacing(3))]",
      )}
    >
      <Button
        variant="primary"
        className="pointer-events-auto h-12 w-full shadow-lg"
        onClick={onReview}
      >
        <ShoppingCart aria-hidden="true" />
        Review and send {count}
      </Button>
    </div>
  );
}

/**
 * Room at the foot of the page for the bar and its gap. The shell leaves
 * room for the tab bar but not for the home indicator under it, so that is
 * added here.
 */
export function ReviewBarSpace() {
  return <div aria-hidden="true" className="h-[calc(--spacing(3)+env(safe-area-inset-bottom))]" />;
}
