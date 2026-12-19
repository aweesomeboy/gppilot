import { describe, expect, it } from "vitest";
import {
  bucketGloop,
  findPattern,
  geTax,
  liveQuote,
  median,
  minutesUntilBuy,
  opportunityQualityScore,
  percentileRank,
  quantile,
  replayTradeScenarios,
  summarizeLongRangeRegime,
  summarizePatternRobustness,
  volume24,
  walkForwardCycles,
  wilsonLower,
} from "@/lib/arbitrage/pattern";
import { quoteTime, windowLabel } from "@/lib/arbitrage/format";

describe("arbitrage pattern maths", () => {
  it("applies tax exemptions and the 5m cap", () => {
    expect(geTax(" Old School Bond ", 100000)).toBe(0);
    expect(geTax("Rune item", 1000)).toBe(20);
    expect(geTax("Rune item", 300000000)).toBe(5000000);
  });
  it("calculates median, quantile, Wilson confidence, and percentile rank", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(quantile([1, 2, 3, 4], 0.75)).toBe(3);
    expect(wilsonLower(8, 10)).toBe(49);
    expect(percentileRank(2, [1, 2, 3], true)).toBe(0.5);
  });
  it("scores current entry fit, confidence, return, limit profit, and evidence", () => {
    const strong = {
      priceAligned: true,
      confidenceScore: 100,
      netRoiRank: 1,
      netLimitProfitRank: 1,
      activityRank: 1,
      sampleRank: 1,
    };
    expect(opportunityQualityScore(strong)).toBe(100);
    expect(opportunityQualityScore({ ...strong, priceAligned: false })).toBe(65);
    expect(
      opportunityQualityScore({
        ...strong,
        priceAligned: false,
        confidenceScore: 0,
        netRoiRank: Number.NaN,
        netLimitProfitRank: -1,
        activityRank: 2,
        sampleRank: 0,
      }),
    ).toBe(5);
  });
  it("buckets and cleans Gloop observations", () => {
    const result = bucketGloop([
      { id: 1, price: 100, volume: 2, timestamp: 1000 },
      { id: 1, price: 200, volume: 3, timestamp: 1001 },
      { id: 1, price: 0, volume: 50, timestamp: 2000 },
    ]);
    expect(result.timestep).toBe(21600);
    expect(result.data).toEqual([{ timestamp: 0, price: 150, volume: 55 }]);
  });
  it("sums 24h volume against the latest observation", () => {
    const last = Date.UTC(2026, 0, 2);
    expect(
      volume24([
        { id: 1, price: 1, volume: 10, timestamp: last - 86400000 },
        { id: 1, price: 1, volume: 20, timestamp: last },
        { id: 1, price: 1, volume: -5, timestamp: last },
      ]),
    ).toBe(30);
  });
  it("summarizes coarse long-range history using timestamps and its returned timestep", () => {
    const day = 86400;
    const history = {
      timestep: day,
      data: Array.from({ length: 180 }, (_, i) => ({
        timestamp: 1_700_000_000 + i * day,
        price: i < 30 ? 100 : i < 120 ? 125 : i < 150 ? 150 : 200,
      })),
    };

    expect(summarizeLongRangeRegime(history)).toMatchObject({
      observationCount: 180,
      coverageDays: 180,
      timestep: day,
      firstPeriodMedian: 100,
      previousPeriodMedian: 150,
      recentPeriodMedian: 200,
      periodChangePct: 100,
      recentChangePct: (200 / 150 - 1) * 100,
    });
  });
  it("keeps long-range changes unknown when time windows have too few observations", () => {
    const day = 86400;
    const summary = summarizeLongRangeRegime({
      timestep: day,
      data: [
        { timestamp: 1_700_000_000, price: 100 },
        { timestamp: 1_700_000_000 + day, price: 100 },
        { timestamp: 1_700_000_000 + 100 * day, price: 200 },
        { timestamp: 1_700_000_000 + 101 * day, price: 200 },
      ],
    });

    expect(summary.periodChangePct).toBeNull();
    expect(summary.recentChangePct).toBeNull();
  });
  it("finds and validates a recurring pattern", () => {
    const history = {
      timestep: 21600,
      data: Array.from({ length: 60 }, (_, i) => {
        const timestamp = i * 21600;
        return { timestamp, price: Math.floor(i / 4) % 2 === 0 ? 100 : 120 };
      }),
    };
    const quoteHistory = {
      timestep: 21600,
      data: Array.from({ length: 60 }, (_, i) => {
        const timestamp = i * 21600;
        return {
          timestamp,
          avgLowPrice: 100,
          avgHighPrice: 120,
          highPriceVolume: 10,
          lowPriceVolume: 10,
        };
      }),
    };
    expect(findPattern(history, quoteHistory, 360, "Rune item")).not.toBeNull();
  });
  it("uses only pre-fold data to build walk-forward cycles", () => {
    const history = {
      timestep: 21600,
      data: Array.from({ length: 90 * 4 }, (_, i) => ({
        timestamp: i * 21600,
        price: [100, 120, 110, 110][i % 4]!,
      })),
    };
    const quoteHistory = {
      timestep: 21600,
      data: Array.from({ length: 30 * 4 }, (_, i) => ({
        timestamp: (60 * 4 + i) * 21600,
        avgLowPrice: 100,
        avgHighPrice: 120,
        highPriceVolume: 100,
        lowPriceVolume: 100,
      })),
    };
    const changedFuture = {
      ...history,
      data: history.data.map((point) =>
        point.timestamp >= 70 * 86400 ? { ...point, price: 500 } : point,
      ),
    };
    const original = walkForwardCycles(history, quoteHistory);
    const changed = walkForwardCycles(changedFuture, quoteHistory);
    const firstFoldStart = 63 * 86400 * 1000;
    expect(original.length).toBeGreaterThan(0);
    expect(original.filter((cycle) => cycle.buyAt < 70 * 86400 * 1000)).toEqual(
      changed.filter((cycle) => cycle.buyAt < 70 * 86400 * 1000),
    );
    expect(original[0]!.buyAt).toBeGreaterThanOrEqual(firstFoldStart);
  });
  it("counts the minutes until the next UTC entry window", () => {
    const now = Date.UTC(2026, 0, 1, 11, 30);
    expect(minutesUntilBuy(12, now)).toBe(30);
  });
  it("keeps a missing quote timestamp unknown instead of treating it as stale", () => {
    expect(
      liveQuote({ quote: { low: null, lowTime: null } }, null, Date.UTC(2026, 0, 1)),
    ).toMatchObject({
      quoteAgeMinutes: null,
      quoteFresh: false,
      priceAligned: false,
      priceStatus: "NO LIVE BUY QUOTE",
    });
  });
  it("displays UTC pattern windows in the browser's European timezone", () => {
    expect(windowLabel(12, 6, Date.UTC(2026, 0, 1), "Europe/Ljubljana")).toBe("13:00–19:00 CET");
    expect(windowLabel(12, 6, Date.UTC(2026, 6, 1), "Europe/Ljubljana")).toBe("14:00–20:00 CEST");
  });
  it("formats local quote timestamps using the 24-hour clock", () => {
    expect(quoteTime(Date.UTC(2026, 0, 1, 12) / 1000, "Europe/Ljubljana")).toBe("Jan 1, 13:00 CET");
  });
  it("shows conservative optimistic, base, and stress replay cases", () => {
    const scenarios = replayTradeScenarios(100, 120, "Rune item", 10);
    expect(scenarios.map((scenario) => scenario.name)).toEqual(["Optimistic", "Base", "Stress"]);
    expect(scenarios[0]).toMatchObject({ fillPct: 100, timeToFillHours: 1, netGp: 180 });
    expect(scenarios[2]!.fillPct).toBe(50);
    expect(scenarios[2]!.timeToFillHours).toBe(24);
  });
  it("reports fold, drawdown, idle-capital, and hold sensitivity estimates", () => {
    const cycles = Array.from({ length: 12 }, (_, i) => ({
      buyAt: (i * 7 + 1) * 86400000,
      sellAt: (i * 7 + 7) * 86400000,
      buyGp: 100,
      sellGp: i % 3 === 0 ? 90 : 120,
      buyVolume: 100,
      sellVolume: 100,
    }));
    const robustness = summarizePatternRobustness(cycles, "Rune item");
    expect(robustness.sampleCount).toBe(12);
    expect(robustness.profitableFoldPct).not.toBeNull();
    expect(robustness.worstFold).not.toBeNull();
    expect(robustness.maxDrawdownPct).not.toBeNull();
    expect(robustness.idleCapitalPct).not.toBeNull();
    expect(robustness.sensitivity.length).toBe(5);
  });
});
