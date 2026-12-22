/**
 * The design-system markup the app's own CSS and layout lean on, and the
 * design-system behaviour that replaced rules of our own.
 *
 * A design-system upgrade that renamed one of these would quietly change a
 * screen, so each is pinned here, where the upgrade fails a test instead.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

import {
  Button,
  CardHeader,
  Dialog,
  PageHeader,
} from "@rudehn/ui";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

/**
 * The tokens' touch block, braces balanced, so an assertion about it cannot
 * be met by a rule that follows it.
 */
function tokensTouchBlock(): string {
  const theme = readFileSync(
    createRequire(import.meta.url).resolve("@rudehn/tokens/theme.css"),
    "utf8",
  );
  const start = theme.indexOf("@media (pointer: coarse)");
  expect(start, "the tokens have no touch block").toBeGreaterThan(-1);
  const open = theme.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < theme.length; i++) {
    if (theme[i] === "{") depth++;
    else if (theme[i] === "}" && --depth === 0) return theme.slice(open + 1, i);
  }
  throw new Error("Unbalanced braces in the tokens' touch block");
}

describe("a design-system Button", () => {
  it("carries the pressed state app.css's tap dimming steps around", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toHaveClass("active:translate-y-px");
  });

  it("keeps its label on one line, as the old button did", () => {
    render(<Button>Start cooking</Button>);
    expect(screen.getByRole("button", { name: "Start cooking" })).toHaveClass("whitespace-nowrap");
  });
});

describe("a card's header", () => {
  // The recipe page sets Ingredients (a Stepper beside its title) next to
  // Instructions (a title alone); both headers must be one control tall.
  it("gives a lone title a control-tall header, so cards side by side line up", () => {
    render(<CardHeader title="Instructions" />);
    const header = screen.getByRole("heading", { name: "Instructions" }).parentElement?.parentElement;
    expect(header).toHaveClass("min-h-(--control-height)", "items-center");
  });
});

/**
 * The old dialog's own rules put its words on the header's edges, scrolling
 * inside it, and kept a phone sheet's last row clear of the home indicator.
 * The design system's Dialog does all three itself.
 */
describe("a dialog", () => {
  it("is a sheet on a phone, its last row clear of the home indicator", async () => {
    render(<Dialog open title="Merge">Words</Dialog>);
    const dialog = await screen.findByRole("dialog", { name: "Merge" });
    expect(dialog.className).toContain("max-sm:pb-[calc(var(--space-6)+env(safe-area-inset-bottom))]");
    expect(readFileSync(resolve(process.cwd(), "index.html"), "utf8")).toMatch(/name="viewport"[^>]*viewport-fit=cover/);
  });

  it("scrolls its words inside the dialog, on the header's edges", async () => {
    render(<Dialog open title="Merge">Words</Dialog>);
    const body = (await screen.findByText("Words")).closest('[data-slot="dialog-body"]');
    expect(body).toHaveClass("overflow-y-auto", "px-6");
  });

  it("pads its body 4px top and bottom, which a picker's held search takes in", async () => {
    // PICKER_SEARCH reaches up by 4px (-top-1) to sit flush with this.
    render(<Dialog open title="Merge">Words</Dialog>);
    const body = (await screen.findByText("Words")).closest('[data-slot="dialog-body"]');
    expect(body).toHaveClass("py-1");
  });
});

describe("a design-system PageHeader", () => {
  it("wraps its actions under the title, and a long title inside the page", () => {
    render(<PageHeader title="Recipes" actions={<Button>New recipe</Button>} />);
    const title = screen.getByRole("heading", { name: "Recipes" });
    expect(title.closest("header")).toHaveClass("flex-wrap");
    expect(title).toHaveClass("wrap-anywhere");
  });
});

/**
 * A button that cannot be pressed has to look it, or an empty import box's
 * "Import" reads as ready to go. One waiting on something else keeps its focus,
 * so it can still say why, and is drawn the same. Since @rudehn/ui 0.7.1 the
 * faded look is drawn in colour (fill and edge at half strength, the label
 * halfway to the page) rather than by opacity, which faded the focus ring too.
 */
describe("a disabled button", () => {
  const halfFill = "bg-[color:color-mix(in_srgb,var(--button-fill)_50%,transparent)]";
  const halfInk = "text-[color:color-mix(in_srgb,var(--button-ink)_50%,var(--background))]";

  it("is drawn faded, disabled or aria-disabled", () => {
    render(
      <>
        <Button disabled>Off</Button>
        <Button aria-disabled="true">Waiting</Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "Off" })).toHaveClass(
      `disabled:${halfFill}`,
      `disabled:${halfInk}`,
      "disabled:pointer-events-none",
    );
    expect(screen.getByRole("button", { name: "Waiting" })).toHaveClass(
      `aria-disabled:${halfFill}`,
      `aria-disabled:${halfInk}`,
    );
  });

  it("neither lights up nor presses in", () => {
    render(
      <Button variant="outline" aria-disabled="true">
        Waiting
      </Button>,
    );
    expect(screen.getByRole("button", { name: "Waiting" })).toHaveClass(
      `aria-disabled:hover:${halfFill}`,
      "aria-disabled:active:translate-y-0",
    );
  });
});

/**
 * The phone rules that made every button and icon button a full tap tall
 * belonged to the old buttons; the design system's touch size replaces them.
 */
describe("controls on a touch screen", () => {
  it("are a full tap tall at the default density, size sm included", () => {
    const touch = tokensTouchBlock();
    expect(touch).toMatch(/--control-height:\s*2\.75rem/);
    expect(touch).toMatch(/--control-height-compact:\s*2\.75rem/);
  });

  it("write their text at 16px at least, so iOS does not zoom the page into a focused field", () => {
    // The 16px comes from the tokens' own touch block.
    const touch = tokensTouchBlock();
    const size = touch.match(/--control-font-size:\s*([\d.]+)rem/);
    expect(size).not.toBeNull();
    expect(Number(size![1])).toBeGreaterThanOrEqual(1);
  });
});
