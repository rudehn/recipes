import { Stepper } from "@rudehn/ui";

/** The most of one product a single send will order; the server's cap too. */
const MAX_QUANTITY = 99;

/**
 * How many of a product go to the Kroger cart, with a button either side.
 *
 * Shared by the grocery list's review and a pasted list's, because it is the
 * same control doing the same job: the count is the one number on the line
 * that becomes a real order, so it is always shown and always the shopper's
 * to change.
 */
export function CartStepper({
  name,
  quantity,
  onChange,
}: {
  name: string;
  quantity: number;
  onChange: (next: number) => void;
}) {
  return (
    <Stepper
      label={`How many ${name}`}
      decrementLabel={`Fewer ${name}`}
      incrementLabel={`More ${name}`}
      suffix="×"
      min={1}
      max={MAX_QUANTITY}
      value={quantity}
      // Cleared on the way to another number, the last count stands.
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
      className="shrink-0"
    />
  );
}
