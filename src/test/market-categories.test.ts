import { describe, expect, it } from "vitest";
import { categorySort, matchesCategory } from "@/lib/market-categories";
import { getFlipApiPage, parseFlipQuery } from "@/lib/flips-api";
import { getMarketApiPage, parseAlchQuery } from "@/lib/market-api";
import { filterFlips, screenerItems } from "@/lib/market-screener";
import { emptyFilters } from "@/lib/list-filters";
import { NATURE_RUNE_ID } from "@/lib/osrs";
import type { MarketItem } from "@/lib/osrs.functions";
const item: MarketItem = { id: 1, name: "Test item", icon: "Test.png", examine: "", members: false,
  limit: 1000, value: 500, highalch: 300, lowalch: 200, high: 200, low: 100,
  highTime: Math.floor(Date.now()/1000), lowTime: Math.floor(Date.now()/1000),
  avgHigh: 200, avgLow: 100, highVol: 12500, lowVol: 12500,
  recentHigh: 180, recentLow: 90, recentVolume: 300 };
const nature = { ...item, id: NATURE_RUNE_ID, name: "Nature rune", high: 10, highalch: 0 };
const base = screenerItems([item])[0];
if (!base) throw new Error("Missing fixture");
describe("Shared opportunity categories", () => {
  it("high volume requires at least 25000 observed daily trades", () => {
    expect(matchesCategory(base, "high-volume", "flips")).toBe(true);
    expect(matchesCategory({ ...base, volume: 24999 }, "high-volume", "flips")).toBe(false);
  });
  it("high ROI uses the selected type's 5 percent minimum", () => {
    expect(matchesCategory({ ...base, roi: 5, alchRoi: 4.99 }, "high-roi", "flips")).toBe(true);
    expect(matchesCategory({ ...base, roi: 5, alchRoi: 4.99 }, "high-roi", "alch")).toBe(false);
    expect(matchesCategory({ ...base, alchRoi: 5 }, "high-roi", "alch")).toBe(true);
  });
  it("dumps and pumps require the existing observed radar signal", () => {
    expect(matchesCategory(base, "dump", "flips")).toBe(true);
    expect(matchesCategory(base, "pump", "flips")).toBe(false);
    expect(matchesCategory({ ...base, signal: "pump" }, "pump", "flips")).toBe(true);
    expect(matchesCategory({ ...base, signal: null }, "dump", "flips")).toBe(false);
  });
  it("safe stable requires confidence 80, volume 1000 and absolute ROI at most 10", () => {
    const safe = { ...base, confidence: 80, volume: 1000, roi: 10 };
    expect(matchesCategory(safe, "safe-stable", "flips")).toBe(true);
    for (const changed of [{ confidence: 79 }, { volume: 999 }, { roi: 10.01 }, { roi: null }]) {
      expect(matchesCategory({ ...safe, ...changed }, "safe-stable", "flips")).toBe(false);
    }
  });
  it("quick scalps requires a known 4h limit of at least 1000", () => {
    expect(matchesCategory(base, "quick-scalps", "flips")).toBe(true);
    expect(matchesCategory({ ...base, limit: 999 }, "quick-scalps", "flips")).toBe(false);
    expect(matchesCategory({ ...base, limit: null }, "quick-scalps", "flips")).toBe(false);
  });
  it("uses the same category and manual filter intersection on site and API", () => {
    const filters = { ...emptyFilters(), ranges: { volume: { min: "30000", max: "" } } };
    const site = filterFlips(screenerItems([item]), { cash: null, risk: "aggressive", category: "high-volume", filters });
    const api = getFlipApiPage([item], parseFlipQuery(new URLSearchParams("category=high-volume&risk=aggressive&minVolume=30000")));
    expect(api.items.map((m) => m.id)).toEqual(site.map((m) => m.id));
    expect(api.total).toBe(0);
  });
  it("uses category defaults but honors explicit sorting", () => {
    const page = getFlipApiPage([item], parseFlipQuery(new URLSearchParams("category=dump&risk=aggressive")));
    expect(page.filters.sort).toBe("volumeSpike");
    expect(page.items[0]).toMatchObject({ signal: "dump", volume5m: 300 });
    expect(getFlipApiPage([item], parseFlipQuery(new URLSearchParams("category=dump&sort=name&risk=aggressive"))).filters.sort).toBe("name");
    expect(categorySort("high-roi", "alch")).toBe("alchRoi");
    expect(getMarketApiPage([item, nature], "alch", parseAlchQuery(new URLSearchParams("category=high-volume"))).filters.sort).toBe("volume");
  });
  it("rejects invalid categories, alch radar categories and duplicate flip parameters", () => {
    expect(() => parseFlipQuery(new URLSearchParams("category=unknown"))).toThrow();
    expect(() => parseAlchQuery(new URLSearchParams("category=dump"))).toThrow();
    expect(() => parseFlipQuery(new URLSearchParams("category=all&category=dump"))).toThrow();
    expect(() => parseFlipQuery(new URLSearchParams("minVolume=1e100"))).toThrow();
  });
});
