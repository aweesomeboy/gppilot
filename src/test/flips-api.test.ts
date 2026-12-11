import { describe, expect, it } from "vitest";
import { getFlipApiPage, parseFlipQuery } from "@/lib/flips-api";
import type { MarketItem } from "@/lib/osrs.functions";

const now = Math.floor(Date.now() / 1000);
const runePlatebody: MarketItem = {
  id: 1,
  name: "Rune platebody",
  examine: "",
  icon: "Rune platebody.png",
  members: false,
  limit: 70,
  value: 65000,
  highalch: 39000,
  lowalch: 26000,
  high: 38000,
  low: 37000,
  highTime: now,
  lowTime: now,
  avgHigh: 38000,
  avgLow: 37000,
  highVol: 14400,
  lowVol: 14400,
};

describe("Public flip suggestions", () => {
  it("accepts the plugin example and applies its cash, risk, and volume filters", () => {
    const query = parseFlipQuery(new URLSearchParams("cash=5000000&risk=balanced&minVolume=1000"));
    const result = getFlipApiPage([runePlatebody], query);
    expect(query.cash).toBe(5000000);
    expect(query.risk).toBe("balanced");
    expect(result.total).toBe(1);
    expect(result.filters.ranges["volume"]).toEqual({ min: "1000", max: "" });
    expect(result.items[0]).toMatchObject({
      name: "Rune platebody",
      buyPrice: 37000,
      sellPrice: 38000,
      geTax: 760,
      netProfit: 240,
      buyLimit4h: 70,
      profitPerLimit: 16800,
      affordableQuantity: 70,
      budgetedProfit: 16800,
      volume24h: 28800,
    });
  });

  it("uses the same cash ceiling, profitability, membership, and numeric range rules as the site", () => {
    const base = "cash=5000000&minVolume=1000&profitable=true&membership=f2p";
    expect(getFlipApiPage([runePlatebody], parseFlipQuery(new URLSearchParams(base))).total).toBe(1);
    expect(getFlipApiPage([runePlatebody], parseFlipQuery(new URLSearchParams("cash=36000"))).total).toBe(0);
    expect(getFlipApiPage([runePlatebody], parseFlipQuery(new URLSearchParams(`${base}&minProfit=241`))).total).toBe(0);
    expect(getFlipApiPage([runePlatebody], parseFlipQuery(new URLSearchParams(`${base}&minProfit=240`))).total).toBe(1);
    expect(getFlipApiPage([runePlatebody], parseFlipQuery(new URLSearchParams("membership=p2p"))).total).toBe(0);
  });

  it("paginates filtered results and bounds the requested page size", () => {
    const second = { ...runePlatebody, id: 2, name: "Another item", highVol: 0, lowVol: 0, high: null, low: null };
    const query = parseFlipQuery(new URLSearchParams("risk=aggressive&limit=1&offset=1&sort=volume&direction=asc"));
    const result = getFlipApiPage([runePlatebody, second], query);
    expect(result.total).toBe(1);
    expect(result.count).toBe(0);
    expect(query.limit).toBe(1);
    expect(() => parseFlipQuery(new URLSearchParams("limit=101"))).toThrow();
  });

  it("rejects invalid or unknown parameters", () => {
    expect(() => parseFlipQuery(new URLSearchParams("risk=unsafe"))).toThrow();
    expect(() => parseFlipQuery(new URLSearchParams("minVolume=unknown"))).toThrow();
    expect(() => parseFlipQuery(new URLSearchParams("cash=-1"))).toThrow();
    expect(() => parseFlipQuery(new URLSearchParams("admin=true"))).toThrow();
  });
});
