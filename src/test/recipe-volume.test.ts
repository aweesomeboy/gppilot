import { describe, expect, it } from "vitest";
import type { CalcLine } from "@/lib/recipe-calc";
import { compareDecants, matchesDecantFilters, recipeVolume } from "@/lib/recipe-volume";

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

describe("Decanting filters", () => {
  const busy = decant(500, 400); // 4 per batch -> 100 batches / 24h

  it("keeps rows at or above the minimum profit per batch", () => {
    expect(matchesDecantFilters(decant(500, 400), { minProfit: 500 })).toBe(true);
    expect(matchesDecantFilters(decant(499, 400), { minProfit: 500 })).toBe(false);
  });
  it("keeps rows inside the daily batch volume range", () => {
    expect(recipeVolume(busy).batches).toBe(100);
    expect(matchesDecantFilters(busy, { minBatches: 50, maxBatches: 100 })).toBe(true);
    expect(matchesDecantFilters(busy, { minBatches: 101 })).toBe(false);
    expect(matchesDecantFilters(busy, { maxBatches: 99 })).toBe(false);
  });
  it("keeps rows at or below the maximum profit per batch", () => {
    expect(matchesDecantFilters(decant(500, 400), { maxProfit: 500 })).toBe(true);
    expect(matchesDecantFilters(decant(501, 400), { maxProfit: 500 })).toBe(false);
    expect(matchesDecantFilters(decant(1, 400), { maxProfit: 0 })).toBe(false);
    expect(matchesDecantFilters(decant(0, 400), { maxProfit: 0 })).toBe(true);
    expect(matchesDecantFilters(busy, { minProfit: 400, maxProfit: 500, minBatches: 100, maxBatches: 100 })).toBe(true);
    expect(matchesDecantFilters(busy, { minProfit: 501, maxProfit: 500 })).toBe(false);
  });
  it("applies profit and volume limits together, and no limits keeps everything", () => {
    expect(matchesDecantFilters(busy, { minProfit: 500, minBatches: 101 })).toBe(false);
    expect(matchesDecantFilters(busy, {})).toBe(true);
  });
});