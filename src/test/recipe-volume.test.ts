import { describe, expect, it } from "vitest";
import type { CalcLine } from "@/lib/recipe-calc";
import { compareDecants, recipeVolume } from "@/lib/recipe-volume";

const line = (qty: number, highVol: number, lowVol: number): CalcLine => ({ qty, price: 100, item: { highVol, lowVol } as CalcLine["item"] });
const decant = (profit: number, volume: number) => ({ profit, inputs: [line(4, volume, 0)], outputs: [line(3, volume, 0)] });

describe("Decanting opportunity ranking", () => {
  it("balances profit with volume instead of choosing profit alone", () => {
    const highProfit = decant(1000, 40);
    const liquid = decant(200, 4000);
    expect([highProfit, liquid].sort(compareDecants)[0]).toBe(liquid);
    expect(recipeVolume(liquid).potential).toBe(200000);
  });
  it("normalizes both sides by recipe quantities and uses the bottleneck", () => {
    expect(recipeVolume({ profit: 50, inputs: [line(4, 100, 300)], outputs: [line(3, 30, 60)] })).toEqual({ inputVolume: 400, outputVolume: 90, batches: 30, potential: 1500 });
  });
  it("does not rank losses or zero-volume recipes as profitable opportunities", () => {
    expect(recipeVolume(decant(-50, 4000)).potential).toBe(0);
    expect(recipeVolume(decant(1000, 0)).potential).toBe(0);
  });
});