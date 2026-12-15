import { describe, expect, it } from "vitest";
import {
  createCachedUpcomingProfile,
  parseUpcomingProfileCache,
  serializeUpcomingProfileCache,
  TIME_ARBITRAGE_CACHE_TTL,
  type UpcomingProfileCache,
} from "@/lib/time-arbitrage-cache";

const ready = {
  status: "ready" as const,
  profile: {
    buyHourUtc: 2,
    sellHourUtc: 10,
    targetBuyGp: 100,
    targetSellGp: 300,
    netProfitGp: 194,
    roiPercent: 194,
    averageBuyHourVolume: 20,
    cycleQuantity: 10,
    cycleProfitGp: 1_940,
    validationNetProfitGp: 10_000,
    positiveDays: 6,
    validationSamples: 7,
    validationLowerQuartileNetGp: 194,
    worstValidationNetGp: 194,
    averageLosingDayNetGp: null,
    validationBuyHourVolumes: Array(7).fill(20),
    trainingStart: "2025-12-25T00:00:00.000Z",
    trainingEnd: "2026-01-24T00:00:00.000Z",
    validationStart: "2026-01-24T00:00:00.000Z",
    validationEnd: "2026-01-31T00:00:00.000Z",
    historyUpdatedAt: "2026-01-30T23:00:00.000Z",
    trainingObservations: 720,
    validationMeanNetGp: 194,
    hourlyTraining: Array.from({ length: 24 }, (_, hourUtc) => ({
      hourUtc,
      buyObservations: 30,
      buyMedianGp: 100,
      sellObservations: 30,
      sellMedianGp: 300,
    })),
    calendar: {
      weekday: Array.from({ length: 7 }, (_, bucket) => ({
        bucket,
        status: "insufficient" as const,
        trainingSamples: 0,
        validationSamples: 0,
        trainingDeltaGp: null,
        validationDeltaGp: null,
      })),
      month: Array.from({ length: 12 }, (_, bucket) => ({
        bucket,
        status: "insufficient" as const,
        trainingSamples: 0,
        validationSamples: 0,
        trainingDeltaGp: null,
        validationDeltaGp: null,
      })),
    },
    validationDays: 7 as const,
  },
};

describe("upcoming profile cache", () => {
  it("round-trips valid profiles while excluding expired or malformed entries", () => {
    const now = 1_000_000;
    const cache: UpcomingProfileCache = { valid: createCachedUpcomingProfile(ready, now) };
    const raw = JSON.stringify({
      version: 3,
      entries: {
        ...cache,
        expired: { expiresAt: now, analysis: ready },
        malformed: {
          expiresAt: now + TIME_ARBITRAGE_CACHE_TTL,
          analysis: { status: "ready", profile: { ...ready.profile, buyHourUtc: 24 } },
        },
      },
    });

    const parsed = parseUpcomingProfileCache(raw, now);
    expect(parsed).toEqual({ valid: cache["valid"] });
    expect(parseUpcomingProfileCache(serializeUpcomingProfileCache(cache), now)).toEqual(cache);
  });

  it("rejects unknown cache versions and invalid JSON without throwing", () => {
    expect(parseUpcomingProfileCache('{"version":1,"entries":{}}')).toEqual({});
    expect(parseUpcomingProfileCache("{")).toEqual({});
    expect(parseUpcomingProfileCache(null)).toEqual({});
  });
});
