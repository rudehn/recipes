import type { ItemPrice } from "../api";

const money = (n: number) => `$${n.toFixed(2)}`;

/**
 * A product's price: the shelf price struck through beside an offer, when
 * there is one. A promo of nothing, or of no less than the shelf price, is no
 * offer, whatever the store sent.
 */
export function Price({ product }: { product: Pick<ItemPrice, "regular" | "promo"> }) {
  const { regular, promo } = product;
  if (promo === null || promo <= 0 || promo >= regular) return <>{money(regular)}</>;
  return (
    <>
      <s>
        <span className="sr-only">was </span>
        {money(regular)}
      </s>{" "}
      <span className="text-success-text">{money(promo)} with offer</span>
    </>
  );
}
