import { describe, expect, it } from "vitest";
import {
  allocateUpcomingBankroll,
  analyzeTimeArbitrage,
  calculateUpcomingTradePlan,
  evaluateLatestInstantPriceCheck,
  formatTimeArbitrageRange,
  formatLocalArbitrageTime,
  formatLocalTimeContext,
  formatUpcomingTimingLabel,
  getLocalTimeContext,
  mapLatestInstantTransactions,
  analyzeUpcomingArbitrage,
  prefilterUpcomingCandidates,
  rankUpcomingSuggestions,
  rankTimeArbitrageItems,
  upcomingTradeWindow,
  upcomingTimingSignal,
  upcomingUtcHourTimestamp,
  type TimeArbitrageAnalysis,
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

function readyAnalysis(
  buyHourUtc: number,
  positiveSamples = 5,
  meanNetGp = 100,
): TimeArbitrageAnalysis {
  const stats = {
    samples: 7,
    meanBuyGp: 100,
    meanSellGp: 250,
    meanNetGp: 150,
    meanNetReturnPercent: 150,
  };
  return {
    status: "ready",
    observations: 336,
    historyStart: "2026-01-01T00:00:00.000Z",
    trainingStart: "2026-01-02T00:00:00.000Z",
    testStart: "2026-01-09T00:00:00.000Z",
    testEnd: "2026-01-15T23:00:00.000Z",
    candidate: { buyHourUtc, sellHourUtc: (buyHourUtc + 2) % 24, training: stats },
    test: {
      ...stats,
      meanNetGp,
      medianNetGp: meanNetGp,
      positiveSamples,
      lossOverFivePercent: 0,
    },
    hourlyTraining: [],
  };
}

const upcomingNow = Date.UTC(2026, 0, 31, 12);
const upcomingStart = Date.UTC(2026, 0, 1) / 1000;

function upcomingHistory(
  buyHour = 2,
  sellHour = 10,
  losingValidationDays: number[] = [],
  outliers = false,
): HourlyMarketPoint[] {
  return Array.from({ length: 31 * 24 }, (_, index) => {
    const timestamp = upcomingStart + index * HOUR;
    const day = Math.floor(index / 24);
    const hour = new Date(timestamp * 1000).getUTCHours();
    const validationDay = day - 23;
    const losingDay = day >= 23 && losingValidationDays.includes(validationDay);
    return {
      timestamp,
      avgHighPrice:
        hour === sellHour ? (losingDay ? 50 : outliers && day === 0 ? 10_000 : 300) : 100,
      avgLowPrice: hour === buyHour ? (outliers && day === 0 ? 5_000 : 100) : 500,
      highPriceVolume: hour === buyHour ? 10 : 10,
      lowPriceVolume: hour === buyHour ? 10 : 10,
    };
  });
}

function trainingBestFailsValidationHistory(): HourlyMarketPoint[] {
  return Array.from({ length: 31 * 24 }, (_, index) => {
    const timestamp = upcomingStart + index * HOUR;
    const day = Math.floor(index / 24);
    const hour = new Date(timestamp * 1000).getUTCHours();
    const isValidation = day >= 23 && day < 30;
    return {
      timestamp,
      avgHighPrice: hour === 10 ? (isValidation ? 50 : 400) : hour === 11 ? 300 : 100,
      avgLowPrice: hour === 2 ? 100 : 500,
      highPriceVolume: 10,
      lowPriceVolume: 10,
    };
  });
}

function midnightCalendarHistory(): HourlyMarketPoint[] {
  const start = Date.UTC(2024, 0, 1) / 1000;
  const nowSeconds = upcomingNow / 1000;
  const length = Math.floor((nowSeconds - start) / HOUR);
  return Array.from({ length }, (_, index) => {
    const timestamp = start + index * HOUR;
    const hour = new Date(timestamp * 1000).getUTCHours();
    return {
      timestamp,
      avgHighPrice: hour === 1 ? 300 : 100,
      avgLowPrice: hour === 22 ? 100 : 500,
      highPriceVolume: 10,
      lowPriceVolume: 10,
    };
  });
}

function longCalendarHistory(weekdayBoostInHoldout = true): HourlyMarketPoint[] {
  const start = Date.UTC(2024, 0, 1) / 1000;
  const nowSeconds = upcomingNow / 1000;
  const todayStart = Math.floor(nowSeconds / (24 * HOUR)) * 24 * HOUR;
  const weekdayValidationStart = todayStart - 28 * 24 * HOUR;
  const length = Math.floor((nowSeconds - start) / HOUR);
  return Array.from({ length }, (_, index) => {
    const timestamp = start + index * HOUR;
    const date = new Date(timestamp * 1000);
    const hour = date.getUTCHours();
    const isBoostedWeekday =
      date.getUTCDay() === 0 && (weekdayBoostInHoldout || timestamp < weekdayValidationStart);
    const isBoostedMonth = date.getUTCMonth() === 1;
    return {
      timestamp,
      avgHighPrice:
        hour === 10 ? 300 + (isBoostedWeekday ? 50 : 0) + (isBoostedMonth ? 100 : 0) : 100,
      avgLowPrice: hour === 2 ? 100 : 500,
      highPriceVolume: 10,
      lowPriceVolume: 10,
    };
  });
}

describe("time-of-day arbitrage analysis", () => {
  it("maps latest instant transaction sides and checks targets using their correct price direction", () => {
    const transactions = mapLatestInstantTransactions({
      high: 250,
      highTime: 1_800_000_000,
      low: 220,
      lowTime: 1_800_000_100,
    });

    expect(transactions).toEqual({
      latestInstantBuyGp: 250,
      latestInstantBuyTime: 1_800_000_000,
      latestInstantSellGp: 220,
      latestInstantSellTime: 1_800_000_100,
    });
    expect(evaluateLatestInstantPriceCheck(transactions, 230, 240)).toEqual({
      netAfterTaxGp: -34,
      meetsHistoricalTargets: false,
    });
    expect(
      evaluateLatestInstantPriceCheck({ ...transactions, latestInstantBuyGp: null }, 230, 240),
    ).toEqual({ netAfterTaxGp: null, meetsHistoricalTargets: false });
  });

  it("uses the supplied local timezone for calendar boundaries", () => {
    const context = getLocalTimeContext(
      Date.parse("2026-01-01T00:30:00.000Z"),
      "America/Los_Angeles",
    );

    expect(context).toMatchObject({
      year: 2025,
      month: 12,
      day: 31,
      hour: 16,
      minute: 30,
      weekday: 3,
    });
  });

  it("handles skipped and repeated local hours across daylight-saving transitions", () => {
    const springBefore = getLocalTimeContext(
      Date.parse("2026-03-08T06:30:00.000Z"),
      "America/New_York",
    );
    const springAfter = getLocalTimeContext(
      Date.parse("2026-03-08T07:30:00.000Z"),
      "America/New_York",
    );
    const fallBefore = getLocalTimeContext(
      Date.parse("2026-11-01T05:30:00.000Z"),
      "America/New_York",
    );
    const fallAfter = getLocalTimeContext(
      Date.parse("2026-11-01T06:30:00.000Z"),
      "America/New_York",
    );

    expect(springBefore.hour).toBe(1);
    expect(springAfter.hour).toBe(3);
    expect(fallBefore.hour).toBe(1);
    expect(fallAfter.hour).toBe(1);
    expect(fallBefore.timestamp).not.toBe(fallAfter.timestamp);
  });

  it("ranks ready patterns by the next UTC buy window and holdout evidence", () => {
    const now = Date.parse("2026-06-15T10:30:00.000Z");
    const ranked = rankTimeArbitrageItems(
      [
        { id: 4, name: "Later", observedVolume: 900, analysis: readyAnalysis(12) },
        { id: 3, name: "Weaker now", observedVolume: 100, analysis: readyAnalysis(10, 4, 50) },
        { id: 2, name: "Stronger now", observedVolume: 100, analysis: readyAnalysis(10, 6, 50) },
        {
          id: 5,
          name: "Negative holdout",
          observedVolume: 1000,
          analysis: readyAnalysis(10, 7, -50),
        },
        {
          id: 1,
          name: "Insufficient",
          observedVolume: 10_000,
          analysis: {
            status: "insufficient-history",
            observations: 10,
            availableHours: 9,
            requiredHours: 336,
          },
        },
      ],
      now,
    );

    expect(ranked.map((entry) => entry.name)).toEqual(["Stronger now", "Weaker now", "Later"]);
    expect(ranked.map((entry) => entry.hoursUntilBuyWindow)).toEqual([0, 0, 2]);
  });

  it("uses a stable name and id tie-breaker when contextual evidence is equal", () => {
    const analysis = readyAnalysis(10);
    const ranked = rankTimeArbitrageItems(
      [
        { id: 3, name: "Same", observedVolume: 100, analysis },
        { id: 2, name: "Zulu", observedVolume: 100, analysis },
        { id: 4, name: "Same", observedVolume: 100, analysis },
        { id: 1, name: "Alpha", observedVolume: 100, analysis },
      ],
      Date.parse("2026-06-15T10:30:00.000Z"),
    );

    expect(ranked.map((entry) => [entry.name, entry.id])).toEqual([
      ["Alpha", 1],
      ["Same", 3],
      ["Same", 4],
      ["Zulu", 2],
    ]);
  });

  it("formats UTC date ranges with compatible date and time styles", () => {
    const range = formatTimeArbitrageRange("2026-11-01T00:00:00.000Z", "2026-11-08T14:00:00.000Z");

    expect(range).toBe("01 Nov 2026, 00:00 – 08 Nov 2026, 14:00 (UTC)");
  });

  it("formats upcoming windows in the visitor timezone across midnight and DST", () => {
    const beforeMidnightUtc = Date.parse("2026-12-15T23:30:00.000Z");
    const nextUtcMidnight = upcomingUtcHourTimestamp(0, beforeMidnightUtc);
    expect(new Date(nextUtcMidnight).toISOString()).toBe("2026-12-16T00:00:00.000Z");
    expect(formatLocalArbitrageTime(nextUtcMidnight, "Europe/Ljubljana", "en-US")).toBe("01:00");
    expect(
      formatLocalArbitrageTime(
        Date.parse("2026-12-15T23:30:00.000Z"),
        "Europe/Ljubljana",
        "en-GB",
        true,
      ),
    ).toBe("16 Dec 2026, 00:30");

    expect(
      formatLocalArbitrageTime(Date.parse("2026-03-29T01:00:00.000Z"), "Europe/Ljubljana", "en-US"),
    ).toBe("03:00");
    expect(formatUpcomingTimingLabel(5, 10, beforeMidnightUtc, "Europe/Ljubljana", "en-US")).toBe(
      "UPCOMING (06:00 Europe/Ljubljana)",
    );
    expect(
      formatTimeArbitrageRange(
        "2026-12-15T23:30:00.000Z",
        "2026-12-16T01:00:00.000Z",
        "Europe/Ljubljana",
        "en-GB",
      ),
    ).toContain("16 Dec 2026");

    const dstContext = getLocalTimeContext(
      Date.parse("2026-03-29T01:00:00.000Z"),
      "Europe/Ljubljana",
    );
    const formattedContext = formatLocalTimeContext(dstContext, "en-US");
    expect(formattedContext).toContain("03:00");
    expect(formattedContext).toContain("29 March");
    expect(formattedContext).not.toContain("AM");
    expect(formattedContext).not.toContain("PM");
    expect(
      formatLocalArbitrageTime(
        Date.parse("2026-12-15T23:30:00.000Z"),
        "Europe/Ljubljana",
        "en-US",
        true,
      ),
    ).toBe("16 Dec 2026, 00:30");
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

  it("prefilters candidates using daily volume, 24-hour price, and a known four-hour limit", () => {
    const items = [
      {
        id: 8,
        name: "Most liquid",
        icon: "",
        members: false,
        limit: 10,
        highVol: 8_000,
        lowVol: 2_000,
        avgHigh: 1_000,
        avgLow: 1_000,
      },
      {
        id: 1,
        name: "Eligible",
        icon: "",
        members: false,
        limit: 10,
        highVol: 3_000,
        lowVol: 2_000,
        avgHigh: 600,
        avgLow: 400,
      },
      {
        id: 7,
        name: "Second most liquid",
        icon: "",
        members: false,
        limit: 10,
        highVol: 8_000,
        lowVol: 2_000,
        avgHigh: 1_000,
        avgLow: 1_000,
      },
      {
        id: 2,
        name: "Too quiet",
        icon: "",
        members: false,
        limit: 10,
        highVol: 2_499,
        lowVol: 2_500,
        avgHigh: 1_000,
        avgLow: 1_000,
      },
      {
        id: 3,
        name: "Too cheap",
        icon: "",
        members: false,
        limit: 10,
        highVol: 3_000,
        lowVol: 2_000,
        avgHigh: 499,
        avgLow: 499,
      },
      {
        id: 4,
        name: "Unknown limit",
        icon: "",
        members: false,
        limit: null,
        highVol: 3_000,
        lowVol: 2_000,
        avgHigh: 1_000,
        avgLow: 1_000,
      },
      {
        id: 5,
        name: "Unknown daily volume",
        icon: "",
        members: false,
        limit: 10,
        highVol: 5_000,
        lowVol: 5_000,
        dailyVolumeKnown: false,
        avgHigh: 1_000,
        avgLow: 1_000,
      },
    ];

    expect(prefilterUpcomingCandidates(items).map(({ id }) => id)).toEqual([7, 8, 1]);
  });

  it("uses UTC-hour medians, withstands isolated outliers, and caps cycle quantity by limit", () => {
    const result = analyzeUpcomingArbitrage(upcomingHistory(2, 10, [], true), 5, upcomingNow);

    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(result.profile).toMatchObject({
      buyHourUtc: 2,
      sellHourUtc: 10,
      targetBuyGp: 100,
      targetSellGp: 300,
      netProfitGp: 194,
      cycleQuantity: 5,
      cycleProfitGp: 970,
      positiveDays: 7,
      validationDays: 7,
    });
    expect(result.profile.calendar.weekday.every(({ status }) => status === "insufficient")).toBe(
      true,
    );
  });

  it("supports sell-hour pairs that wrap across UTC midnight", () => {
    const result = analyzeUpcomingArbitrage(upcomingHistory(22, 1), 100, upcomingNow);

    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      expect(result.profile).toMatchObject({
        buyHourUtc: 22,
        sellHourUtc: 1,
        positiveDays: 6,
        validationSamples: 6,
      });
    }
  });

  it("orders the planned buy and sell windows across midnight", () => {
    const window = upcomingTradeWindow(22, 1, Date.parse("2026-12-15T23:30:00.000Z"));

    expect(new Date(window.buyAtMs).toISOString()).toBe("2026-12-16T22:00:00.000Z");
    expect(new Date(window.sellAtMs).toISOString()).toBe("2026-12-17T01:00:00.000Z");
    expect(window).toMatchObject({ hoursUntilBuy: 23, holdingHours: 3 });
  });

  it("reports distinct training and seven-day validation periods and sample counts", () => {
    const result = analyzeUpcomingArbitrage(upcomingHistory(), 100, upcomingNow);

    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(result.profile.trainingStart).toBe("2026-01-01T00:00:00.000Z");
    expect(result.profile.trainingEnd).toBe("2026-01-24T00:00:00.000Z");
    expect(result.profile.validationStart).toBe("2026-01-24T00:00:00.000Z");
    expect(result.profile.validationEnd).toBe("2026-01-31T00:00:00.000Z");
    expect(result.profile.trainingObservations).toBe(23 * 24);
    expect(result.profile.validationSamples).toBe(7);
    expect(result.profile.hourlyTraining[2]).toMatchObject({
      hourUtc: 2,
      buyObservations: 23,
      buyMedianGp: 100,
    });
  });

  it("does not turn unknown hourly volume into a zero-volume or profitable pattern", () => {
    const points = upcomingHistory().map((point) =>
      point.timestamp < Date.UTC(2026, 0, 24) / 1000
        ? { ...point, highPriceVolume: null, lowPriceVolume: null }
        : point,
    );

    expect(analyzeUpcomingArbitrage(points, 100, upcomingNow)).toMatchObject({
      status: "excluded",
      reason: "no-hourly-pattern",
    });
  });

  it("rounds GE tax per item, including exemption and cap, in plan totals", () => {
    const result = analyzeUpcomingArbitrage(upcomingHistory(), 100, upcomingNow);
    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;

    const plan = calculateUpcomingTradePlan(
      { ...result.profile, targetBuyGp: 50, targetSellGp: 75, cycleQuantity: 3 },
      100,
      1_000,
      3,
    );
    expect(plan).toMatchObject({
      quantity: 3,
      capitalRequiredGp: 150,
      taxPerItemGp: 1,
      totalGeTaxGp: 3,
      netProfitPerItemGp: 24,
      estimatedNetProfitGp: 72,
    });
    expect(
      calculateUpcomingTradePlan(
        { ...result.profile, targetBuyGp: 40, targetSellGp: 49, cycleQuantity: 1 },
        100,
        100,
        1,
      ).taxPerItemGp,
    ).toBe(0);
    expect(
      calculateUpcomingTradePlan(
        {
          ...result.profile,
          targetBuyGp: 1,
          targetSellGp: 250_000_001,
          cycleQuantity: 1,
        },
        100,
        300_000_000,
        1,
      ).taxPerItemGp,
    ).toBe(5_000_000);
  });

  it("bounds a chosen quantity by cash, the known four-hour limit, and observed history", () => {
    const result = analyzeUpcomingArbitrage(upcomingHistory(), 100, upcomingNow);
    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;

    expect(calculateUpcomingTradePlan(result.profile, 100, 550, 20)).toMatchObject({
      quantity: 5,
      maxQuantity: 5,
      capitalRequiredGp: 500,
    });
    expect(calculateUpcomingTradePlan(result.profile, 3, 10_000, 20)).toMatchObject({
      quantity: 3,
      maxQuantity: 3,
    });
  });

  it("chooses the training winner before evaluating its validation results", () => {
    const result = analyzeUpcomingArbitrage(trainingBestFailsValidationHistory(), 100, upcomingNow);

    expect(result).toMatchObject({ status: "excluded", reason: "no-profitable-validation" });
  });

  it("requires at least five profitable validation days", () => {
    const fiveWins = analyzeUpcomingArbitrage(upcomingHistory(2, 10, [5, 6]), 100, upcomingNow);
    const fourWins = analyzeUpcomingArbitrage(upcomingHistory(2, 10, [4, 5, 6]), 100, upcomingNow);

    expect(fiveWins.status).toBe("ready");
    expect(fourWins).toMatchObject({ status: "excluded", reason: "no-profitable-validation" });
  });

  it("labels UTC timing windows and ranks near-term buy signals before later ones", () => {
    const now = Date.parse("2026-06-15T10:30:00.000Z");
    expect(upcomingTimingSignal(10, 12, now)).toMatchObject({
      signal: "buy-now",
      label: "BUY NOW",
    });

    expect(upcomingTimingSignal(14, 16, now)).toMatchObject({
      signal: "buy-in",
      label: "BUY IN 4h",
    });
    expect(upcomingTimingSignal(11, 10, now)).toMatchObject({
      signal: "sell-window",
      label: "SELL WINDOW",
    });
    expect(upcomingTimingSignal(18, 9, now).signal).toBe("upcoming");
    expect(upcomingTimingSignal(16, 10, now).signal).toBe("sell-window");

    const soonProfile = analyzeUpcomingArbitrage(upcomingHistory(10, 18), 100, upcomingNow);
    const laterProfile = analyzeUpcomingArbitrage(upcomingHistory(12, 20), 100, upcomingNow);
    expect(soonProfile.status).toBe("ready");
    expect(laterProfile.status).toBe("ready");
    if (soonProfile.status !== "ready" || laterProfile.status !== "ready") return;
    const ranked = rankUpcomingSuggestions(
      [
        {
          id: 2,
          name: "Later",
          icon: "",
          members: false,
          dailyVolume: 5_000,
          limit: 100,
          analysis: laterProfile,
        },
        {
          id: 1,
          name: "Soon",
          icon: "",
          members: false,
          dailyVolume: 5_000,
          limit: 100,
          analysis: soonProfile,
        },
      ],
      Date.parse("2026-06-15T08:30:00.000Z"),
      null,
    );
    expect(ranked.map(({ id }) => id)).toEqual([1, 2]);
    expect(ranked[0]?.signal).toBe("buy-in");
  });

  it("uses execution-volume evidence and downside metrics without presenting fill probabilities", () => {
    const saferProfile = analyzeUpcomingArbitrage(upcomingHistory(), 100, upcomingNow);
    const riskierProfile = analyzeUpcomingArbitrage(
      upcomingHistory(2, 10, [5, 6]),
      100,
      upcomingNow,
    );
    expect(saferProfile.status).toBe("ready");
    expect(riskierProfile.status).toBe("ready");
    if (saferProfile.status !== "ready" || riskierProfile.status !== "ready") return;
    const now = Date.parse("2026-06-15T10:30:00.000Z");
    const ranked = rankUpcomingSuggestions(
      [
        {
          id: 2,
          name: "Riskier",
          icon: "",
          members: false,
          dailyVolume: 5_000,
          limit: 100,
          analysis: riskierProfile,
          recentVolume: 0,
          recentHigh: 300,
          recentLow: 100,
          highTime: now / 1000 - 120,
          lowTime: now / 1000 - 300,
        },
        {
          id: 1,
          name: "Steadier",
          icon: "",
          members: false,
          dailyVolume: 5_000,
          limit: 100,
          analysis: saferProfile,
          recentVolume: 12,
          recentHigh: 300,
          recentLow: 100,
          highTime: now / 1000 - 120,
          lowTime: now / 1000 - 300,
        },
      ],
      now,
      1_000,
    );

    expect(ranked.map(({ id }) => id)).toEqual([1, 2]);
    expect(ranked[0]).toMatchObject({
      volumeCoverageDays: 7,
      volumeCoverageSamples: 7,
      recentVolume: 12,
      recentImmediateNetGp: 194,
    });
    expect(ranked[0]?.lastTradeTimestamp).toBe(now / 1000 - 120);
    expect(ranked[1]?.profile).toMatchObject({
      positiveDays: 5,
      worstValidationNetGp: -51,
      averageLosingDayNetGp: -51,
    });
  });

  it("allocates a chosen bankroll across at most four opportunities without exceeding it", () => {
    const analysis = analyzeUpcomingArbitrage(upcomingHistory(), 100, upcomingNow);
    expect(analysis.status).toBe("ready");
    if (analysis.status !== "ready") return;
    const suggestions = rankUpcomingSuggestions(
      Array.from({ length: 6 }, (_, id) => ({
        id: id + 1,
        name: `Item ${id + 1}`,
        icon: "",
        members: false,
        dailyVolume: 5_000,
        limit: 100,
        analysis,
      })),
      Date.parse("2026-06-15T10:30:00.000Z"),
      1_000,
    );
    const plan = allocateUpcomingBankroll(suggestions, 1_000);

    expect(plan.allocations).toHaveLength(4);
    expect(
      plan.allocations.reduce((total, entry) => total + entry.cashUsedGp, 0),
    ).toBeLessThanOrEqual(1_000);
    expect(plan.unallocatedGp).toBe(200);
    expect(plan.allocations.every((entry) => entry.conservativeNetGp > 0)).toBe(true);
  });

  it("applies weekday and month effects only when both training and holdout agree", () => {
    const confirmed = analyzeUpcomingArbitrage(longCalendarHistory(), 100, upcomingNow);
    const unconfirmed = analyzeUpcomingArbitrage(longCalendarHistory(false), 100, upcomingNow);
    expect(confirmed.status).toBe("ready");
    expect(unconfirmed.status).toBe("ready");
    if (confirmed.status !== "ready" || unconfirmed.status !== "ready") return;

    expect(confirmed.profile.calendar.weekday[0]?.status).toBe("supported-positive");
    expect(confirmed.profile.calendar.month[1]?.status).toBe("supported-positive");
    expect(unconfirmed.profile.calendar.weekday[0]?.status).toBe("unconfirmed");

    const ranked = rankUpcomingSuggestions(
      [
        {
          id: 1,
          name: "Calendar-aware",
          icon: "",
          members: false,
          dailyVolume: 5_000,
          limit: 100,
          analysis: confirmed,
        },
      ],
      upcomingNow,
      null,
    );
    expect(ranked[0]?.calendarEffects).toMatchObject({
      weekday: { bucket: 0, status: "supported-positive" },
      month: { bucket: 1, status: "supported-positive" },
    });
  });

  it("excludes midnight-crossing pairs that span calendar holdout boundaries", () => {
    const result = analyzeUpcomingArbitrage(midnightCalendarHistory(), 100, upcomingNow);

    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(result.profile).toMatchObject({ buyHourUtc: 22, sellHourUtc: 1 });
    expect(result.profile.calendar.weekday[5]).toMatchObject({
      trainingSamples: 11,
      validationSamples: 3,
    });
  });
});
