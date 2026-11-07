import { describe, expect, it } from "vitest";
import { RECIPES } from "@/lib/recipes";

describe("Atlatl darts ingredients", () => {
  it("uses headless atlatl darts rather than feathers to finish darts", () => {
    const recipe = RECIPES.find((r) => r.name === "Fletching Atlatl darts");
    expect(recipe?.inputs.map((line) => line.name).sort()).toEqual([
      "Atlatl dart tips", "Headless atlatl dart",
    ]);
  });
  it("makes 20 darts from 20 of each ingredient in 1.2 seconds", () => {
    const recipe = RECIPES.find((r) => r.name === "Fletching Atlatl darts");
    expect(recipe?.inputs.map((line) => line.qty)).toEqual([20, 20]);
    expect(recipe?.outputs).toEqual([{ name: "Atlatl dart", qty: 20 }]);
    expect(recipe?.time).toBe(1.2);
  });
});