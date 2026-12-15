import { describe, expect, it } from "vitest";
import {
  backtestTimeArbitrage,
  calculateTimeArbitrageTax,
  formatTimeArbitrageHour,
  getTimeArbitrageHourlyProfile,
  isTimeArbitrageCandidate,
  qualifiesForTimeArbitrage,
  type SeriesPoint,
} from "@/lib/time-arbitrage";

function makePoints(
  dayCount: number,
  buyHour = 23,
  sellHour = 2,
  scaleDay: (day: number) => number = () => 1,
): SeriesPoint[] {
  return Array.from({ length: dayCount }, (_, day) =>
    Array.from({ length: 24 }, (_, hour) => {
      const scale = scaleDay(day);
      return {
        timestamp: Date.UTC(2026, 0, 1 + day, hour) / 1000,
        avgHighPrice: (hour === sellHour ? 1_500 : 1_000) * scale,
        avgLowPrice: (hour === buyHour ? 500 : 1_000) * scale,
        highPriceVolume: 10,
        lowPriceVolume: 10,
      };
    }),
  ).flat();
}

describe("time arbitrage calculations", () => {
  it("uses GE tax rules for low prices, bonds, and the 5m cap", () => {
    expect(calculateTimeArbitrageTax(49, "Rune item")).toBe(0);
    expect(calculateTimeArbitrageTax(1_000, "Old school bond")).toBe(0);
    expect(calculateTimeArbitrageTax(300_000_000, "Rune item")).toBe(5_000_000);
    expect(calculateTimeArbitrageTax(1_000, "Rune item")).toBe(20);
  });

  it("preserves fractional local time-zone offsets while UTC stays on the hour", () => {
    const now = Date.UTC(2026, 0, 1);
    expect(formatTimeArbitrageHour(0, now, "Asia/Kolkata")).toBe("05:30");
    expect(formatTimeArbitrageHour(0, now, "Asia/Kathmandu")).toBe("05:45");
    expect(formatTimeArbitrageHour(0, now, "UTC")).toBe("00:00");
  });

  it("normalizes each day before comparing its hourly profile", () => {
    const points = makePoints(8, 4, 9);
    const scaledPoints = makePoints(8, 4, 9, (day) => 2 ** (day - 3));
    const profile = getTimeArbitrageHourlyProfile(points);
    const scaledProfile = getTimeArbitrageHourlyProfile(scaledPoints);

    expect(profile.normLow[4]).toBeLessThan(profile.normLow[0]!);
    expect(profile.normHigh[9]).toBeGreaterThan(profile.normHigh[0]!);
    expect(scaledProfile.normLow.map((value) => value?.toFixed(10))).toEqual(
      profile.normLow.map((value) => value?.toFixed(10)),
    );
    expect(scaledProfile.normHigh.map((value) => value?.toFixed(10))).toEqual(
      profile.normHigh.map((value) => value?.toFixed(10)),
    );
  });

  it("chooses a sell hour that wraps past midnight", () => {
    const trades = backtestTimeArbitrage(makePoints(9), "Rune javelin tips");

    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({ buyHour: 23, sellHour: 2 });
  });

  it("keeps earlier walk-forward trades unchanged when future days change", () => {
    const points = makePoints(24);
    const changedFuture = points.map((point) => {
      const date = new Date(point.timestamp * 1000);
      if (date.getUTCDate() < 10) return point;
      const hour = date.getUTCHours();
      return {
        ...point,
        avgHighPrice: hour === 15 ? 5_000 : 1_000,
        avgLowPrice: hour === 8 ? 100 : 1_000,
      };
    });

    const originalFirstTrade = backtestTimeArbitrage(points, "Rune javelin tips")[0];
    const changedFirstTrade = backtestTimeArbitrage(changedFuture, "Rune javelin tips")[0];
    expect(changedFirstTrade).toEqual(originalFirstTrade);
    expect(changedFirstTrade).toMatchObject({
      date: "2026-01-08",
      buyHour: 23,
      sellHour: 2,
    });
  });

  it("applies the listing thresholds at their exact boundaries", () => {
    const eligible = { trades: 20, winPct: 75, avgNetPct: 0.51 };
    expect(qualifiesForTimeArbitrage(eligible)).toBe(true);
    expect(qualifiesForTimeArbitrage({ ...eligible, trades: 19 })).toBe(false);
    expect(qualifiesForTimeArbitrage({ ...eligible, winPct: 74.99 })).toBe(false);
    expect(qualifiesForTimeArbitrage({ ...eligible, avgNetPct: 0.5 })).toBe(false);
  });

  it("excludes items when 24-hour volume is unknown", () => {
    const item = {
      high: 200,
      low: 150,
      limit: 5,
      highVol: 1_500,
      lowVol: 0,
      dailyVolumeKnown: false,
    };

    expect(isTimeArbitrageCandidate(item)).toBe(false);
    expect(isTimeArbitrageCandidate({ ...item, dailyVolumeKnown: true })).toBe(true);
  });
});
