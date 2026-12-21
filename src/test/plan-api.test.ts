import { describe, expect, it } from "vitest";
import { buildPublicPlan, parsePlanQuery } from "@/lib/plan-api";
import type { MarketItem } from "@/lib/osrs.functions";

const now = Math.floor(Date.now() / 1000);
const makeItem = (
  id: number,
  name: string,
  low: number,
  high: number,
  limit: number,
  highVol = 500,
  lowVol = 500,
): MarketItem => ({
  id,
  name,
  examine: "",
  icon: `${name}.png`,
  members: false,
  limit,
  value: high,
  highalch: null,
  lowalch: null,
  high,
  low,
  highTime: now,
  lowTime: now,
  avgHigh: high,
  avgLow: low,
  highVol,
  lowVol,
});

describe("public plan API", () => {
  it("requires a positive safe-integer cash stack and defaults to eight slots", () => {
    expect(parsePlanQuery(new URLSearchParams("cash=5000000"))).toEqual({
      cash: 5000000,
      slots: 8,
    });
    expect(parsePlanQuery(new URLSearchParams("cash=100&slots=1"))).toEqual({
      cash: 100,
      slots: 1,
    });
    for (const query of [
      "",
      "cash=0",
      "cash=-1",
      "cash=1.5",
      "cash=1e2",
      "cash=0x10",
      "cash=1e100",
      "cash=100&slots=0",
      "cash=100&slots=9",
      "cash=100&slots=1.5",
      "cash=100&debug=true",
      "cash=100&cash=200",
    ]) {
      expect(() => parsePlanQuery(new URLSearchParams(query))).toThrow();
    }
  });

  it("reuses Balanced flip eligibility and allocates an equal share up to the 4h limits", () => {
    const items = [
      makeItem(1, "Rune platebody", 100, 110, 5),
      makeItem(2, "Dragon item", 200, 250, 1),
      makeItem(3, "Low confidence item", 100, 110, 100, 1, 1),
      makeItem(4, "High ROI item", 100, 150, 100),
      makeItem(5, "Loss item", 100, 101, 100),
    ];
    const result = buildPublicPlan(items, { cash: 1000, slots: 2 }, Date.UTC(2026, 11, 21));

    expect(result).toMatchObject({
      updatedAt: "2026-12-21T00:00:00.000Z",
      totalCost: 700,
      totalProfit: 85,
      items: [
        {
          itemId: 2,
          name: "Dragon item",
          buyPrice: 200,
          sellPrice: 250,
          quantity: 1,
          cost: 200,
          profit: 45,
          roi: 22.5,
          volume24h: 1000,
        },
        {
          itemId: 1,
          name: "Rune platebody",
          buyPrice: 100,
          sellPrice: 110,
          quantity: 5,
          cost: 500,
          profit: 40,
          roi: 8,
          volume24h: 1000,
        },
      ],
    });
    expect(
      result.items.every(
        (item) => item.quantity <= (items.find((source) => source.id === item.itemId)?.limit ?? 0),
      ),
    ).toBe(true);
    expect(result.totalCost).toBeLessThanOrEqual(1000);
  });

  it("redistributes equal shares across candidates that fit and does not exceed per-item limits", () => {
    const items = [
      makeItem(1, "Too costly for half", 51, 56, 100),
      makeItem(2, "Affordable one", 40, 45, 100),
      makeItem(3, "Limit capped", 20, 25, 1),
    ];
    const result = buildPublicPlan(items, { cash: 100, slots: 2 }, now * 1000);

    expect(result.items.map((item) => item.itemId)).toEqual([2, 3]);
    expect(result.items.map((item) => item.quantity)).toEqual([1, 1]);
    expect(result.totalCost).toBe(60);
    expect(result.totalCost).toBeLessThanOrEqual(100);
  });

  it("reduces the slot count and recalculates the equal share when too few picks fit", () => {
    const items = [
      makeItem(1, "Higher-ranked item", 70, 85, 100),
      makeItem(2, "Lower-ranked item", 60, 70, 1),
    ];
    const result = buildPublicPlan(items, { cash: 120, slots: 2 }, now * 1000);

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      itemId: 1,
      quantity: 1,
      cost: 70,
    });
    expect(result.totalCost).toBeLessThanOrEqual(120);
  });

  it("returns an empty real plan when no Balanced profitable candidates qualify", () => {
    const result = buildPublicPlan(
      [makeItem(1, "No volume", 100, 110, 10, 0, 0)],
      { cash: 500, slots: 8 },
      now * 1000,
    );
    expect(result.items).toEqual([]);
    expect(result.totalCost).toBe(0);
    expect(result.totalProfit).toBe(0);
  });
});
