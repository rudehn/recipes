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
import { describe, expect, it, vi } from "vitest";

import { HttpError, mockBackend, type MockRequest } from "../test/backend";
import { cartStatus } from "../test/fixtures";
import { renderApp } from "../test/render";

const riverside = {
  location_id: "01400765",
  name: "Kroger - Kroger Riverside",
  address: "601 Woodman Dr, Dayton, OH 45431",
  chain: "KROGER",
};

const beavercreek = {
  location_id: "01400811",
  name: "Kroger Marketplace - Beavercreek",
  address: "3165 Dayton Xenia Rd, Beavercreek, OH 45434",
  chain: "KROGER",
};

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

    expect(await screen.findByLabelText("ZIP code")).toBeInTheDocument();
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
    const labels = [
      { id: 1, name: "Dad", meals: 12 },
      { id: 2, name: "Kids", meals: 1 },
    ];

    function backendWithLabels(extra = {}) {
      return mockBackend({
        "GET /api/pricing/status": { enabled: false, store: null },
        "GET /api/labels": labels,
        ...extra,
      });
    }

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
      // text-control is the Input's key class (designSystemMarkup.test.tsx);
      // the compact height is what its size="sm" renders, the height of the
      // size="sm" Save and Cancel beside it (44px on touch, as they are).
      expect(screen.getByRole("textbox", { name: "New name for Dad" })).toHaveClass(
        "text-control",
        "h-(--control-height-compact)",
      );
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
  });
});
