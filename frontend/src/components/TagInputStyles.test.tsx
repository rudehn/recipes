/**
 * The tag input's tokens drawn in Tailwind. jsdom lays nothing out, so the
 * classes stand in for a browser's measurements; the reach was checked in
 * one too, on a coarse pointer at a phone's width and an iPad's.
 */

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TagInput } from "./TagInput";

describe("a tag input's token", () => {
  it("cuts the Chip's 44px touch reach to 32px, so one token's x never takes the next one's taps", () => {
    render(<TagInput label="Tags" tags={["dinner", "quick"]} onChange={() => {}} suggestions={[]} />);

    const token = screen.getByRole("button", { name: "Remove dinner" }).parentElement;
    // Important: the Chip's own reach is a utility on the button, as specific as this.
    expect(token).toHaveClass("[&>button]:pointer-coarse:after:-inset-1.5!");
  });
});
