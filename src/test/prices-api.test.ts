import { describe, expect, it, vi } from "vitest";
import {
  getPricesApiResponse,
  handlePricesGet,
  handlePricesOptions,
  parsePriceIds,
} from "@/lib/prices-api";
import type { MarketItem } from "@/lib/osrs.functions";

const item: MarketItem = {
  id: 2,
  name: "Dragon scimitar",
  icon: "Dragon scimitar.png",
  examine: "",
  members: true,
  limit: 70,
  value: 1000,
  lowalch: 400,
  highalch: 600,
  high: 1000,
  highTime: 1_700_000_000,
  low: 900,
  lowTime: 1_700_000_001,
  avgHigh: 990,
  avgLow: 910,
  highVol: 120,
  lowVol: 80,
  recentHigh: 995,
  recentLow: 905,
  recentVolume: 12,
};

describe("Public prices API", () => {
  it("parses bounded, unique positive safe integer IDs", () => {
    expect(parsePriceIds(new URLSearchParams("ids=2,42"))).toEqual([2, 42]);
    expect(() =>
      parsePriceIds(
        new URLSearchParams(`ids=${Array.from({ length: 201 }, (_, i) => i + 1).join(",")}`),
      ),
    ).toThrow();
    expect(() => parsePriceIds(new URLSearchParams("ids=2,2"))).toThrow();
  });

  it.each([
    "",
    "ids=",
    "ids=0",
    "ids=-1",
    "ids=1.5",
    "ids=1e2",
    "ids=01",
    "ids=9007199254740992",
    "ids=1&ids=2",
    "ids=1&extra=true",
  ])("rejects malformed or out-of-scope query %s", (query) => {
    expect(() => parsePriceIds(new URLSearchParams(query))).toThrow();
  });

  it("maps requested items in request order and reports unknown IDs", () => {
    const response = getPricesApiResponse([item], [42, 2], 1_700_000_000_000);
    expect(response).toEqual({
      source: "RuneScape Wiki Real-Time Prices API",
      priceUpdatedAt: "2023-11-14T22:13:20.000Z",
      count: 1,
      items: [
        {
          id: 2,
          name: "Dragon scimitar",
          members: true,
          buyLimit4h: 70,
          instantBuyPrice: 1000,
          instantBuyTime: 1_700_000_000,
          instantSellPrice: 900,
          instantSellTime: 1_700_000_001,
          averageBuyPrice5m: 995,
          averageSellPrice5m: 905,
          volume5m: 12,
          averageBuyPrice24h: 990,
          averageSellPrice24h: 910,
          volume24h: 200,
          margin: 100,
          geTax: 20,
          netProfit: 80,
          itemPath: "/item/dragon-scimitar",
        },
      ],
      missingIds: [42],
    });
  });

  it("preserves unavailable observations and uses shared tax rules", () => {
    const unavailable = {
      ...item,
      high: null,
      highTime: null,
      low: null,
      lowTime: null,
      recentHigh: null,
      recentLow: null,
      recentVolume: null,
    };
    const [row] = getPricesApiResponse([unavailable], [2], 0).items;
    expect(row).toMatchObject({
      instantBuyPrice: null,
      instantBuyTime: null,
      instantSellPrice: null,
      instantSellTime: null,
      averageBuyPrice5m: null,
      averageSellPrice5m: null,
      volume5m: null,
      margin: null,
      geTax: null,
      netProfit: null,
    });

    const exempt = getPricesApiResponse([{ ...item, high: 49, low: 40 }], [2], 0).items[0];
    expect(exempt).toMatchObject({ geTax: 0, netProfit: 9 });

    const roundedTax = getPricesApiResponse([{ ...item, high: 149, low: 140 }], [2], 0).items[0];
    expect(roundedTax).toMatchObject({ geTax: 2, netProfit: 7 });
  });

  it("serves CORS-enabled GET and OPTIONS responses and validates before loading market data", async () => {
    const options = handlePricesOptions();
    expect(options.status).toBe(204);
    expect(options.headers.get("Access-Control-Allow-Origin")).toBe("*");

    const getMarketMock = vi.fn(async () => ({ at: 1_700_000_000_000, items: [item] }));
    const response = await handlePricesGet(
      new Request("https://gppilot.example/api/public/prices?ids=2"),
      getMarketMock,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await response.json()).toMatchObject({ count: 1, items: [{ id: 2 }] });

    getMarketMock.mockClear();
    const invalid = await handlePricesGet(
      new Request("https://gppilot.example/api/public/prices?ids=0"),
      getMarketMock,
    );
    expect(invalid.status).toBe(400);
    expect(getMarketMock).not.toHaveBeenCalled();
  });

  it("returns an uncached CORS-enabled 502 when live market data is unavailable", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await handlePricesGet(
        new Request("https://gppilot.example/api/public/prices?ids=2"),
        async () => {
          throw new Error("Wiki API unavailable");
        },
      );

      expect(response.status).toBe(502);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({
        error: "Live prices are temporarily unavailable. Please try again.",
      });
      expect(consoleError).toHaveBeenCalledOnce();
    } finally {
      consoleError.mockRestore();
    }
  });
});
