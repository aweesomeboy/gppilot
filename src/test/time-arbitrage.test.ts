import { describe, expect, it } from "vitest";
import {
  analyzeTimeArbitrage,
  formatTimeArbitrageRange,
  type HourlyMarketPoint,
} from "@/lib/time-arbitrage";

const HOUR = 60 * 60;
const start = Date.UTC(2026, 10, 1) / 1000;
const now = (start + 15 * 24 * HOUR) * 1000;

function history(testSellPrice = 300): HourlyMarketPoint[] {
  return Array.from({ length: 15 * 24 }, (_, index) => {
    const timestamp = start + index * HOUR;
    const day = Math.floor(index / 24);
    const hour = new Date(timestamp * 1000).getUTCHours();
    const isTest = day >= 8;
    return {
      timestamp,
      avgHighPrice: hour === 2 ? 100 : 200,
      avgLowPrice: hour === 14 ? (isTest ? testSellPrice : 300) : 100,
      highPriceVolume: 10,
      lowPriceVolume: 10,
    };
  });
}

describe("time-of-day arbitrage analysis", () => {
  it("formats UTC date ranges with compatible date and time styles", () => {
    const range = formatTimeArbitrageRange("2026-11-01T00:00:00.000Z", "2026-11-08T14:00:00.000Z");

    expect(range).toBe("1 Nov 2026, 00:00 – 8 Nov 2026, 14:00 UTC");
  });

  it("chooses a UTC-hour pair using only the training window and tests it later after GE tax", () => {
    const result = analyzeTimeArbitrage(history(110), now);

    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(result.candidate).toMatchObject({
      buyHourUtc: 2,
      sellHourUtc: 14,
      training: { samples: 7, meanBuyGp: 100, meanSellGp: 300, meanNetGp: 194 },
    });
    expect(result.test).toMatchObject({
      samples: 7,
      meanBuyGp: 100,
      meanSellGp: 110,
      meanNetGp: 8,
      medianNetGp: 8,
      positiveSamples: 7,
      lossOverFivePercent: 0,
    });
    expect(result.test.meanNetReturnPercent).toBeCloseTo(8);
    expect(result.trainingStart).toBe(new Date((start + 24 * HOUR) * 1000).toISOString());
    expect(result.testStart).toBe(new Date((start + 8 * 24 * HOUR) * 1000).toISOString());
  });

  it("reports holdout win rate and losses greater than five percent", () => {
    const result = analyzeTimeArbitrage(history(94), now);

    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(result.test).toMatchObject({
      samples: 7,
      positiveSamples: 0,
      lossOverFivePercent: 7,
    });
    expect(result.test.meanNetReturnPercent).toBeCloseTo(-7);
  });

  it("does not use an incomplete current hour or incomplete future test samples", () => {
    const points = history();
    points.push({
      timestamp: Math.floor(now / (HOUR * 1000)) * HOUR,
      avgHighPrice: 1,
      avgLowPrice: 10_000,
      highPriceVolume: 1,
      lowPriceVolume: 1,
    });
    const result = analyzeTimeArbitrage(points, now + 30 * 60 * 1000);

    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      expect(result.candidate.buyHourUtc).toBe(2);
      expect(result.candidate.sellHourUtc).toBe(14);
      expect(result.testEnd).toBe(new Date((start + 15 * 24 * HOUR - HOUR) * 1000).toISOString());
    }
  });

  it("reports insufficient history instead of extrapolating from a short series", () => {
    const result = analyzeTimeArbitrage(history().slice(0, 10 * 24), now);

    expect(result).toMatchObject({ status: "insufficient-history", requiredHours: 336 });
  });

  it("requires a positive training pattern before revealing holdout results", () => {
    const points = history().map((point) => ({
      ...point,
      avgHighPrice: 500,
      avgLowPrice: 100,
    }));
    const result = analyzeTimeArbitrage(points, now);

    expect(result.status).toBe("no-positive-pattern");
    if (result.status === "no-positive-pattern") {
      expect(result.bestTraining.training.meanNetGp).toBeLessThan(0);
    }
  });
});
