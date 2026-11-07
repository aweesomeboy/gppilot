import { describe, expect, it } from "vitest";
import { calcRecipeBatch, calcRecipes, type CalcRecipe, type CalcLine } from "@/lib/recipe-calc";

const recipe: CalcRecipe = {
  name: "Test recipe", category: "Smithing", time: 2.4,
  inputs: [{ qty: 2, price: 100, item: { id: 1 } as CalcLine["item"] }],
  outputs: [{ qty: 10, price: 53, item: { id: 2 } as CalcLine["item"] }],
  cost: 200, value: 530, tax: 10, extraGp: 18, profit: 302, roi: 0, members: false,
};

describe("Recipe batch estimates", () => {
  it("scales materials and outputs by the chosen number of crafts", () => {
    const batch = calcRecipeBatch(recipe, 25);
    expect(batch.inputs[0]?.qty).toBe(50);
    expect(batch.outputs[0]?.qty).toBe(250);
    expect(recipe.inputs[0]?.qty).toBe(2);
  });
  it("scales total processing time", () => {
    expect(calcRecipeBatch(recipe, 25).seconds).toBe(60);
    expect(calcRecipeBatch({ ...recipe, time: 0 }, 25).seconds).toBe(0);
  });
  it("scales expected profit after per-item rounded tax and fees", () => {
    const batch = calcRecipeBatch(recipe, 25);
    expect(batch.cost).toBe(5000);
    expect(batch.value).toBe(13250);
    expect(batch.tax).toBe(250);
    expect(batch.extraGp).toBe(450);
    expect(batch.profit).toBe(7550);
  });
  it("keeps losses negative", () => {
    expect(calcRecipeBatch({ ...recipe, profit: -25 }, 10).profit).toBe(-250);
  });
  it("requires a positive whole-number batch size", () => {
    for (const value of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => calcRecipeBatch(recipe, value)).toThrow(RangeError);
    }
  });
  it("uses the shared calculator's selected buy/sell prices", () => {
    const item = (name: string, id: number, low: number, high: number) => ({ name, id, low, high, members: false } as CalcLine["item"]);
    const items = [item("Broken antler", 1, 800, 1000), item("Atlatl dart tips", 2, 53, 60)];
    const instant = calcRecipes(items, false, false).find((r) => r.name === "Fletching Atlatl dart tips");
    const patient = calcRecipes(items, true, true).find((r) => r.name === "Fletching Atlatl dart tips");
    if (!instant || !patient) throw new Error("Missing Atlatl recipe");
    expect(calcRecipeBatch(instant, 10).profit).toBe(42000);
    expect(calcRecipeBatch(patient, 10).profit).toBe(51000);
  });
});