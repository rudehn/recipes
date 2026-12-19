/**
 * The tag field is the design system's Combobox: no class of the old stylesheet is left on it.
 * jsdom lays nothing out, so this checks the markup, not the pixels.
 */

import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { oldClassesIn } from "../test/screenStyles";
import { TagInput } from "./TagInput";

describe("the tag field", () => {
  it("uses no class from the old stylesheet, with two tags and the list open", async () => {
    const { baseElement, getByRole } = render(
      <TagInput
        label="Tags"
        tags={["dinner", "quick"]}
        onChange={() => {}}
        suggestions={["indian"]}
      />,
    );
    await userEvent.setup({ delay: null }).click(getByRole("combobox", { name: "Tags" }));
    expect(getByRole("listbox")).toBeInTheDocument();

    // The status line keeps `visually-hidden`, which other pages use too.
    expect(oldClassesIn(baseElement).filter((name) => name !== "visually-hidden")).toEqual([]);
  });
});
