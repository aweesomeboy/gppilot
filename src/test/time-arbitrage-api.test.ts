import { describe, expect, it } from "vitest";
import { toPublicTimeArbitrageResponse } from "@/lib/time-arbitrage-api";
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
      expectedBuyGp: 100,
      expectedSellGp: 105,
      expectedNetGp: 2,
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
          expectedBuyGp: 100,
          expectedSellGp: 105,
          expectedNetGp: 2,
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
