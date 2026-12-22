/**
 * Choosing the store prices are quoted against.
 *
 * The states worth pinning down are the three the status endpoint reports:
 * switched off entirely, on but with nowhere to price against, and ready.
 * The middle one is the easiest to render as an empty screen and the hardest
 * for a cook to diagnose, since the app looks configured and simply shows no
 * prices.
 */

import { screen, waitFor, within } from "@testing-library/react";
import { THEME_STORAGE_KEY } from "@rudehn/ui/theme-script";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HttpError, mockBackend, type MockRequest } from "../test/backend";
import { beavercreek, cartStatus, labelUsages as labels, riverside } from "../test/fixtures";
import { renderApp } from "../test/render";
import { setViewportWidth } from "../test/viewport";

describe("the theme", () => {
  const theme = () => document.documentElement.dataset.theme;
  afterEach(() => delete document.documentElement.dataset.theme);

  it("starts as the device's own, and can be light, dark or that again", async () => {
    mockBackend({ "GET /api/pricing/status": { enabled: false, store: null } });
    const { user } = renderApp("/settings");
    const choices = within(screen.getByRole("group", { name: "Theme" }));
    const pressed = () => choices.getAllByRole("button", { pressed: true }).map((b) => b.textContent);
    expect(pressed()).toEqual(["System"]);
    expect(theme()).toBeUndefined();

    await user.click(choices.getByRole("button", { name: "Dark" }));
    expect(pressed()).toEqual(["Dark"]);
    expect(theme()).toBe("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    await user.click(choices.getByRole("button", { name: "Light" }));
    expect(theme()).toBe("light");

    await user.click(choices.getByRole("button", { name: "System" }));
    expect(theme()).toBeUndefined();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });
});

describe("SettingsPage", () => {
  it("explains itself when pricing has no credentials", async () => {
    mockBackend({ "GET /api/pricing/status": { enabled: false, store: null } });

    renderApp("/settings");

    expect(
      await screen.findByRole("heading", { name: "Pricing is switched off" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("ZIP code")).not.toBeInTheDocument();
  });

  it("always offers the settings link, since labels are managed there", async () => {
    mockBackend({
      "GET /api/pricing/status": { enabled: false, store: null },
      "GET /api/recipes": { items: [], total: 0, page: 1, per_page: 24 },
      "GET /api/recipes/tags": [],
    });

    renderApp("/recipes");

    expect(await screen.findByRole("link", { name: "Settings" })).toBeInTheDocument();
  });

  it("searches by ZIP and saves the store that is picked", async () => {
    const backend = mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/stores": [riverside, beavercreek],
      "PUT /api/pricing/store": riverside,
    });

    const { user } = renderApp("/settings");

    await user.type(await screen.findByLabelText("ZIP code"), "45431");
    await user.click(screen.getByRole("button", { name: "Find stores" }));

    const result = await screen.findByText(beavercreek.name);
    expect(screen.getByText(riverside.name)).toBeInTheDocument();

    await user.click(
      within(result.closest("li")!).getByRole("button", {
        name: "Use this store",
      }),
    );

    await waitFor(() =>
      expect(backend.requestsTo("PUT /api/pricing/store")).toHaveLength(1),
    );
    expect(backend.requestsTo("PUT /api/pricing/store")[0].body).toEqual({
      location_id: beavercreek.location_id,
    });
    expect(backend.requestsTo("GET /api/pricing/stores")[0].searchParams.get("zip")).toBe(
      "45431",
    );
  });

  it("lists the stores found, each with its own button", async () => {
    mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/stores": [riverside, beavercreek],
    });

    const { user } = renderApp("/settings");

    await user.type(await screen.findByLabelText("ZIP code"), "45431");
    await user.click(screen.getByRole("button", { name: "Find stores" }));

    const rows = within(await screen.findByRole("list", { name: "Stores" })).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(within(row).getByRole("button", { name: "Use this store" })).toBeInTheDocument();
    }
  });

  it("lets a long store name wrap inside its row", async () => {
    const longName = "Kroger" + "Marketplace".repeat(4);
    mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/stores": [{ ...beavercreek, name: longName }],
    });

    const { user } = renderApp("/settings");

    await user.type(await screen.findByLabelText("ZIP code"), "45431");
    await user.click(screen.getByRole("button", { name: "Find stores" }));

    const name = await screen.findByText(longName);
    expect(name).toHaveClass("wrap-anywhere");
    expect(name.parentElement).toHaveClass("min-w-0");
  });

  // Disabling the focused button would drop keyboard focus to the page, so
  // it stays focusable and says it is busy instead.
  it("keeps Find stores focusable while it searches, and searches once", async () => {
    let answer!: (stores: unknown) => void;
    const backend = mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/stores": () => new Promise((resolve) => (answer = resolve)),
    });

    const { user } = renderApp("/settings");
    await user.type(await screen.findByLabelText("ZIP code"), "45431");
    await user.click(screen.getByRole("button", { name: "Find stores" }));

    const busy = await screen.findByRole("button", { name: "Searching…" });
    expect(busy).toBeEnabled();
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(busy).toHaveFocus();
    await user.click(busy);
    expect(backend.requestsTo("GET /api/pricing/stores")).toHaveLength(1);

    answer([riverside]);
    expect(await screen.findByRole("button", { name: "Find stores" })).toHaveFocus();
  });

  it("does not call the server for something that is not a ZIP code", async () => {
    const backend = mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/stores": [],
    });

    const { user } = renderApp("/settings");

    await user.type(await screen.findByLabelText("ZIP code"), "Dayton");
    await user.click(screen.getByRole("button", { name: "Find stores" }));

    expect(await screen.findByText("Enter a 5-digit ZIP code.")).toBeInTheDocument();
    expect(backend.requestsTo("GET /api/pricing/stores")).toHaveLength(0);
  });

  it("shows the chosen store rather than the search form", async () => {
    mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": { enabled: true, store: riverside },
    });

    renderApp("/settings");

    expect(await screen.findByText(riverside.name)).toBeInTheDocument();
    expect(screen.getByText(riverside.address)).toBeInTheDocument();
    expect(screen.queryByLabelText("ZIP code")).not.toBeInTheDocument();
  });

  it("puts the search back when the store is changed", async () => {
    let store: unknown = riverside;
    mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": () => ({ enabled: true, store }),
      "DELETE /api/pricing/store": () => {
        store = null;
        return undefined;
      },
    });

    const { user } = renderApp("/settings");

    await user.click(await screen.findByRole("button", { name: "Change store" }));

    // The button is gone with the store; focus goes where the next store is asked for.
    await waitFor(() => expect(screen.getByLabelText("ZIP code")).toHaveFocus());
  });

  it("puts focus on Change store once a store is chosen", async () => {
    let store: unknown = null;
    mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": () => ({ enabled: true, store }),
      "GET /api/pricing/stores": [riverside, beavercreek],
      "PUT /api/pricing/store": () => {
        store = riverside;
        return riverside;
      },
    });

    const { user } = renderApp("/settings");
    await user.type(await screen.findByLabelText("ZIP code"), "45431");
    await user.click(screen.getByRole("button", { name: "Find stores" }));
    const result = await screen.findByText(riverside.name);
    await user.click(within(result.closest("li")!).getByRole("button", { name: "Use this store" }));

    // The row and its button go with the search; focus goes to the store's own control.
    await waitFor(() => expect(screen.getByRole("button", { name: "Change store" })).toHaveFocus());
  });

  /** The Grocery pricing card. */
  const pricingCard = () => screen.getByRole("heading", { name: "Grocery pricing" }).closest("section")!;

  // The page runs on, past the cart and the labels; at the foot of it, on a
  // phone, the refusal would land out of sight of the button that caused it.
  it("reports a store that could not be saved in the pricing card, until one is", async () => {
    let refuse = true;
    mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/stores": [riverside, beavercreek],
      "PUT /api/pricing/store": () =>
        refuse ? new HttpError(409, "That store could not be saved.") : riverside,
    });

    const { user } = renderApp("/settings");
    await user.type(await screen.findByLabelText("ZIP code"), "45431");
    await user.click(screen.getByRole("button", { name: "Find stores" }));
    const useRiverside = () =>
      within(screen.getByText(riverside.name).closest("li")!).getByRole("button", { name: "Use this store" });
    await user.click(await waitFor(useRiverside));

    const alert = await within(pricingCard()).findByRole("alert");
    expect(alert).toHaveTextContent("That store could not be saved.");

    refuse = false;
    await user.click(useRiverside());
    await waitFor(() => expect(within(pricingCard()).queryByRole("alert")).not.toBeInTheDocument());
  });

  it("drops a store that could not be saved once a new search starts", async () => {
    mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/stores": [riverside, beavercreek],
      "PUT /api/pricing/store": new HttpError(409, "That store could not be saved."),
    });

    const { user } = renderApp("/settings");
    const zip = await screen.findByLabelText("ZIP code");
    await user.type(zip, "45431");
    await user.click(screen.getByRole("button", { name: "Find stores" }));
    const result = await screen.findByText(riverside.name);
    await user.click(within(result.closest("li")!).getByRole("button", { name: "Use this store" }));
    await within(pricingCard()).findByText("That store could not be saved.");

    // Left up, it would read as about the next search's stores.
    await user.click(screen.getByRole("button", { name: "Find stores" }));
    await screen.findByRole("list", { name: "Stores" });
    expect(screen.queryByText("That store could not be saved.")).not.toBeInTheDocument();
  });

  it("reports a store that could not be cleared in the pricing card, until it is", async () => {
    let refuse = true;
    let store: unknown = riverside;
    mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": () => ({ enabled: true, store }),
      "DELETE /api/pricing/store": () => {
        if (refuse) return new HttpError(502, "Could not reach the server");
        store = null;
        return undefined;
      },
    });

    const { user } = renderApp("/settings");
    await user.click(await screen.findByRole("button", { name: "Change store" }));

    const alert = await within(pricingCard()).findByRole("alert");
    expect(alert).toHaveTextContent("Could not reach the server");

    refuse = false;
    await user.click(screen.getByRole("button", { name: "Change store" }));
    await screen.findByLabelText("ZIP code");
    expect(within(pricingCard()).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("reports a failed lookup instead of showing an empty result list", async () => {
    mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/stores": new HttpError(502, "Could not reach Kroger"),
    });

    const { user } = renderApp("/settings");

    await user.type(await screen.findByLabelText("ZIP code"), "45431");
    await user.click(screen.getByRole("button", { name: "Find stores" }));

    expect(await screen.findByText("Could not reach Kroger")).toBeInTheDocument();
    expect(screen.queryByText("No stores found near that ZIP code.")).not.toBeInTheDocument();
  });

  it("drops the last search's stores when the next lookup fails", async () => {
    let stores: unknown = [];
    mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/stores": () => stores,
    });

    const { user } = renderApp("/settings");

    await user.type(await screen.findByLabelText("ZIP code"), "99999");
    await user.click(screen.getByRole("button", { name: "Find stores" }));
    await screen.findByText("No stores found near that ZIP code.");

    stores = new HttpError(502, "Could not reach Kroger");
    await user.click(screen.getByRole("button", { name: "Find stores" }));

    expect(await screen.findByText("Could not reach Kroger")).toBeInTheDocument();
    expect(screen.queryByText("No stores found near that ZIP code.")).not.toBeInTheDocument();
  });

  it("shows only the ZIP error when a bad ZIP follows a search that found none", async () => {
    mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/stores": [],
    });

    const { user } = renderApp("/settings");

    const zip = await screen.findByLabelText("ZIP code");
    await user.type(zip, "99999");
    await user.click(screen.getByRole("button", { name: "Find stores" }));
    await screen.findByText("No stores found near that ZIP code.");

    await user.clear(zip);
    await user.type(zip, "Dayton");
    await user.click(screen.getByRole("button", { name: "Find stores" }));

    expect(await screen.findByText("Enter a 5-digit ZIP code.")).toBeInTheDocument();
    expect(screen.queryByText("No stores found near that ZIP code.")).not.toBeInTheDocument();
  });

  it("lists no stores when a bad ZIP follows a search that found some", async () => {
    mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/stores": [riverside, beavercreek],
    });

    const { user } = renderApp("/settings");

    const zip = await screen.findByLabelText("ZIP code");
    await user.type(zip, "45431");
    await user.click(screen.getByRole("button", { name: "Find stores" }));
    await screen.findByRole("list", { name: "Stores" });

    await user.clear(zip);
    await user.type(zip, "4543");
    await user.click(screen.getByRole("button", { name: "Find stores" }));

    expect(await screen.findByText("Enter a 5-digit ZIP code.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Stores" })).not.toBeInTheDocument();
  });

  it("says so when a ZIP code has no stores near it", async () => {
    mockBackend({
      "GET /api/cart/status": cartStatus({ configured: false }),
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/stores": [],
    });

    const { user } = renderApp("/settings");

    await user.type(await screen.findByLabelText("ZIP code"), "99999");
    await user.click(screen.getByRole("button", { name: "Find stores" }));

    expect(
      await screen.findByText("No stores found near that ZIP code."),
    ).toBeInTheDocument();
  });

  describe("the page", () => {
    /** The parent of the card headed `name`. */
    const column = (name: string) => screen.getByRole("heading", { name }).closest("section")!.parentElement;

    it("leaves the space around a stale-data notice to its column", async () => {
      let fail = false;
      mockBackend({
        "GET /api/pricing/status": () =>
          fail ? new HttpError(502, "Could not reach the server") : { enabled: true, store: riverside },
        "DELETE /api/pricing/store": () => {
          fail = true;
          return undefined;
        },
        "GET /api/cart/status": cartStatus({ configured: false }),
        "GET /api/labels": [],
      });
      const { user } = renderApp("/settings");

      // Changing the store reloads the status; failing, it keeps the store
      // showing and puts the notice above it.
      await user.click(await screen.findByRole("button", { name: "Change store" }));
      const alert = (await screen.findByText(/Showing the last version that loaded/)).closest(
        '[role="status"]',
      )!;
      expect(alert.parentElement).toBe(column("Labels"));
      expect([...alert.classList].filter((c) => /^-?m[trblxy]?-/.test(c))).toEqual([]);
    });

    it("stacks its cards in one column, a gap apart, whichever comes first", async () => {
      // Pricing off: Labels come first.
      mockBackend({
        "GET /api/pricing/status": { enabled: false, store: null },
        "GET /api/labels": [],
      });
      const { unmount } = renderApp("/settings");
      await screen.findByRole("heading", { name: "Pricing is switched off" });
      expect(column("Grocery pricing")).toBe(column("Labels"));
      expect(column("Grocery pricing")).toHaveClass("flex", "flex-col", "gap-4");
      unmount();

      // Pricing on, with a store and a cart: Labels come last.
      mockBackend({
        "GET /api/pricing/status": { enabled: true, store: riverside },
        "GET /api/cart/status": cartStatus(),
        "GET /api/labels": [],
      });
      renderApp("/settings");
      await screen.findByRole("heading", { name: "Kroger cart" });
      expect(column("Grocery pricing")).toBe(column("Labels"));
      expect(column("Kroger cart")).toBe(column("Labels"));
      expect(column("Grocery pricing")).toHaveClass("flex", "flex-col", "gap-4");
    });
  });

  describe("remembered products", () => {
    it("points to the ingredients for the products that have been picked", async () => {
      mockBackend({
        "GET /api/cart/status": cartStatus({ configured: false }),
        "GET /api/pricing/status": { enabled: true, store: riverside },
      });
      renderApp("/settings");

      // The nav has an Ingredients link too; this one is the page's own.
      const link = await within(screen.getByRole("main")).findByRole("link", { name: "Ingredients" });
      expect(link).toHaveAttribute("href", "/ingredients?view=all");
      expect(screen.queryByText("Remembered products")).not.toBeInTheDocument();
    });

    it("has no pointer before a store is chosen", async () => {
      mockBackend({
        "GET /api/cart/status": cartStatus({ configured: false }),
        "GET /api/pricing/status": { enabled: true, store: null },
      });
      renderApp("/settings");

      await screen.findByLabelText("ZIP code");
      expect(within(screen.getByRole("main")).queryByRole("link", { name: "Ingredients" })).not.toBeInTheDocument();
    });
  });

  describe("labels", () => {
    /** An element's height classes, whatever its size names. */
    const height = (el: Element) => [...el.classList].filter((c) => /^h-/.test(c));

    function backendWithLabels(extra = {}) {
      return mockBackend({
        "GET /api/pricing/status": { enabled: false, store: null },
        "GET /api/labels": labels,
        ...extra,
      });
    }

    it("points to the Plan screen by the name it has", async () => {
      backendWithLabels();
      renderApp("/settings");
      await screen.findByRole("heading", { name: "Labels" });
      expect(screen.getByText(/menu on the plan\./)).toBeInTheDocument();
      expect(screen.queryByText(/planner/i)).not.toBeInTheDocument();
    });

    it("comes first while pricing is off, and after it while it is on", async () => {
      // With pricing off, the labels are the one thing here to change.
      backendWithLabels();
      const { unmount } = renderApp("/settings");
      await screen.findByRole("heading", { name: "Pricing is switched off" });
      /** Whether the panel headed `first` comes before the one headed `then`. */
      const before = (first: string, then: string) =>
        Boolean(
          screen
            .getByRole("heading", { name: first })
            .compareDocumentPosition(screen.getByRole("heading", { name: then })) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
      expect(before("Labels", "Grocery pricing")).toBe(true);
      unmount();

      backendWithLabels({
        "GET /api/pricing/status": { enabled: true, store: null },
        "GET /api/cart/status": cartStatus({ configured: false }),
      });
      renderApp("/settings");
      await screen.findByLabelText("ZIP code");
      expect(before("Grocery pricing", "Labels")).toBe(true);
    });

    it("lists each label with the meals it is on", async () => {
      backendWithLabels();
      renderApp("/settings");

      const dad = (await screen.findByText("Dad")).closest("li")!;
      expect(dad).toHaveTextContent("12 meals");
      expect(screen.getByText("Kids").closest("li")).toHaveTextContent("1 meal");
    });

    it("closes the Labels card at the card's own padding", async () => {
      backendWithLabels();
      renderApp("/settings");

      const card = (await screen.findByRole("heading", { name: "Labels" })).closest("section")!;
      const rows = within(card).getAllByRole("listitem");
      expect(rows.at(-1)).toHaveClass("last:pb-0");
    });

    it("renames in the design system's field, as tall as the buttons beside it", async () => {
      backendWithLabels();
      const { user } = renderApp("/settings");

      await user.click(await screen.findByRole("button", { name: "Rename Dad" }));
      const field = screen.getByRole("textbox", { name: "New name for Dad" });
      // text-control is the Input's key class (designSystemMarkup.test.tsx).
      expect(field).toHaveClass("text-control");
      // The same height class as the Save beside it.
      const save = screen.getByRole("button", { name: "Save" });
      expect(height(save)).toHaveLength(1);
      expect(height(field)).toEqual(height(save));
    });

    it("opens a rename with its field focused, holding at most 40 characters", async () => {
      backendWithLabels();
      const { user } = renderApp("/settings");

      await user.click(await screen.findByRole("button", { name: "Rename Dad" }));
      const field = screen.getByRole("textbox", { name: "New name for Dad" });
      expect(field).toHaveFocus();
      expect(field).toHaveAttribute("maxlength", "40");
    });

    it.each([
      ["Escape", async (user: ReturnType<typeof renderApp>["user"]) => user.keyboard("{Escape}")],
      ["Cancel", async (user: ReturnType<typeof renderApp>["user"]) =>
        user.click(screen.getByRole("button", { name: "Cancel" }))],
    ])("closes a rename on %s, back on the label's Rename button", async (_, close) => {
      const backend = backendWithLabels();
      const { user } = renderApp("/settings");

      await user.click(await screen.findByRole("button", { name: "Rename Dad" }));
      await close(user);

      expect(screen.queryByRole("textbox", { name: "New name for Dad" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Rename Dad" })).toHaveFocus();
      expect(backend.requestsTo("PATCH /api/labels/:id")).toHaveLength(0);
    });

    it("puts focus on the renamed label's Rename button once the list has its new name", async () => {
      let current = labels;
      mockBackend({
        "GET /api/pricing/status": { enabled: false, store: null },
        "GET /api/labels": () => current,
        "PATCH /api/labels/:id": (req: MockRequest) => {
          current = [{ ...labels[0], ...(req.body as { name: string }) }, labels[1]];
          return current[0];
        },
      });
      const { user } = renderApp("/settings");

      await user.click(await screen.findByRole("button", { name: "Rename Dad" }));
      const field = screen.getByRole("textbox", { name: "New name for Dad" });
      await user.clear(field);
      await user.type(field, "Daddy{Enter}");

      await waitFor(() => expect(screen.getByRole("button", { name: "Rename Daddy" })).toHaveFocus());
    });

    it("lets a long label name wrap inside its row", async () => {
      const longName = "Grandparents".repeat(3);
      mockBackend({
        "GET /api/pricing/status": { enabled: false, store: null },
        "GET /api/labels": [{ id: 3, name: longName, meals: 2 }],
      });
      renderApp("/settings");

      expect(await screen.findByText(longName)).toHaveClass("min-w-0", "wrap-anywhere");
    });

    it("renames a label in place", async () => {
      const backend = backendWithLabels({
        "PATCH /api/labels/:id": (req: MockRequest) => ({ id: 1, ...(req.body as object) }),
      });
      const { user } = renderApp("/settings");

      await user.click(await screen.findByRole("button", { name: "Rename Dad" }));
      const field = screen.getByRole("textbox", { name: "New name for Dad" });
      await user.clear(field);
      await user.type(field, "Daddy{Enter}");

      await waitFor(() => expect(backend.requestsTo("PATCH /api/labels/:id")).toHaveLength(1));
      const patch = backend.requestsTo("PATCH /api/labels/:id")[0];
      expect(patch.path).toBe("/api/labels/1");
      expect(patch.body).toEqual({ name: "Daddy" });
      await waitFor(() =>
        expect(screen.queryByRole("textbox", { name: "New name for Dad" })).not.toBeInTheDocument(),
      );
    });

    it("says so when a rename is refused", async () => {
      backendWithLabels({
        "PATCH /api/labels/:id": new HttpError(409, 'There is already a label called "Kids".'),
      });
      const { user } = renderApp("/settings");

      await user.click(await screen.findByRole("button", { name: "Rename Dad" }));
      const field = screen.getByRole("textbox", { name: "New name for Dad" });
      await user.clear(field);
      await user.type(field, "Kids{Enter}");

      expect(await screen.findByText(/There is already a label/)).toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "New name for Dad" })).toBeInTheDocument();
    });

    it("keeps a phone's rename as tall as the icon buttons of a closed row", async () => {
      setViewportWidth(390);
      backendWithLabels();
      const { user } = renderApp("/settings");

      const rename = await screen.findByRole("button", { name: "Rename Dad" });
      const closed = height(rename);
      await user.click(rename);
      expect(height(screen.getByRole("textbox", { name: "New name for Dad" }))).toEqual(closed);
      expect(height(screen.getByRole("button", { name: "Save" }))).toEqual(closed);
    });

    it("draws Rename and Delete as icons on a phone, under the same names", async () => {
      setViewportWidth(390);
      backendWithLabels();
      renderApp("/settings");

      for (const name of ["Rename Dad", "Delete Dad"]) {
        const button = await screen.findByRole("button", { name });
        expect(button).toHaveTextContent(/^$/);
        expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
      }
    });

    it("writes Rename and Delete out in words on a wider screen", async () => {
      backendWithLabels();
      renderApp("/settings");

      expect(await screen.findByRole("button", { name: "Rename Dad" })).toHaveTextContent("Rename");
      expect(screen.getByRole("button", { name: "Delete Dad" })).toHaveTextContent("Delete");
    });

    it("deletes after confirming, saying how many meals it is on", async () => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
      const backend = backendWithLabels({ "DELETE /api/labels/:id": undefined });
      const { user } = renderApp("/settings");

      await user.click(await screen.findByRole("button", { name: "Delete Dad" }));

      expect(confirm).toHaveBeenCalledWith("Delete “Dad”? It is on 12 meals.");
      await waitFor(() => expect(backend.requestsTo("DELETE /api/labels/:id")).toHaveLength(1));
      expect(backend.requestsTo("DELETE /api/labels/:id")[0].path).toBe("/api/labels/1");
    });

    it("says one meal in the singular, and keeps the label when the confirm is dismissed", async () => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const backend = backendWithLabels({ "DELETE /api/labels/:id": undefined });
      const { user } = renderApp("/settings");

      await user.click(await screen.findByRole("button", { name: "Delete Kids" }));

      expect(confirm).toHaveBeenCalledWith("Delete “Kids”? It is on 1 meal.");
      expect(backend.requestsTo("DELETE /api/labels/:id")).toHaveLength(0);
    });

    /** A backend whose labels lose each one deleted. */
    function backendDeleting(start: typeof labels) {
      let current = start;
      return mockBackend({
        "GET /api/pricing/status": { enabled: false, store: null },
        "GET /api/labels": () => current,
        "DELETE /api/labels/:id": (req: MockRequest) => {
          current = current.filter((l) => `/api/labels/${l.id}` !== req.path);
          return undefined;
        },
      });
    }

    it.each([
      ["the next label's Rename button", "Delete Dad", "Rename Kids"],
      ["the previous label's Rename button, when the last goes", "Delete Kids", "Rename Dad"],
    ])("after a delete, puts focus on %s", async (_, del, next) => {
      vi.spyOn(window, "confirm").mockReturnValue(true);
      backendDeleting(labels);
      const { user } = renderApp("/settings");

      await user.click(await screen.findByRole("button", { name: del }));

      await waitFor(() => expect(screen.getByRole("button", { name: next })).toHaveFocus());
    });

    it("puts focus on the empty list's note once the only label is deleted", async () => {
      vi.spyOn(window, "confirm").mockReturnValue(true);
      backendDeleting([labels[0]]);
      const { user } = renderApp("/settings");

      await user.click(await screen.findByRole("button", { name: "Delete Dad" }));

      await waitFor(() => expect(screen.getByText("No labels yet.")).toHaveFocus());
    });

    it("keeps focus on Delete when the delete is refused", async () => {
      vi.spyOn(window, "confirm").mockReturnValue(true);
      backendWithLabels({ "DELETE /api/labels/:id": new HttpError(502, "Could not reach the server") });
      const { user } = renderApp("/settings");

      await user.click(await screen.findByRole("button", { name: "Delete Dad" }));

      await screen.findByText("Could not reach the server");
      expect(screen.getByRole("button", { name: "Delete Dad" })).toHaveFocus();
    });
  });
});
