import { describe, expect, it } from "vitest";
import { RECIPES } from "@/lib/recipes";

describe("Atlatl darts ingredients", () => {
  it("uses headless atlatl darts rather than feathers to finish darts", () => {
    const recipe = RECIPES.find((r) => r.name === "Fletching Atlatl darts");
    expect(recipe?.inputs.map((line) => line.name).sort()).toEqual([
      "Atlatl dart tips", "Headless atlatl dart",
    ]);
  });
});