import { describe, expect, it } from "vitest";
import { emptyFilters, matchesMembership, matchesRanges, rangeBound, recipeSkills } from "@/lib/list-filters";

describe("List filters", () => {
  it.each(["profit", "roi", "cost", "volume", "high", "limit", "potential", "confidence", "momentum", "alchProfit", "time", "level"])("applies inclusive %s ranges", (key) => {
    const range = { [key]: { min: "10", max: "20" } };
    expect(matchesRanges({ [key]: 10 }, range)).toBe(true);
    expect(matchesRanges({ [key]: 20 }, range)).toBe(true);
    expect(matchesRanges({ [key]: 9 }, range)).toBe(false);
    expect(matchesRanges({ [key]: 21 }, range)).toBe(false);
    expect(matchesRanges({ [key]: null }, range)).toBe(false);
  });
  it("combines ranges and rejects inverted bounds", () => {
    expect(matchesRanges({ profit: 20, volume: 100 }, { profit: { min: "10", max: "" }, volume: { min: "101", max: "" } })).toBe(false);
    expect(matchesRanges({ profit: 20 }, { profit: { min: "30", max: "10" } })).toBe(false);
  });
  it("supports zero and negative thresholds, and ignores blank or invalid numbers", () => {
    expect(matchesRanges({ profit: -10 }, { profit: { min: "-10", max: "0" } })).toBe(true);
    expect(rangeBound("0")).toBe(0);
    expect(rangeBound("Infinity")).toBeUndefined();
    expect(matchesRanges({ profit: null }, { profit: { min: "", max: "" } })).toBe(true);
  });
  it("filters F2P and members independently", () => {
    expect(matchesMembership(true, "f2p")).toBe(false);
    expect(matchesMembership(false, "f2p")).toBe(true);
    expect(matchesMembership(false, "p2p")).toBe(false);
    expect(matchesMembership(true, "p2p")).toBe(true);
  });
  it("reads all required skills without inventing levels for NPC methods", () => {
    expect(recipeSkills("Magic 86 + Crafting 70")).toEqual([{ name: "Magic", level: 86 }, { name: "Crafting", level: 70 }]);
    expect(recipeSkills("Bob Barter (free)")).toEqual([]);
  });
  it("resets every filter", () => {
    expect(emptyFilters()).toEqual({ ranges: {}, membership: "all", profitable: false, skill: "all" });
  });
});