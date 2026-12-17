import { describe, expect, it } from "vitest";
import { normalizeWikiHourlyResponse, normalizeWikiTimeseries } from "@/lib/price-history";

describe("Wiki price history normalization", () => {
  it("uses the last completed UTC hour when the snapshot has no timestamp", () => {
    const now = Date.UTC(2026, 11, 17, 10, 5);
    const rows = normalizeWikiHourlyResponse(
      {
        data: {
          "2": {
            avgHighPrice: 125,
            avgLowPrice: null,
            highPriceVolume: 12.9,
            lowPriceVolume: 0,
          },
          invalid: { avgHighPrice: 10 },
        },
      },
      now,
    );

    expect(rows).toEqual([
      {
        item_id: 2,
        ts: "2026-12-17T09:00:00.000Z",
        source: "wiki",
        step: "1h",
        avg_high: 125,
        avg_low: null,
        high_volume: 12,
        low_volume: 0,
      },
    ]);
  });

  it("normalizes timestamps to UTC hour starts and keeps 1h and 6h rows distinct", () => {
    const timestamp = Date.UTC(2026, 11, 17, 6, 42) / 1000;
    const point = {
      timestamp,
      avgHighPrice: 101,
      avgLowPrice: 98,
      highPriceVolume: 50,
      lowPriceVolume: 60,
    };

    const hourly = normalizeWikiTimeseries(2, "1h", [point]);
    const sixHourly = normalizeWikiTimeseries(2, "6h", [point]);

    expect(hourly[0]).toMatchObject({
      item_id: 2,
      ts: "2026-12-17T06:00:00.000Z",
      step: "1h",
    });
    expect(sixHourly[0]).toMatchObject({
      item_id: 2,
      ts: "2026-12-17T06:00:00.000Z",
      step: "6h",
    });
  });

  it("rejects malformed top-level responses and skips malformed points", () => {
    expect(() => normalizeWikiHourlyResponse({})).toThrow(/item data/);
    expect(() => normalizeWikiTimeseries(2, "1h", {})).toThrow(/points/);
    expect(normalizeWikiTimeseries(2, "1h", [{ timestamp: "invalid" }])).toEqual([]);
  });
});
