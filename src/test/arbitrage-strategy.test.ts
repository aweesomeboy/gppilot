import { describe, expect, it } from "vitest";
import {
  addPaperFill,
  createManualTradePlan,
  createPaperTrade,
  DEFAULT_TRADING_PROFILE,
  isStrategyHoldAllowed,
  parsePaperTrades,
  parseTradingProfile,
  paperTradeTotals,
  parseManualTradePlans,
  parseAlertCooldowns,
  simulatePortfolioBacktest,
  updatePaperOffer,
  type PaperTrade,
  type StrategyCycle,
} from "@/lib/arbitrage/strategy";

function makePaperTrade(): PaperTrade {
  return createPaperTrade(
    {
      itemId: 100,
      itemName: "Rune item",
      mode: "quick",
      signal: {
        buyGp: 100,
        sellGp: 150,
        netGp: 47,
        netRoi: 47,
        holdHours: 6,
        confidence: 80,
        buyLimit: 10,
      },
    },
    1_000,
  );
}

describe("time arbitrage trading strategy tools", () => {
  it("validates a locally stored bankroll envelope", () => {
    expect(parseTradingProfile(null)).toEqual(DEFAULT_TRADING_PROFILE);
    expect(
      parseTradingProfile(
        JSON.stringify({ ...DEFAULT_TRADING_PROFILE, bankrollGp: 1_000_000, slots: 2 }),
      ),
    ).toMatchObject({ bankrollGp: 1_000_000, slots: 2 });
    expect(
      parseTradingProfile(JSON.stringify({ ...DEFAULT_TRADING_PROFILE, volumeSharePct: 0 })),
    ).toBeNull();
  });

  it("applies mode and maximum-hold boundaries consistently", () => {
    expect(isStrategyHoldAllowed("quick", 72, 12)).toBe(true);
    expect(isStrategyHoldAllowed("quick", 72, 18)).toBe(false);
    expect(isStrategyHoldAllowed("limit", 24, 18)).toBe(true);
    expect(isStrategyHoldAllowed("limit", 24, 24)).toBe(true);
    expect(isStrategyHoldAllowed("swing", 72, 30)).toBe(true);
    expect(isStrategyHoldAllowed("swing", 24, 30)).toBe(false);
  });

  it("caps a modeled position by budget, GE limit, and observed volume", () => {
    const profile = {
      ...DEFAULT_TRADING_PROFILE,
      bankrollGp: 1_000,
      maxPositionPct: 10,
      volumeSharePct: 50,
    };
    const cycles: StrategyCycle[] = [
      {
        itemId: 1,
        itemName: "Rune item",
        buyLimit: 10,
        buyAt: 0,
        sellAt: 6 * 3_600_000,
        buyGp: 100,
        sellGp: 120,
        buyVolume: 20,
        sellVolume: 20,
      },
      {
        itemId: 2,
        itemName: "Another item",
        buyLimit: 10,
        buyAt: 1,
        sellAt: 12 * 3_600_000,
        buyGp: 100,
        sellGp: 120,
        buyVolume: 20,
        sellVolume: 20,
      },
    ];
    const result = simulatePortfolioBacktest(cycles, profile);
    expect(result).toMatchObject({
      trades: 1,
      netGp: 18,
      skippedNoSlot: 1,
      skippedBudget: 0,
      skippedVolume: 0,
    });
  });

  it("tracks manual partial fills, tax, offer age, and the buy-limit reset", () => {
    const trade = makePaperTrade();
    expect(() => updatePaperOffer(trade, "sell", 150, 1, 10_000)).toThrow(/owned items/);
    const withOffer = updatePaperOffer(trade, "buy", 101, 3, 10_000);
    const withBuys = addPaperFill(withOffer, {
      side: "buy",
      price: 100,
      quantity: 2,
      at: 20_000,
    });
    const withSells = addPaperFill(withBuys, {
      side: "sell",
      price: 150,
      quantity: 1,
      at: 30_000,
    });
    const withLaterBuy = addPaperFill(withSells, {
      side: "buy",
      price: 200,
      quantity: 1,
      at: 40_000,
    });
    expect(paperTradeTotals(withLaterBuy)).toMatchObject({
      buyQuantity: 3,
      sellQuantity: 1,
      openQuantity: 2,
      realizedNetGp: 47,
      buyLimitResetAt: 20_000 + 4 * 60 * 60 * 1000,
    });
    expect(parsePaperTrades(JSON.stringify([withLaterBuy]))).toEqual([withLaterBuy]);
    expect(
      parsePaperTrades(
        JSON.stringify([
          {
            ...trade,
            fills: [
              { side: "sell", price: 150, quantity: 1, at: 10_000 },
              { side: "buy", price: 100, quantity: 1, at: 20_000 },
            ],
          },
        ]),
      ),
    ).toBeNull();
    expect(() =>
      addPaperFill(withSells, { side: "sell", price: 150, quantity: 2, at: 50_000 }),
    ).toThrow(/exceed the recorded buy fills/);
  });
  it("creates and validates manual trade plans without placing offers", () => {
    const plan = createManualTradePlan(
      {
        itemId: 100,
        itemName: "Rune item",
        expiresAt: 20_000,
        entryLowGp: 95,
        entryHighGp: 100,
        sellTargetGp: 120,
        invalidationGp: 92,
        quantity: 5,
        evidence: { netRoi: 18, confidenceScore: 80, holdoutCount: 30, worstNetRoi: -4 },
      },
      10_000,
    );
    expect(plan.id).toContain("100-");
    expect(parseManualTradePlans(JSON.stringify([plan]))).toEqual([plan]);
    expect(() => createManualTradePlan({ ...plan, expiresAt: 10_000 }, 10_000)).toThrow(
      /future expiry/,
    );
  });
  it("parses alert cooldown timestamps and ignores invalid persisted data", () => {
    expect(parseAlertCooldowns(JSON.stringify({ "100:open": 20_000 })).get("100:open")).toBe(
      20_000,
    );
    expect(parseAlertCooldowns("{bad")).toEqual(new Map());
  });
});
