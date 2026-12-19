import { costLabel, isFloor, money, type Costed } from "./plan";

/**
 * What a day or a meal costs to cook, as far as it is known.
 *
 * Shown plain when every ingredient is priced, and as "$6.20+" when only some
 * are: the figure is then a floor, and a bare number would read as the whole.
 * The plus is shorthand a screen reader cannot speak, so the words travel in
 * the title and the accessible name. The role is what lets that name be read
 * at all; a label on a plain span is one assistive tech may skip.
 */
export function PlanFigure({ cost, estimate = false }: { cost: Costed; estimate?: boolean }) {
  const label = costLabel(cost);
  return (
    <span className="tabular-nums" role="img" aria-label={label} title={label}>
      {estimate && "est. "}
      {money(cost.total)}
      {isFloor(cost) && "+"}
    </span>
  );
}
