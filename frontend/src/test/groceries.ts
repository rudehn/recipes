/** Finding things on the Groceries page the way a shopper does. */

import { screen } from "@testing-library/react";

/** The line's one mark, a toggle. */
export function haveIt(name: string): HTMLElement {
  return screen.getByRole("button", { name: `Have it: ${name}` });
}

/** The line itself: its name, amounts, product and mark. */
export function line(name: string): HTMLElement {
  return haveIt(name).closest("li")!;
}

/** Waits for the line, which is there once the list has loaded. */
export async function findLine(name: string): Promise<HTMLElement> {
  return (await screen.findByRole("button", { name: `Have it: ${name}` })).closest("li")!;
}

/** The heading's line under "Groceries": what there is to buy, and for which days. */
export function summary(): string {
  return screen.getByRole("heading", { level: 1, name: "Groceries" }).nextElementSibling!
    .textContent!;
}
