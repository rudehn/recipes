import type { ItemPrice } from "../api";
import { offerPrice } from "../price";

const money = (n: number) => `$${n.toFixed(2)}`;

/** A product's price: the shelf price struck through beside an offer, when there is one. */
export function Price({ product }: { product: Pick<ItemPrice, "regular" | "promo"> }) {
  const { regular } = product;
  const promo = offerPrice(product);
  if (promo === null) return <>{money(regular)}</>;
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
