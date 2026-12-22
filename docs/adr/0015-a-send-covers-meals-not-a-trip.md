# 15. A send covers meals, not a trip

Accepted, December 2026.
Replaces the trip in ADR 4, 5 and 14.

## Context

What had gone to the Kroger cart was remembered by ingredient alone, until "Start a new trip" was pressed.
Nobody presses it.
Chicken breast sent in October was still held back in December as "already sent this trip", so a week's dinner arrived without its chicken.
"Have it" marks lasted the same way, some for months.

Tying both to a calendar week does not work either.
The next week is often shopped for on a Friday, Saturday or Sunday, while the current week's meals are still being cooked, and a list can cross a Monday.

## Decision

There are no trips.

- A send records, for each line, the planned meals it was for and how much each needed.
  A line is **sent** when every meal on the list that needs it is covered.
- A meal keeps what was sent for it when it moves.
  A meal taken off the plan and planned again within seven days keeps it too.
- When a meal needs more than was sent, only the rest is proposed, less what the sent packages leave over in the same calendar week.
  When the amounts cannot be compared, one more is proposed and the line says so.
- "Have it" belongs to the days of the list it was marked on, and applies to any list that shares a day with them.
- Sending an out-of-stock staple puts it in stock.
  A staple that is out of stock is always to buy, whatever was sent before.
- "I didn't get this" takes a sent line back, and the staple out of stock again.
- A send is stored before Kroger is asked.
  When the answer does not come, it stays **uncertain**: its lines are held back and the shopper is asked whether they arrived.

## Consequences

- "Sent" is still a fact about this app's request, never about the cart (ADR 4) and never "received".
- Leftovers are not carried into another calendar week: a wrong guess there leaves something out, which is the failure this replaces.
- Sends are serialised in the process, which is one process today.
