/**
 * The classes the design-system components always render, which the
 * stylesheet's "Design-system markup beside the old element rules" section
 * keys on, and the design-system behaviour that replaced rules of our own.
 *
 * Preflight is off, so the old element rules still reach design-system markup;
 * each rule in that section steps around a component by one of these classes.
 * A design-system upgrade that renamed one would quietly let the old rule back
 * in, so the class is pinned here, where the upgrade fails a test instead of a
 * screen.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

import {
  Badge,
  Button,
  Card,
  CardHeader,
  Chip,
  Dialog,
  EmptyState,
  Fieldset,
  Input,
  PageHeader,
  Textarea,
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
  it("carries the pressed state the old tap dimming steps around", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toHaveClass("active:translate-y-px");
  });

  it("keeps its label on one line, as the old button did", () => {
    render(<Button>Start cooking</Button>);
    expect(screen.getByRole("button", { name: "Start cooking" })).toHaveClass("whitespace-nowrap");
  });
});

describe("a design-system title", () => {
  it("carries the class the old heading rule steps around", () => {
    render(
      <Card as="section">
        <CardHeader title="Pantry" />
      </Card>,
    );
    expect(screen.getByRole("heading", { name: "Pantry" })).toHaveClass("tracking-tight");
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
 * A card's tags are Badges in a row of the card's own: the row's rules reach
 * each one as a child, and TagChips measures the name inside the first.
 */
describe("a design-system Badge", () => {
  it("is the element given the class and title, its content its children", () => {
    render(
      <div className="card-tags">
        <Badge variant="success" icon={false} className="spare" title="spicy, weeknight">
          <span className="card-tag-name">chinese</span>
        </Badge>
      </div>,
    );
    const badge = screen.getByTitle("spicy, weeknight");
    expect(badge).toHaveClass("spare");
    expect(badge.parentElement).toHaveClass("card-tags");
    // No icon ahead of the name, so the badge's label (its own span) is the first child, holding the name.
    expect(badge.firstElementChild).toContainElement(screen.getByText("chinese"));
    expect(screen.getByText("chinese")).toHaveClass("card-tag-name");
  });
});

/**
 * A token's remove button is a child of the Chip given the token's class,
 * which the phone rule reaches to give it a 32px target.
 */
describe("a design-system Chip", () => {
  it("holds its remove button as a child of the element given the class", () => {
    render(
      <Chip className="tag-input-token" removeLabel="Remove dinner" onRemove={() => {}}>
        <span>dinner</span>
      </Chip>,
    );
    const remove = screen.getByRole("button", { name: "Remove dinner" });
    expect(remove.parentElement).toHaveClass("tag-input-token");
    // 20px, which the phone rule's 6px reach makes 32.
    expect(remove).toHaveClass("size-5");
  });
});

/**
 * A page's header keeps the old page head's phone placing: its actions on a
 * line of their own, the buttons sharing it.
 */
describe("a design-system PageHeader", () => {
  it("holds its actions in one wrapper, a child of the header, which the phone rule stretches", () => {
    render(
      <PageHeader
        className="page-header"
        title="Recipes"
        actions={<div className="page-actions"><Button>New recipe</Button></div>}
      />,
    );
    const header = screen.getByRole("heading", { name: "Recipes" }).closest("header");
    expect(header).toHaveClass("page-header");
    const actions = header!.querySelector(".page-actions")!;
    expect(actions.parentElement!.parentElement).toBe(header);
  });

  it("wraps its actions under the title, and a long title inside the page", () => {
    render(<PageHeader title="Recipes" actions={<Button>New recipe</Button>} />);
    const title = screen.getByRole("heading", { name: "Recipes" });
    expect(title.closest("header")).toHaveClass("flex-wrap");
    expect(title).toHaveClass("wrap-anywhere");
  });

  it("titles the page with the class the old heading rule steps around", () => {
    render(<PageHeader title="Recipes" />);
    expect(screen.getByRole("heading", { level: 1, name: "Recipes" })).toHaveClass("tracking-tight");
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
    // .modal-search reaches up by --legacy-space-4 to sit flush with this.
    render(<Dialog open title="Merge">Words</Dialog>);
    const body = (await screen.findByText("Words")).closest('[data-slot="dialog-body"]');
    expect(body).toHaveClass("py-1");
  });

  it("titles itself with the class the old heading rule steps around", async () => {
    render(<Dialog open title="Merge">Words</Dialog>);
    expect(await screen.findByRole("heading", { name: "Merge" })).toHaveClass("tracking-tight");
  });
});

describe("design-system text controls", () => {
  it("carry the class the old input rules step around", () => {
    render(
      <>
        <Input aria-label="One" />
        <Textarea aria-label="Two" />
      </>,
    );
    expect(screen.getByRole("textbox", { name: "One" })).toHaveClass("text-control");
    expect(screen.getByRole("textbox", { name: "Two" })).toHaveClass("text-control");
  });
});

describe("a design-system fieldset", () => {
  it("carries the class the fieldset rule keys on", () => {
    render(
      <Fieldset legend="Photo">
        <span />
      </Fieldset>,
    );
    const group = screen.getByRole("group", { name: "Photo" });
    expect(group.tagName).toBe("FIELDSET");
    expect(group).toHaveClass("min-w-0");
  });

  it("writes its error in a paragraph with the class the paragraph rule keys on", () => {
    render(
      <Fieldset legend="Photo" error="Choose a smaller photo.">
        <span />
      </Fieldset>,
    );
    const error = screen.getByText("Choose a smaller photo.");
    expect(error.tagName).toBe("P");
    expect(error).toHaveClass("text-destructive-text");
  });
});

describe("an empty state", () => {
  it("writes its description in a paragraph with the class the paragraph rule keys on", () => {
    render(<EmptyState title="Nothing to buy" description="Plan some meals." />);
    expect(screen.getByText("Plan some meals.").tagName).toBe("P");
    expect(screen.getByText("Plan some meals.")).toHaveClass("text-muted-foreground");
  });

  it("titles itself with the class the old heading rule steps around", () => {
    render(<EmptyState title="Nothing to buy" />);
    expect(screen.getByRole("heading", { name: "Nothing to buy" })).toHaveClass("tracking-tight");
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
    // The old 16px touch rule loses to a design-system control's text-control
    // utility; the 16px comes from the tokens' own touch block instead.
    const touch = tokensTouchBlock();
    const size = touch.match(/--control-font-size:\s*([\d.]+)rem/);
    expect(size).not.toBeNull();
    expect(Number(size![1])).toBeGreaterThanOrEqual(1);
  });
});
