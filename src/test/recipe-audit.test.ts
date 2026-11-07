import { describe, expect, it } from "vitest";
import { RECIPES, recipesForItem } from "@/lib/recipes";
import { calcRecipes, type CalcLine } from "@/lib/recipe-calc";

describe("Wiki recipe audit", () => {
  it("covers existing creation and product recipes for previously missing items", () => {
    expect(RECIPES.length).toBeGreaterThan(2500);
    expect(recipesForItem("Headless atlatl dart").some((r) => r.inputs.some((l) => l.name === "Atlatl dart shaft"))).toBe(true);
    expect(recipesForItem("Sapphire ring").some((r) => r.inputs.some((l) => l.name === "Gold bar"))).toBe(true);
    expect(new Set(RECIPES.map((r) => r.name)).size).toBe(RECIPES.length);
  });
  it("uses a chisel and 2.4 seconds for antler tips", () => {
    const r = RECIPES.find((r) => r.name === "Fletching Atlatl dart tips");
    expect(r?.tools).toEqual(["Chisel"]);
    expect(r?.time).toBe(2.4);
  });
  it("includes earth rune costs for Plank Make", () => {
    const r = RECIPES.find((r) => r.method === "Plank Make" && r.outputs[0]?.name === "Plank");
    expect(r?.inputs.find((l) => l.name === "Earth rune")?.qty).toBe(15);
  });
  it("uses maple logs for mithril hasta", () => {
    const r = RECIPES.find((r) => r.outputs[0]?.name === "Mithril hasta");
    expect(r?.inputs.find((l) => l.name.endsWith("logs"))).toEqual({ name: "Maple logs", qty: 1 });
  });
  it("uses level 20 and 4.8 seconds for ordinary iron cannonballs", () => {
    const r = RECIPES.find((r) => r.outputs[0]?.name === "Iron cannonball" && r.inputs[0]?.qty === 1);
    expect(r?.skill).toBe("Smithing 20");
    expect(r?.time).toBe(4.8);
  });
  it("keeps missing-price recipes discoverable without valuing ingredients at zero", () => {
    const items = [{ name: "Sapphire ring", id: 1, high: 1000, low: 900, members: false } as CalcLine["item"]];
    expect(recipesForItem("Sapphire ring").length).toBeGreaterThan(0);
    expect(calcRecipes(items, false, false).length).toBe(0);
  });
  it("excludes conditional normal-furnace iron from guaranteed-profit calculations", () => {
    const r = RECIPES.find((r) => r.outputs[0]?.name === "Iron bar" && r.method === "Normal furnace");
    expect(r?.conditional).toBe(true);
  });
});