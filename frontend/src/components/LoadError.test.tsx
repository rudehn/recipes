import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LoadFailure } from "./LoadError";

/*
 * The pages' tests show that a failed load reports itself. What is left here
 * is how the server's message reads once it is set into the sentence after it:
 * one full stop, whatever the message ended with, and no claim about why.
 */

function description(message: string, showing: boolean) {
  const { unmount } = render(
    <LoadFailure what="your recipes" message={message} onRetry={() => {}} showing={showing} />,
  );
  const text = screen.getByRole(showing ? "status" : "alert").textContent ?? "";
  unmount();
  return text;
}

describe("LoadFailure", () => {
  it("does not double the stop a network error's message already has", () => {
    const text = description("Could not reach the server.", false);

    expect(text).toContain("Could not reach the server. Nothing has been lost.");
    expect(text).not.toContain("..");
  });

  it("says nothing has been lost once, and no more, on an HTTP error", () => {
    const text = description("Database is down", false);

    expect(text).toContain("Database is down. Nothing has been lost.");
    // An HTTP error means the app reached the server; saying otherwise is false.
    expect(text).not.toMatch(/could not reach the server/i);
    expect(text.match(/Nothing has been lost/g)).toHaveLength(1);
  });

  it("ignores whitespace after the message when deciding on a stop", () => {
    expect(description("Database is down.  \n", false)).toContain(
      "Database is down. Nothing has been lost.",
    );
  });

  it("counts a stop inside closing quotes or brackets as the end of a sentence", () => {
    expect(description('The server said "try later."', false)).toContain(
      'The server said "try later." Nothing has been lost.',
    );
    expect(description("Timed out (after 30s.)", false)).toContain(
      "Timed out (after 30s.) Nothing has been lost.",
    );
  });

  it("sets the message as a sentence beside data still showing", () => {
    expect(description("Database is down", true)).toContain(
      "Showing the last version that loaded. Database is down.",
    );
  });

  it("keeps its gap below beside data still showing, unless its page spaces it", () => {
    const failure = (className?: string) => (
      <LoadFailure what="your recipes" message="Down" onRetry={() => {}} showing className={className} />
    );
    const { rerender } = render(failure());
    expect(screen.getByRole("status")).toHaveClass("mb-4");

    rerender(failure(""));
    expect(screen.getByRole("status")).not.toHaveClass("mb-4");
  });
});
