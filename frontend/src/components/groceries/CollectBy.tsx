import { ToggleGroup } from "@rudehn/ui";

import type { Modality } from "../../api";

const WAYS: { value: Modality; label: string }[] = [
  { value: "PICKUP", label: "Pickup" },
  { value: "DELIVERY", label: "Delivery" },
];

/** How the order is to reach the house. Kroger takes it with each item sent. */
export function CollectBy({
  value,
  onChange,
}: {
  value: Modality;
  onChange: (value: Modality) => void;
}) {
  return (
    <ToggleGroup
      label="Collect by"
      className="w-fit"
      value={value}
      onValueChange={onChange}
      options={WAYS}
    />
  );
}
