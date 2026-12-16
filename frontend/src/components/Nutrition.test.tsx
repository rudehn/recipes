import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { FoodChoice } from "../api";
import { mockBackend } from "../test/backend";
import { renderInRouter } from "../test/render";
import { FoodSearch } from "./Nutrition";

describe("FoodSearch inline", () => {
  it("opens searched for the ingredient and picks a food", async () => {
    const food = {
      fdc_id: 7,
      description: "Soy sauce, dark",
      category: "Soups",
      per_100g: { kcal: 53 },
    } as FoodChoice;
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
});
