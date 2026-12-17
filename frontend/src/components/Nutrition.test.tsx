import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { mockBackend } from "../test/backend";
import { foodChoice } from "../test/fixtures";
import { renderInRouter } from "../test/render";
import { FoodSearch } from "./Nutrition";

describe("FoodSearch inline", () => {
  it("opens searched for the ingredient and picks a food", async () => {
    const food = foodChoice({
      fdc_id: 7,
      description: "Soy sauce, dark",
      per_100g: { ...foodChoice().per_100g, kcal: 53 },
    });
    mockBackend({ "GET /api/nutrition/foods": [food] });
    const onPick = vi.fn();
    const { user } = renderInRouter(
      <FoodSearch line={{ key: "dark-soy-sauce", food: null }} onPick={onPick} layout="inline" />,
    );

    expect(screen.getByRole("textbox", { name: "Search foods" })).toHaveValue("dark soy sauce");
    expect(await screen.findByText("53 kcal / 100 g")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Use Soy sauce, dark" }));
    expect(onPick).toHaveBeenCalledWith(food);
  });

  it("shows the food in force as in use rather than offering it again", async () => {
    const current = foodChoice({ fdc_id: 7, description: "Soy sauce, dark" });
    mockBackend({
      "GET /api/nutrition/foods": [current, foodChoice({ fdc_id: 8, description: "Tamari" })],
    });
    renderInRouter(
      <FoodSearch line={{ key: "soy-sauce", food: current }} onPick={vi.fn()} layout="inline" />,
    );
    expect(await screen.findByText("In use")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Use Soy sauce, dark" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use Tamari" })).toBeInTheDocument();
  });

  it("shows the first five, the food in force first, and the rest behind Show N more", async () => {
    const eight = Array.from({ length: 8 }, (_, n) => foodChoice({ fdc_id: n + 1, description: `Soy sauce ${n + 1}` }));
    const current = eight[6];
    const backend = mockBackend({
      "GET /api/nutrition/foods": (req: { searchParams: URLSearchParams }) =>
        req.searchParams.get("q") === "tamari" ? [...eight].reverse() : eight,
    });
    const { user } = renderInRouter(
      <FoodSearch line={{ key: "soy-sauce", food: current }} onPick={vi.fn()} layout="inline" />,
    );
    const rows = () => screen.getAllByRole("listitem");

    const more = await screen.findByRole("button", { name: "Show 3 more" });
    expect(rows()).toHaveLength(5);
    expect(rows()[0]).toHaveTextContent("Soy sauce 7");
    expect(rows()[0]).toHaveTextContent("In use");

    await user.click(more);
    expect(rows()).toHaveLength(8);
    expect(screen.queryByRole("button", { name: /^Show \d+ more$/ })).not.toBeInTheDocument();
    expect(within(rows()[5]).getByRole("button")).toHaveFocus();

    const box = screen.getByRole("textbox", { name: "Search foods" });
    await user.clear(box);
    await user.type(box, "tamari");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(backend.requests.some((r) => r.searchParams.get("q") === "tamari")).toBe(true));
    await screen.findByRole("button", { name: "Show 3 more" });
    expect(rows()).toHaveLength(5);
  });

  it("searches the typed words at once when Search is pressed", async () => {
    const backend = mockBackend({ "GET /api/nutrition/foods": [foodChoice()] });
    const { user } = renderInRouter(
      <FoodSearch line={{ key: "soy-sauce", food: null }} onPick={vi.fn()} layout="inline" />,
    );
    await screen.findByText(/kcal/);
    const box = screen.getByRole("textbox", { name: "Search foods" });
    await user.clear(box);
    await user.type(box, "tamari");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(
      () => expect(backend.requests.some((r) => r.searchParams.get("q") === "tamari")).toBe(true),
      { timeout: 150 },
    );
  });
});
