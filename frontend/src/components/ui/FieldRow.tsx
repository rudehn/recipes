import type { ReactNode } from "react";

/** Fields sitting side by side until the screen is too narrow for it. */
export function FieldRow({ children }: { children: ReactNode }) {
  return <div className="field-row">{children}</div>;
}
