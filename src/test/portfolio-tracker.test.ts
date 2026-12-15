import { describe, expect, it } from "vitest";
import {
  closePortfolioTrade,
  estimatedLimitReset,
  parsePortfolioTrades,
  portfolioTotals,
  type PortfolioTrade,
} from "@/lib/portfolio-tracker";
import type { MarketItem } from "@/lib/osrs.functions";

const item: MarketItem = {
  id: 1,
  name: "Rune platebody",
  examine: "",
  icon: "",
  members: false,
  limit: 70,
  value: 65000,
  lowalch: 26000,
  highalch: 39000,
  high: 38000,
  highTime: 1,
  low: 37000,
  lowTime: 1,
  avgHigh: 40000,
  avgLow: 40000,
  highVol: 100,
  lowVol: 100,
};
const trade: PortfolioTrade = {
  id: "trade-1",
  itemId: 1,
  itemName: "Rune platebody",
  quantity: 2,
  buyPrice: 36000,
  boughtAt: 10_000,
};

describe("manual portfolio tracking", () => {
  it("validates stored trades and exposes invalid storage data", () => {
    expect(parsePortfolioTrades(null)).toEqual([]);
    expect(parsePortfolioTrades(JSON.stringify([trade]))).toEqual([trade]);
    expect(parsePortfolioTrades("{not json")).toBeNull();
    expect(parsePortfolioTrades(JSON.stringify([{ ...trade, quantity: -1 }]))).toBeNull();
  });

  it("calculates tax-adjusted open liquidation and realized values", () => {
    const closed = closePortfolioTrade(trade, 40_000, 20_000);
    const totals = portfolioTotals([trade, closed], [item]);
    expect(totals.invested).toBe(72_000);
    expect(totals.liquidationValue).toBe(72_520);
    expect(totals.unrealized).toBe(520);
    expect(totals.realized).toBe(6_400);
    expect(totals.openTrades).toEqual([trade]);
  });

  it("keeps missing market quotes unknown and estimates the reset from the recorded buy time", () => {
    expect(portfolioTotals([trade], [{ ...item, low: null }]).liquidationValue).toBeNull();
    expect(portfolioTotals([trade], [{ ...item, low: null }]).unknownQuotes).toBe(1);
    expect(estimatedLimitReset(0)).toBe(4 * 60 * 60 * 1000);
  });
});
