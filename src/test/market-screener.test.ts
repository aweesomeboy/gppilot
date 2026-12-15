import { describe, expect, it } from "vitest";
import { breakEvenSellPrice, geTax } from "@/lib/osrs";
import {
  affordableQuantity,
  cofferCredit,
  compareNumbers,
  matchesRisk,
  screenerItems,
} from "@/lib/market-screener";
import type { MarketItem } from "@/lib/osrs.functions";

const item: MarketItem = {
  id: 1,
  name: "Rune platebody",
  examine: "",
  icon: "",
  members: false,
  limit: 70,
  value: 65000,
  highalch: 39000,
  lowalch: 26000,
  high: 38000,
  low: 37000,
  highTime: Math.floor(Date.now() / 1000),
  lowTime: Math.floor(Date.now() / 1000),
  avgHigh: 40000,
  avgLow: 40000,
  highVol: 14400,
  lowVol: 14400,
  guidePrice: 40000,
  recentHigh: 38000,
  recentLow: 38000,
  recentVolume: 200,
};
const nature: MarketItem = { ...item, id: 561, name: "Nature rune", high: 100, low: 90 };
const result = (
  patch: Partial<MarketItem> = {},
  cash: number | null = null,
  mode: "instant" | "patient" = "instant",
) => screenerItems([{ ...item, ...patch }, nature], cash, mode)[0];

describe("Market screener", () => {
  it("deducts 2% tax and caps each sale at 5M gp", () => {
    expect(geTax(38000)).toBe(760);
    expect(geTax(300_000_000)).toBe(5_000_000);
    expect(geTax(49)).toBe(0);
    expect(result()?.profit).toBe(240);
    expect(result()?.potential).toBe(16800);
  });
  it("calculates after-tax break-even and budgeted downside scenarios", () => {
    expect(breakEvenSellPrice(49)).toBe(49);
    expect(breakEvenSellPrice(50)).toBe(51);
    expect(breakEvenSellPrice(250_000_000)).toBe(255_000_000);
    expect(result()?.instantProfit).toBe(-1740);
    expect(result()?.stressProfit5).toBe(-1622);
    expect(result()?.budgetedFlipProfit).toBe(16800);
    expect(result()?.gpPerLimitHour).toBe(4200);
    expect(result({}, 100000)?.budgetedFlipProfit).toBe(480);
  });
  it("uses live nature cost without GE tax and 1200 hourly casts", () => {
    expect(result()?.alchCost).toBe(38100);
    expect(result()?.alchProfit).toBe(900);
    expect(result()?.alchRoi).toBeCloseTo((900 / 38100) * 100);
    expect(result()?.alchHourly).toBe(1_080_000);
    expect(result()?.alchLimitProfit).toBe(63000);
  });
  it("respects budget and includes nature runes in alch quantities", () => {
    expect(affordableQuantity(38000, 70, 100000)).toBe(2);
    expect(affordableQuantity(38000, 70, 100000000)).toBe(70);
    expect(affordableQuantity(38000, null, 100000)).toBeNull();
    expect(result({}, 76000)?.alchLimitProfit).toBe(900);
  });
  it("uses guide valuation at 105%, savings and credit-based fee discount", () => {
    expect(result()?.cofferCredit).toBe(42000);
    expect(result()?.cofferSaving).toBe(4000);
    expect(result()?.cofferDiscount).toBeCloseTo((4000 / 42000) * 100);
    expect(result()?.cofferPotential).toBe(280000);
    expect(result({}, null, "patient")?.cofferSaving).toBe(5000);
    expect(result({ guidePrice: null })?.cofferCredit).toBeNull();
  });
  it("enforces the coffer minimum, cap and known exclusions", () => {
    expect(cofferCredit("Rune platebody", 9999)).toBeNull();
    expect(cofferCredit("Rune platebody", 10000)).toBe(10500);
    expect(cofferCredit("Rune platebody", 3_000_000_000)).toBe(2_100_000_000);
    expect(cofferCredit("Old school bond", 10000000)).toBeNull();
    expect(cofferCredit("Twisted horns", 100000)).toBeNull();
    expect(cofferCredit("Swords and emblem", 100000)).toBeNull();
  });
  it("detects a 5% dump with 2x volume and a pump with the same thresholds", () => {
    expect(result()?.fluxChange).toBeCloseTo(-5);
    expect(result()?.volumeSpike).toBe(2);
    expect(result()?.signal).toBe("dump");
    expect(result({ recentHigh: 44000, recentLow: 44000 })?.signal).toBe("pump");
    expect(result({ recentVolume: 199 })?.signal).toBeNull();
    expect(result({ recentHigh: 39000, recentLow: 39000 })?.signal).toBeNull();
    expect(result({ recentVolume: 9, highVol: 1, lowVol: 1 })?.signal).toBeNull();
    expect(result({ recentVolume: null })?.volumeSpike).toBeNull();
  });
  it("never treats missing nature quotes as free runes", () => {
    expect(screenerItems([item])[0]?.alchProfit).toBeNull();
  });
  it("applies conservative, balanced and aggressive risk gates", () => {
    const m = result();
    if (!m) throw new Error("Missing fixture");
    expect(matchesRisk({ ...m, confidence: 70, volume: 1000, roi: 10 }, "conservative")).toBe(true);
    expect(matchesRisk({ ...m, confidence: 69 }, "conservative")).toBe(false);
    expect(matchesRisk({ ...m, confidence: 40, volume: 100, roi: 30 }, "balanced")).toBe(true);
    expect(matchesRisk({ ...m, volume: 99 }, "balanced")).toBe(false);
    expect(matchesRisk({ ...m, confidence: 0, volume: 0, roi: null }, "aggressive")).toBe(true);
  });
  it("sorts unknown numbers last in both directions", () => {
    expect(compareNumbers(null, 10, -1)).toBe(1);
    expect(compareNumbers(null, 10, 1)).toBe(1);
    expect(compareNumbers(10, 20, -1)).toBe(10);
    expect(compareNumbers(10, 20, 1)).toBe(-10);
  });
});
