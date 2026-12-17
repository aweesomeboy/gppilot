import { describe, expect, it } from "vitest";
import { parseMinimumFilter } from "@/lib/arbitrage/filters";

describe("time-arbitrage numeric filters", () => {
  it("treats a cleared minimum as zero and accepts valid numbers", () => {
    expect(parseMinimumFilter("", "Minimum net ROI")).toEqual({ value: 0, error: null });
    expect(parseMinimumFilter(" 12.5 ", "Minimum net ROI")).toEqual({
      value: 12.5,
      error: null,
    });
  });

  it("rejects negative and non-finite minimums instead of broadening the results", () => {
    expect(parseMinimumFilter("-1", "Minimum net ROI")).toMatchObject({
      value: null,
      error: "Minimum net ROI cannot be negative.",
    });
    expect(parseMinimumFilter("1e309", "Minimum 24h volume")).toMatchObject({
      value: null,
      error: "Minimum 24h volume must be a finite number.",
    });
  });

  it("requires volume thresholds to be safe whole numbers", () => {
    expect(parseMinimumFilter("10.5", "Minimum 24h volume", true)).toMatchObject({
      value: null,
      error: "Minimum 24h volume must be a whole number.",
    });
    expect(parseMinimumFilter("2000", "Minimum 24h volume", true)).toEqual({
      value: 2000,
      error: null,
    });
  });
});
