/**
 * The classes of a list in a card: rows divided by the border token, the
 * list's own box set (preflight is off), and no rule above the first row or
 * below the last, so the card's padding closes it. Each row passes
 * `py-2 first:pt-0 last:pb-0`; rows whose visible controls are 44px tall, or
 * two lines, use `py-3`.
 */
export const CARD_LIST = "m-0 flex list-none flex-col divide-y divide-border p-0";
