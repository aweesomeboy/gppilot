import { describe, expect, it } from "vitest";
import { getMarketApiPage, parseAlchQuery, parseFluxQuery } from "@/lib/market-api";
import { filterMarketTab, screenerItems } from "@/lib/market-screener";
import { emptyFilters } from "@/lib/list-filters";
import { marketApiError } from "@/lib/public-market-response";
import { NATURE_RUNE_ID } from "@/lib/osrs";
import type { MarketItem } from "@/lib/osrs.functions";

const item: MarketItem = { id: 1, name: "Rune platebody", icon: "Rune platebody.png", examine: "", members: false,
  limit: 70, value: 65000, highalch: 39000, lowalch: 26000, high: 38000, low: 37000,
  highTime: 100, lowTime: 100, avgHigh: 38000, avgLow: 37000, highVol: 14400, lowVol: 14400,
  recentHigh: 34200, recentLow: 33300, recentVolume: 300 };
const nature = { ...item, id: NATURE_RUNE_ID, name: "Nature rune", high: 100, low: 95, highalch: 0, recentVolume: null };
const market = [item, nature];

describe("High Alch public API", () => {
  it("shares the tab's instant-buy, rune-inclusive profit, ROI and 1200-cast estimates", () => {
    const page = getMarketApiPage(market, "alch", parseAlchQuery(new URLSearchParams("cash=100000&profitable=true&minVolume=1000")));
    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({ buyPrice: 38000, totalCost: 38100, alchValue: 39000,
      profitPerAlch: 900, hourlyProfitEstimate: 1080000, affordableQuantity: 2, profitPerLimit: 1800 });
    expect(page.assumptions).toMatchObject({ natureRunePrice: 100, castsPerHour: 1200, geTax: 0 });
  });
  it("uses patient mode and alchemy rather than flip profit/ROI in ranges", () => {
    const page = getMarketApiPage(market, "alch", parseAlchQuery(new URLSearchParams("mode=patient&minProfit=1900&maxProfit=1900&minRoi=5&minHourly=2280000&membership=f2p")));
    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({ buyPrice: 37000, totalCost: 37100, profitPerAlch: 1900 });
    expect(getMarketApiPage(market, "alch", parseAlchQuery(new URLSearchParams("membership=p2p"))).total).toBe(0);
    expect(getMarketApiPage(market, "alch", parseAlchQuery(new URLSearchParams("cash=37999"))).total).toBe(0);
  });
  it("excludes unavailable rune prices and unknown active range values", () => {
    expect(getMarketApiPage([item], "alch", parseAlchQuery(new URLSearchParams())).total).toBe(0);
    expect(getMarketApiPage([{ ...item, limit: null }, nature], "alch", parseAlchQuery(new URLSearchParams("minLimit=0"))).total).toBe(0);
  });
  it("matches the website shared filtering with identical inputs", () => {
    const filters = { ...emptyFilters(), profitable: true, ranges: { volume: { min: "1000", max: "" } } };
    const site = filterMarketTab(screenerItems(market, 5000000), "alch", { cash: 5000000, filters });
    const api = getMarketApiPage(market, "alch", parseAlchQuery(new URLSearchParams("cash=5000000&profitable=true&minVolume=1000")));
    expect(api.items.map((m) => m.id)).toEqual(site.map((m) => m.id));
  });
});

describe("Market Flux public API", () => {
  it("shares the 5m-versus-24h dump/pump and volume-spike calculations", () => {
    const page = getMarketApiPage(market, "flux", parseFluxQuery(new URLSearchParams("radar=dump&maxChange=-5&minSpike=2&minRecentVolume=10")));
    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({ signal: "dump", volumeSpike: 3, volume5m: 300, volume24h: 28800 });
    const observation = page.items[0];
    if (!observation || !("priceChangePercent" in observation)) throw new Error("Missing flux observation");
    expect(observation.priceChangePercent).toBeCloseTo(-10);
    expect(getMarketApiPage(market, "flux", parseFluxQuery(new URLSearchParams("radar=pump"))).total).toBe(0);
    expect(getMarketApiPage(market, "flux", parseFluxQuery(new URLSearchParams("cash=37999"))).total).toBe(0);
  });
  it("keeps missing observations unknown and does not invent signals", () => {
    expect(getMarketApiPage([{ ...item, recentHigh: null }], "flux", parseFluxQuery(new URLSearchParams())).total).toBe(0);
    expect(getMarketApiPage([{ ...item, recentVolume: 9 }], "flux", parseFluxQuery(new URLSearchParams())).total).toBe(0);
  });
  it("shares site filters, sorts and paginates the filtered rows", () => {
    const pump = { ...item, id: 2, name: "A pump", recentHigh: 41800, recentLow: 40700 };
    const data = [item, pump, nature];
    const site = filterMarketTab(screenerItems(data), "flux", { cash: null, filters: emptyFilters() });
    const api = getMarketApiPage(data, "flux", parseFluxQuery(new URLSearchParams("sort=name&direction=asc&limit=1&offset=1")));
    expect(api.total).toBe(site.length);
    expect(api.count).toBe(1);
    expect(api.items[0]?.id).toBe(1);
    expect(getMarketApiPage(data, "flux", parseFluxQuery(new URLSearchParams("q=a+pump&minMomentum=999"))).total).toBe(0);
  });
});

describe("Public market query validation", () => {
  it.each(["cash=-1", "limit=101", "limit=0", "offset=1000001", "minVolume=NaN", "minVolume=1e100", "q=" + "a".repeat(101), "admin=true", "limit=1&limit=2"])("rejects %s on both endpoints", (query) => {
    expect(() => parseAlchQuery(new URLSearchParams(query))).toThrow();
    expect(() => parseFluxQuery(new URLSearchParams(query))).toThrow();
  });
  it("rejects invalid endpoint-specific choices", () => {
    expect(() => parseAlchQuery(new URLSearchParams("mode=free"))).toThrow();
    expect(() => parseFluxQuery(new URLSearchParams("radar=buy"))).toThrow();
    expect(() => parseFluxQuery(new URLSearchParams("sort=alchProfit"))).toThrow();
  });
  it("returns structured uncached validation errors with CORS", async () => {
    const parsed = parseAlchQuery(new URLSearchParams());
    expect(parsed.limit).toBe(50);
    expect(parsed.offset).toBe(0);
    let failure: unknown;
    try { parseAlchQuery(new URLSearchParams("mode=bad")); } catch (error) { failure = error; }
    expect(failure).toBeDefined();
    const response = marketApiError(failure);
    expect(response.status).toBe(400);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ error: "Invalid query parameters" });
  });
});