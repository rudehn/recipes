import { act, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RecipePhoto, RecipePickerModal, TagChips, TimeChips } from "./RecipeBits";
import { HttpError, mockBackend, type MockRequest } from "../test/backend";
import { page, recipe, recipeSummary } from "../test/fixtures";
import { renderInRouter } from "../test/render";

describe("TimeChips", () => {
  it("adds prep and cook into one total", async () => {
    render(<TimeChips recipe={{ prep_minutes: 10, cook_minutes: 20, servings: 4 }} />);

    // The clock is drawn, not read: the time says "30 min" aloud.
    // The badge's label sits in its own span, so the icon is beside it in the badge.
    const badge = screen.getByText("30 min").parentElement;
    expect(badge?.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("Serves 4")).toBeInTheDocument();
  });

  it("counts the half of the time that was stated", async () => {
    render(<TimeChips recipe={{ prep_minutes: null, cook_minutes: 20, servings: null }} />);

    expect(screen.getByText("20 min")).toBeInTheDocument();
    expect(screen.queryByText(/Serves/)).not.toBeInTheDocument();
  });

  it("shows no chip at all when neither time is known", async () => {
    // "0 min" would be a claim the recipe never made.
    render(<TimeChips recipe={{ prep_minutes: null, cook_minutes: null, servings: null }} />);

    expect(screen.queryByText(/min/)).not.toBeInTheDocument();
  });
});

describe("TagChips", () => {
  /**
   * The tags a reader sees, by their text: the ones not given up to the
   * count, which wait out of sight to be measured.
   */
  function shown(): string[] {
    const row = document.querySelector(".card-tags")!;
    return [...row.children]
      .filter((badge) => !badge.classList.contains("spare"))
      .map((badge) => badge.textContent ?? "");
  }

  /**
   * Lay the card out as a browser would, which jsdom never does: a badge 10px
   * a character plus 20px of padding, found by its text (a tag's name, or the
   * "+N" count), on a line `line` wide.
   */
  function layout(line: number, tags: readonly string[]) {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      const text = this.textContent ?? "";
      const badge = this.parentElement?.classList.contains("card-tags") ?? false;
      return badge && (tags.includes(text) || /^\+\d+$/.test(text)) ? text.length * 10 + 20 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("card-tags") ? line : 0;
    });
  }

  afterEach(() => vi.restoreAllMocks());

  it("names the first three tags and counts the rest", () => {
    render(<TagChips tags={["chinese", "dinner", "noodles", "spicy", "weeknight"]} />);

    expect(shown()).toEqual(["chinese", "dinner", "noodles", "+2"]);
    expect(screen.getByTitle("spicy, weeknight")).toHaveTextContent(/^\+2$/);
  });

  it("gives a chip that would wrap up to the count instead", () => {
    // 90 + 80 + 90 and a 40px count is 300; the line is 220, which holds
    // two chips and the count.
    const tags = ["chinese", "dinner", "noodles", "spicy"];
    layout(220, tags);
    render(<TagChips tags={tags} />);

    expect(shown()).toEqual(["chinese", "dinner", "+2"]);
    expect(screen.getByTitle("noodles, spicy")).toHaveTextContent(/^\+2$/);
  });

  it("counts a tag it had no room for even when there were only three", () => {
    const tags = ["chinese", "dinner", "noodles"];
    layout(250, tags);
    render(<TagChips tags={tags} />);

    expect(shown()).toEqual(["chinese", "dinner", "+1"]);
  });

  it("is nothing at all for a recipe with no tags", () => {
    const { container } = render(<TagChips tags={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("RecipePhoto", () => {
  it("shows the photo, labelled with the recipe title", async () => {
    render(<RecipePhoto recipe={{ image_filename: "abc.jpg", title: "Banana bread" }} />);

    const img = screen.getByAltText("Banana bread");
    expect(img).toHaveAttribute("src", "/api/images/abc.jpg");
  });

  it("falls back to a placeholder that screen readers skip", async () => {
    const { container } = render(
      <RecipePhoto recipe={{ image_filename: null, title: "Banana bread" }} />,
    );

    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(container.querySelector(".photo-placeholder")).toHaveAttribute("aria-hidden");
  });
});

describe("RecipePickerModal", () => {
  const curry = recipeSummary({ id: 1, title: "Weeknight chicken curry" });
  const bread = recipeSummary({ id: 2, title: "Banana bread" });

  function renderPicker(overrides: { onPick?: () => void; onClose?: () => void } = {}) {
    const onPick = overrides.onPick ?? vi.fn();
    const onClose = overrides.onClose ?? vi.fn();
    const rendered = renderInRouter(
      <RecipePickerModal title="Add to dinner" onPick={onPick} onClose={onClose} />,
    );
    return { ...rendered, onPick, onClose };
  }

  it("lists the recipes to choose from", async () => {
    mockBackend({ "GET /api/recipes": page([curry, bread]) });
    renderPicker();

    expect(await screen.findByRole("button", { name: /Weeknight chicken curry/ })).toBeVisible();
    expect(screen.getByRole("button", { name: /Banana bread/ })).toBeVisible();
  });

  it("narrows the list through the server as the cook types", async () => {
    const backend = mockBackend({
      "GET /api/recipes": (req: MockRequest) =>
        page(req.searchParams.get("q") === "banana" ? [bread] : [curry, bread]),
    });
    const { user } = renderPicker();
    await screen.findByRole("button", { name: /Weeknight chicken curry/ });

    // Escape puts the suggestions away, which are all that is read while open,
    // and leaves the picker open.
    await user.type(screen.getByRole("combobox", { name: "Search recipes" }), "banana{Escape}");

    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: /Weeknight chicken curry/ }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: /Banana bread/ })).toBeVisible();
    expect(backend.requestsTo("GET /api/recipes").at(-1)!.searchParams.get("q")).toBe("banana");
  });

  it("asks for a screenful at a time rather than every recipe", async () => {
    const backend = mockBackend({ "GET /api/recipes": page([curry]) });
    renderPicker();
    await screen.findByRole("button", { name: /Weeknight chicken curry/ });

    const perPage = backend.requestsTo("GET /api/recipes")[0].searchParams.get("per_page");
    expect(Number(perPage)).toBeGreaterThan(0);
  });

  it("asks for a narrower search rather than paging through the rest", async () => {
    // A modal with page numbers would be a worse way to find a recipe than
    // typing two more letters.
    mockBackend({ "GET /api/recipes": page([curry], { total: 4 }) });
    renderPicker();

    expect(await screen.findByText(/3 more matches - keep typing to narrow/)).toBeInTheDocument();
  });

  it("counts a single hidden match in the singular", async () => {
    mockBackend({ "GET /api/recipes": page([curry], { total: 2 }) });
    renderPicker();

    expect(await screen.findByText(/1 more match - keep typing to narrow/)).toBeInTheDocument();
  });

  it("says when nothing matches", async () => {
    mockBackend({
      "GET /api/recipes": (req: MockRequest) => (req.searchParams.get("q") ? page([]) : page([curry])),
    });
    const { user } = renderPicker();
    await screen.findByRole("button", { name: /Weeknight chicken curry/ });

    await user.type(screen.getByRole("combobox", { name: "Search recipes" }), "kohlrabi");

    expect(await screen.findByText("No recipes found.")).toBeInTheDocument();
  });

  it("hands back the recipe that was picked", async () => {
    mockBackend({ "GET /api/recipes": page([curry, bread]) });
    const onPick = vi.fn();
    const { user } = renderPicker({ onPick });
    await screen.findByRole("button", { name: /Banana bread/ });

    await user.click(screen.getByRole("button", { name: /Banana bread/ }));

    expect(onPick).toHaveBeenCalledWith(bread);
  });

  it("closes on the close button, the backdrop, and Escape", async () => {
    mockBackend({ "GET /api/recipes": page([curry]) });
    const onClose = vi.fn();
    const { user } = renderPicker({ onClose });
    await screen.findByRole("button", { name: /Weeknight chicken curry/ });

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(2);

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("closes the search's suggestions on Escape, and not the picker", async () => {
    mockBackend({ "GET /api/recipes": page([curry]) });
    const onClose = vi.fn();
    const { user } = renderPicker({ onClose });
    await screen.findByRole("button", { name: /Weeknight chicken curry/ });

    await user.type(screen.getByRole("combobox", { name: "Search recipes" }), "cur");
    expect(screen.getByRole("combobox", { name: "Search recipes" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await user.keyboard("{Escape}");

    expect(screen.getByRole("combobox", { name: "Search recipes" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("searches by the tags and ingredients the Recipes page does", async () => {
    const backend = mockBackend({
      "GET /api/recipes": page([curry]),
      "GET /api/recipes/suggest": {
        ingredients: [{ key: "chicken", name: "chicken", count: 3 }],
        tags: [],
        recipes: [],
      },
    });
    const { user } = renderPicker();
    await screen.findByRole("button", { name: /Weeknight chicken curry/ });

    await user.type(screen.getByRole("combobox", { name: "Search recipes" }), "chick");
    await user.click(await screen.findByRole("option", { name: /chicken/ }));

    await waitFor(() =>
      expect(backend.requestsTo("GET /api/recipes").at(-1)!.searchParams.getAll("ingredient")).toEqual(
        ["chicken"],
      ),
    );
  });

  it("picks a recipe chosen from the suggestions", async () => {
    mockBackend({
      "GET /api/recipes": page([curry, bread]),
      "GET /api/recipes/suggest": { ingredients: [], tags: [], recipes: [{ id: 2, title: "Banana bread" }] },
      "GET /api/recipes/:id": recipe({ id: 2, title: "Banana bread" }),
    });
    const onPick = vi.fn();
    const { user } = renderPicker({ onPick });
    await screen.findByRole("button", { name: /Banana bread/ });

    await user.type(screen.getByRole("combobox", { name: "Search recipes" }), "bana");
    await user.click(await screen.findByRole("option", { name: "Banana bread" }));

    await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1));
    expect(onPick.mock.calls[0][0]).toMatchObject({ id: 2, title: "Banana bread" });
  });

  it("stays open when the modal itself is clicked", async () => {
    // The backdrop closes on click; the dialog on top of it must not.
    mockBackend({ "GET /api/recipes": page([curry]) });
    const onClose = vi.fn();
    const { user } = renderPicker({ onClose });
    await screen.findByRole("button", { name: /Weeknight chicken curry/ });

    await user.click(screen.getByRole("dialog"));

    expect(onClose).not.toHaveBeenCalled();
  });

  it("stops listening for Escape once it is gone", async () => {
    // A listener left behind would close the next dialog.
    mockBackend({ "GET /api/recipes": page([curry]) });
    const onClose = vi.fn();
    const { user, unmount } = renderPicker({ onClose });
    await screen.findByRole("button", { name: /Weeknight chicken curry/ });

    unmount();
    await user.keyboard("{Escape}");

    expect(onClose).not.toHaveBeenCalled();
  });

  it("is a dialog assistive tech can name, with the page behind it hidden", async () => {
    mockBackend({ "GET /api/recipes": page([curry]) });
    const { container } = renderPicker();

    await screen.findByRole("dialog", { name: "Add to dinner" });

    // Modal: what is behind it is out of reach until it closes.
    expect(container).toHaveAttribute("aria-hidden", "true");
  });

  it("keeps its search on the dialog's own ground, covering the rows that scroll under it", async () => {
    // The search is held at the top of the scrolling body (styles.test.ts);
    // without a ground of its own the rows would show through it.
    mockBackend({ "GET /api/recipes": page([curry]) });
    renderPicker();

    const box = await screen.findByRole("combobox", { name: "Search recipes" });
    expect(box.closest(".modal-search")).toHaveClass("bg-popover");
  });

  it("moves focus to the box the cook came here to type in", async () => {
    mockBackend({ "GET /api/recipes": page([curry]) });
    renderPicker();

    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Search recipes" })).toHaveFocus(),
    );
  });

  it("puts focus back where it was when it closes", async () => {
    // Without the restore, dismissing the picker drops focus onto <body> and a
    // keyboard user starts again from the top of the page.
    mockBackend({ "GET /api/recipes": page([curry]) });

    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open picker</button>
          {open && (
            <RecipePickerModal
              title="Add to dinner"
              onPick={vi.fn()}
              onClose={() => setOpen(false)}
            />
          )}
        </>
      );
    }

    const { user } = renderInRouter(<Harness />);
    const trigger = screen.getByRole("button", { name: "Open picker" });

    await user.click(trigger);
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");

    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("keeps focus in the box when the page behind it renders again", async () => {
    // A page passes a new onClose every render; taking each one as a new
    // dialog handed focus back to the trigger and then to the Close button.
    mockBackend({ "GET /api/recipes": page([curry]) });
    let renderAgain!: () => void;
    function Page() {
      const [open, setOpen] = useState(false);
      const [, setCount] = useState(0);
      renderAgain = () => setCount((n) => n + 1);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open picker</button>
          {open && <RecipePickerModal title="Add to dinner" onPick={vi.fn()} onClose={() => {}} />}
        </>
      );
    }
    const { user } = renderInRouter(<Page />);
    await user.click(screen.getByRole("button", { name: "Open picker" }));
    const box = screen.getByRole("combobox", { name: "Search recipes" });
    await waitFor(() => expect(box).toHaveFocus());

    act(() => renderAgain());

    expect(box).toHaveFocus();
  });

  it("keeps Tab inside the dialog", async () => {
    // Tabbing out of a modal leaves the user driving a page they cannot see.
    mockBackend({ "GET /api/recipes": page([curry, bread]) });
    const { user } = renderPicker();
    const last = await screen.findByRole("button", { name: /Banana bread/ });
    const close = screen.getByRole("button", { name: "Close" });

    last.focus();
    await user.tab();
    expect(close).toHaveFocus();

    await user.tab({ shift: true });
    expect(last).toHaveFocus();
  });

  it("says why the list is empty when the recipes could not be loaded", async () => {
    mockBackend({ "GET /api/recipes": new HttpError(500, "Database is down") });
    renderPicker();

    await waitFor(() =>
      expect(screen.getByText(/Could not load your recipes/)).toHaveTextContent(
        "Database is down",
      ),
    );
  });
});
