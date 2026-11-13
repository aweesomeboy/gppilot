import { describe, expect, it } from "vitest";
import { screenerItems } from "@/lib/market-screener";
import { summaryCandidates } from "@/lib/market-summary";
import type { MarketItem } from "@/lib/osrs.functions";

const item: MarketItem = { id: 1, name: "Rune platebody", examine: "", icon: "", members: false, limit: 70, value: 65000, highalch: 39000, lowalch: 26000, high: 38000, low: 37000, highTime: null, lowTime: null, avgHigh: 40000, avgLow: 40000, highVol: 14400, lowVol: 14400, guidePrice: 40000, recentHigh: 38000, recentLow: 38000, recentVolume: 200 };
const rows = screenerItems([item, { ...item, id: 561, name: "Nature rune", high: 100 }]);
describe("AI market summary observations", () => {
  it("passes after-tax profit, observed volume and momentum without revaluation", () => {
    expect(summaryCandidates(rows, "flips")[0]).toMatchObject({ name: "Rune platebody", profit: 240, volume: 28800, momentum: -6.25 });
  });
  it("uses alch profit and coffer savings rather than flip profit", () => {
    expect(summaryCandidates(rows, "alch")[0]?.profit).toBe(900);
    expect(summaryCandidates(rows, "coffer")[0]?.profit).toBe(4000);
  });
  it("excludes nonprofitable trades but retains flux signals", () => {
    const negative = rows.map(row => ({ ...row, profit: -1 }));
    expect(summaryCandidates(negative, "flips")).toEqual([]);
    expect(summaryCandidates(negative, "flux")[0]?.signal).toBe("dump");
  });
  it("bounds the summary to eight entries in current result order and preserves unknown momentum", () => {
    const row = rows[0]; if (!row) throw new Error("Missing fixture");
    const candidates = summaryCandidates(Array.from({ length: 12 }, (_, index) => ({ ...row, name: `Item ${index}`, momentum: null })), "flips");
    expect(candidates).toHaveLength(8);
    expect(candidates[0]?.name).toBe("Item 0");
    expect(candidates[7]?.name).toBe("Item 7");
    expect(candidates[0]?.momentum).toBeNull();
  });
});