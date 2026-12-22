# 14. "Have it" is the only mark

Accepted, December 2026.
Superseded in part by ADR 15: "Have it" belongs to days, and "Start a new trip" is gone.
Replaces the tick from ADR 5.

## Context

ADR 5 gave a grocery line two marks: the tick, `bought` ("in the trolley, still paid for"), and `have` ("enough at home").
In use the two did the same job.
Both took a line off what was still to get, both kept it out of the Kroger cart, and the owner reached for "Have it" every time.
The difference between them, whether the estimate still counts the line, was not one anyone was reading the list for.
A checkbox and a button on every row, meaning nearly the same thing, made each row ask a question nobody had.

## Decision

A line carries one mark, `have`, set and cleared by the row's "Have it" button.
The checkbox is gone, and so is the `bought` status: the API refuses it.
Lines ticked before this were migrated to `have`, which keeps them out of the cart as the tick did.

Everything else ADR 5 decided stands: the mark lives in `grocery_checks` for one trip, a marked line stays in place, dimmed and still priced, it restocks a pantry-tracked staple, and "Start a new trip" clears it.

## Consequences

- A line marked mid-shop is left out of the estimate, where a tick used to keep it in.
  The estimate is read before a trip, when nothing is marked yet, so this changes nothing anyone uses.
- The status column stays a string rather than becoming a flag, so a second mark, if one is ever wanted, is a value and not a migration.
