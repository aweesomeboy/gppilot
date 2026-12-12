import { describe, expect, it } from "vitest";
import { getAlertApiPage, getAlertApiResponse, parseAlertQuery, scoreAlert } from "@/lib/alerts";
import { screenerItems } from "@/lib/market-screener";
import { NATURE_RUNE_ID } from "@/lib/osrs";
import type { MarketItem } from "@/lib/osrs.functions";

const now = Math.floor(Date.now() / 1000);
const base: MarketItem = {
  id: 1,
  name: "Rune platebody",
  examine: "",
  icon: "Rune platebody.png",
  members: false,
  limit: 1000,
  value: 1000,
  lowalch: 1000,
  highalch: 1500,
  high: 1200,
  low: 1000,
  highTime: now,
  lowTime: now,
  avgHigh: 1200,
  avgLow: 1000,
  highVol: 50_000,
  lowVol: 40_000,
};
const nature: MarketItem = {
  ...base,
  id: NATURE_RUNE_ID,
  name: "Nature rune",
  limit: 10_000,
  highalch: 0,
  high: 100,
  low: 95,
  avgHigh: 100,
  avgLow: 95,
};
const dump: MarketItem = {
  ...base,
  id: 2,
  name: "Dumped platebody",
  recentHigh: 800,
  recentLow: 700,
  recentVolume: 1000,
};
const pump: MarketItem = {
  ...base,
  id: 3,
  name: "Pumped platebody",
  recentHigh: 1500,
  recentLow: 1400,
  recentVolume: 1000,
};

describe("Public alerts API", () => {
  it("uses shared flip and alchemy calculations and returns normalized item fields", () => {
    const query = parseAlertQuery(new URLSearchParams("types=flip,alch&cash=5000&risk=aggressive"));
    const result = getAlertApiResponse(
      [base, nature],
      query,
      "2026-12-12T20:00:00.000Z",
      Date.parse("2026-12-12T19:59:00.000Z"),
    );
    const flip = result.items.find((item) => item.type === "flip");
    const alch = result.items.find((item) => item.type === "alch");
    if (!flip || !alch) throw new Error("Missing expected flip or alchemy alert");
    expect(result).toMatchObject({
      source: "RuneScape Wiki Real-Time Prices API",
      generatedAt: "2026-12-12T20:00:00.000Z",
      priceUpdatedAt: "2026-12-12T19:59:00.000Z",
      total: 3,
      count: 3,
      limit: 10,
    });
    expect(flip).toMatchObject({
      alertKey: "flip:1:1000:1200",
      buyPrice: 1000,
      sellPrice: 1200,
      netProfit: 176,
      buyLimit4h: 1000,
      affordableQuantity: 5,
      volume24h: 90_000,
      itemPath: "https://gppilot.lovable.app/item/rune-platebody",
      budgetedProfit: 880,
      signal: null,
    });
    expect(flip?.roiPercent).toBeCloseTo(17.6);
    expect(alch).toMatchObject({
      alertKey: "alch:1:1200:1500",
      buyPrice: 1200,
      sellPrice: 1500,
      netProfit: 200,
      buyLimit4h: 1000,
      affordableQuantity: 3,
      volume24h: 90_000,
      budgetedProfit: 600,
    });
    expect(flip?.reason).toContain("GE flip:");
    expect(alch?.reason).toContain("Alchemy estimate:");
    expect(flip?.score).toBe(
      scoreAlert("flip", {
        budgetedProfit: flip.budgetedProfit,
        roi: 17.6,
        volume: flip.volume24h,
        confidence: flip.confidence,
        spike: null,
      }),
    );
    expect(flip?.reason).toContain(`${flip.confidence.toFixed(0)}% confidence`);
    expect(alch?.reason).toContain(`${alch.confidence.toFixed(0)}% confidence`);
    expect(flip?.priceChangePercent).toBeNull();
  });

  it("matches inclusive ranges and the minimum budgeted-profit threshold", () => {
    const query = parseAlertQuery(
      new URLSearchParams(
        "types=flip&risk=aggressive&cash=5000&minProfit=176&minBudgetedProfit=880",
      ),
    );
    const result = getAlertApiPage([base, nature], query);
    expect(result.total).toBe(1);
    expect(result.items.map((item) => item.id)).toEqual([1]);
    expect(result.filters).toMatchObject({
      types: ["flip"],
      minProfit: 176,
      minBudgetedProfit: 880,
    });
  });

  it("applies normalized include and exclude ID lists with exclusion precedence", () => {
    const includeQuery = parseAlertQuery(
      new URLSearchParams("types=flip&risk=aggressive&include=2,1"),
    );
    expect(includeQuery.include).toEqual([1, 2]);
    expect(getAlertApiPage([base, dump, pump], includeQuery).filters).toMatchObject({
      include: [1, 2],
      exclude: [],
    });
    expect(getAlertApiPage([base, dump, pump], includeQuery).items.map((item) => item.id)).toEqual([
      1, 2,
    ]);

    const excludeQuery = parseAlertQuery(
      new URLSearchParams("types=flip&risk=aggressive&include=1,2&exclude=2"),
    );
    expect(excludeQuery.exclude).toEqual([2]);
    expect(getAlertApiPage([base, dump, pump], excludeQuery).items.map((item) => item.id)).toEqual([
      1,
    ]);
    expect(getAlertApiPage([base], parseAlertQuery(new URLSearchParams("exclude=1"))).total).toBe(
      0,
    );
  });

  it("applies cash, membership, and risk constraints through shared matching", () => {
    const market = [base];
    expect(
      getAlertApiPage(
        market,
        parseAlertQuery(new URLSearchParams("types=flip&risk=balanced&membership=f2p")),
      ).total,
    ).toBe(1);
    expect(
      getAlertApiPage(
        market,
        parseAlertQuery(new URLSearchParams("types=flip&risk=aggressive&membership=p2p")),
      ).total,
    ).toBe(0);
    expect(
      getAlertApiPage(market, parseAlertQuery(new URLSearchParams("types=flip&risk=conservative")))
        .total,
    ).toBe(0);
    expect(
      getAlertApiPage(
        market,
        parseAlertQuery(new URLSearchParams("types=flip&cash=999&risk=aggressive")),
      ).total,
    ).toBe(0);
  });

  it("returns dump and pump signal alerts with stable keys and deterministic reasons", () => {
    const query = parseAlertQuery(
      new URLSearchParams("types=dump,pump&risk=aggressive&minSpike=2&minChange=-40&maxChange=40"),
    );
    const result = getAlertApiPage([dump, pump], query);
    expect(result.total).toBe(2);
    expect(result.items.map((item) => item.alertKey).sort()).toEqual([
      "dump:2:1000:1200",
      "pump:3:1000:1200",
    ]);
    expect(result.items.find((item) => item.type === "dump")?.reason).toContain(
      "Observed dump signal:",
    );
    expect(result.items.find((item) => item.type === "pump")?.reason).toContain(
      "Observed pump signal:",
    );
    for (const item of result.items) {
      expect(item.reason).toContain("versus the 24h baseline");
      expect(item.reason).toContain("recent volume");
      expect(item.reason).toContain(`${item.confidence.toFixed(0)}% confidence`);
    }
    expect(getAlertApiPage([dump, pump], query).items.map((item) => item.reason)).toEqual(
      result.items.map((item) => item.reason),
    );
  });

  it("uses rounded buy and sell prices in stable alert keys", () => {
    const query = parseAlertQuery(new URLSearchParams("types=flip&risk=aggressive"));
    const first = getAlertApiPage([base], query).items[0];
    const sameRoundedPrices = getAlertApiPage([{ ...base, high: 1200.4 }], query).items[0];
    const changedSell = getAlertApiPage([{ ...base, high: 1201 }], query).items[0];
    expect(first?.alertKey).toBe("flip:1:1000:1200");
    expect(sameRoundedPrices?.alertKey).toBe(first?.alertKey);
    expect(changedSell?.alertKey).toBe("flip:1:1000:1201");
    expect(first).not.toHaveProperty("budgetRequired");
    expect(first).not.toHaveProperty("volumePressure");
    expect(first).not.toHaveProperty("alchValue");
  });

  it("applies every alert metric range inclusively", () => {
    const metric = screenerItems([dump])[0];
    if (
      !metric ||
      metric.profit == null ||
      metric.roi == null ||
      metric.volumeSpike == null ||
      metric.fluxChange == null ||
      metric.low == null ||
      metric.limit == null
    ) {
      throw new Error("Missing observed alert metrics");
    }
    const params = new URLSearchParams({
      types: "dump",
      risk: "aggressive",
      minProfit: String(metric.profit),
      minRoi: String(metric.roi),
      maxRoi: String(metric.roi),
      minVolume: String(metric.volume),
      maxVolume: String(metric.volume),
      minConfidence: String(metric.confidence),
      minLimit: String(metric.limit),
      minPrice: String(metric.low),
      maxPrice: String(metric.low),
      minBudgetedProfit: String(metric.profit * metric.limit),
      minSpike: String(metric.volumeSpike),
      minChange: String(metric.fluxChange),
      maxChange: String(metric.fluxChange),
    });
    expect(getAlertApiPage([dump], parseAlertQuery(params)).total).toBe(1);
    params.set("minProfit", String(metric.profit + 1));
    expect(getAlertApiPage([dump], parseAlertQuery(params)).total).toBe(0);
  });

  it("defaults the requested types and limit", () => {
    const query = parseAlertQuery(new URLSearchParams());
    expect(query.types).toEqual(["flip", "dump"]);
    expect(query.limit).toBe(10);
    expect(query.include).toEqual([]);
    expect(query.exclude).toEqual([]);
  });

  it("rejects unknown, repeated, reversed, malformed, and out-of-contract parameters", () => {
    const maximumIdList = Array.from({ length: 200 }, (_, index) => index + 1).join(",");
    expect(parseAlertQuery(new URLSearchParams(`include=${maximumIdList}`)).include).toHaveLength(
      200,
    );
    for (const value of [
      "admin=true",
      "types=flip,flip",
      "types=all",
      "cash=1&cash=2",
      "minRoi=5&maxRoi=4",
      "minSpike=-1",
      "minConfidence=101",
      "maxProfit=4",
      "minBudget=20",
      "limit=26",
      `q=${"a".repeat(101)}`,
      "include=0",
      "exclude=1,1",
      `include=${maximumIdList},201`,
      "exclude=9007199254740992",
    ]) {
      expect(() => parseAlertQuery(new URLSearchParams(value))).toThrow();
    }
  });

  it("keeps unavailable metrics unknown when a numeric range is active", () => {
    const result = getAlertApiPage(
      [{ ...base, recentHigh: null, recentLow: null, recentVolume: null }],
      parseAlertQuery(new URLSearchParams("types=flip&risk=aggressive&minSpike=0")),
    );
    expect(result.total).toBe(0);
  });

  it("scores budgeted profit and spike for signals while treating unknown profit as zero", () => {
    const observation = {
      budgetedProfit: 100,
      roi: 5,
      volume: 1000,
      confidence: 60,
      spike: null,
    };
    expect(scoreAlert("flip", observation)).toBe(scoreAlert("flip", observation));
    expect(scoreAlert("flip", { ...observation, budgetedProfit: 200 })).toBeGreaterThan(
      scoreAlert("flip", observation),
    );
    expect(scoreAlert("flip", { ...observation, budgetedProfit: null })).toBeLessThan(
      scoreAlert("flip", observation),
    );
    expect(scoreAlert("dump", { ...observation, spike: 4 })).toBeGreaterThan(
      scoreAlert("dump", { ...observation, spike: 1 }),
    );
  });
});
