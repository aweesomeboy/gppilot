import { describe, expect, it } from "vitest";
import {
  PUBLIC_TIME_ARBITRAGE_CACHE_CONTROL,
  PUBLIC_TIME_ARBITRAGE_CANDIDATE_LIMIT,
  selectPublicTimeArbitrageCandidates,
  summarizePublicHistoryFailures,
  toPublicTimeArbitrageResponse,
} from "@/lib/time-arbitrage-api";
import type { TimeArbitrageResult } from "@/lib/time-arbitrage.functions";

const result: TimeArbitrageResult = {
  at: Date.UTC(2026, 11, 19, 12),
  priceUpdatedAt: Date.UTC(2026, 11, 19, 11, 59),
  stale: true,
  candidateCount: 150,
  skipped: 3,
  items: [
    {
      id: 2,
      name: "Cannonball",
      expectedBuyGp: 1.07,
      expectedSellGp: 2.225,
      expectedNetGp: 1.155,
      expectedNetPct: 2,
      trades: 20,
      wins: 12,
      winPct: 60,
      confidenceScore: 60,
      trainingCycles: 24,
      holdHours: 6,
      buyHour: 10,
      sellHour: 14,
      buyLimit: 11000,
      volume24h: 20000,
      qualityScore: 85,
    },
  ],
  totals: { trades: 20, wins: 12, winPct: 60 },
};

describe("public time-arbitrage response", () => {
  it("bounds public analysis and uses a dedicated shared-cache lifetime", () => {
    expect(PUBLIC_TIME_ARBITRAGE_CANDIDATE_LIMIT).toBe(48);
    const candidates = Array.from({ length: 240 }, (_, index) => index);
    expect(selectPublicTimeArbitrageCandidates(candidates)).toEqual(
      candidates.slice(0, PUBLIC_TIME_ARBITRAGE_CANDIDATE_LIMIT),
    );
    expect(PUBLIC_TIME_ARBITRAGE_CACHE_CONTROL).toBe(
      "public, max-age=15, s-maxage=900, stale-while-revalidate=300",
    );
  });

  it("summarizes source failures without retaining error details", () => {
    const diagnostics = summarizePublicHistoryFailures([
      { source: "Weird Gloop", message: "provider returned private detail" },
      { source: "OSRS Wiki", message: "another private detail" },
      { source: "OSRS Wiki", message: "third private detail" },
    ]);

    expect(diagnostics).toEqual({ weirdGloop: 1, osrsWiki: 2 });
    expect(JSON.stringify(diagnostics)).not.toContain("private detail");
  });

  it("publishes the shared opportunities with data timestamps and no internal diagnostics", () => {
    const response = toPublicTimeArbitrageResponse(result);

    expect(response).toMatchObject({
      source: "Weird Gloop and RuneScape Wiki historical prices",
      generatedAt: "2026-12-19T12:00:00.000Z",
      priceUpdatedAt: "2026-12-19T11:59:00.000Z",
      stale: true,
      total: 1,
      count: 1,
      totals: result.totals,
      items: [
        {
          id: 2,
          name: "Cannonball",
          expectedBuyGp: 1,
          expectedSellGp: 2,
          expectedNetGp: 1,
          expectedNetPct: 2,
          trades: 20,
          wins: 12,
          buyHour: 10,
          sellHour: 14,
        },
      ],
    });
    expect(response).not.toHaveProperty("candidateCount");
    expect(response).not.toHaveProperty("skipped");
  });
});
