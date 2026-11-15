import { describe, expect, it } from "vitest";
import { liveWindow, nearestChartPoint, pointsInWindow, visiblePriceDomain, zoomedTimeWindow } from "@/lib/chart-window";

describe("Live chart window", () => {
  it("covers exactly the last 24 hours", () => {
    const now = Date.UTC(2026, 10, 14, 11);
    expect(liveWindow(now)).toEqual([Date.UTC(2026, 10, 13, 11), now]);
  });
  it("excludes older and future observations while keeping boundary observations", () => {
    const end = Date.UTC(2026, 10, 14, 11);
    const start = end - 86_400_000;
    const points = [start - 300_000, start, end, end + 300_000].map((t) => ({ timestamp: t / 1000 }));
    expect(pointsInWindow(points, liveWindow(end))).toEqual([points[1], points[2]]);
  });
  it("zooms around the cursor and keeps the price and volume time domains aligned", () => {
    expect(zoomedTimeWindow([0, 86_400_000], 2, -250, 1000)).toEqual([10_800_000, 54_000_000]);
    expect(zoomedTimeWindow([0, 86_400_000], 1, 0, 1000)).toEqual([0, 86_400_000]);
  });
  it("rescales prices to visible observations instead of offscreen spikes", () => {
    expect(visiblePriceDomain([{ t: 0, high: 1000, low: 900 }, { t: 10, high: 110, low: 100 }], [5, 15])).toEqual([99, 111]);
  });
  it("pans a full-day view without requiring zoom first", () => {
    expect(zoomedTimeWindow([0, 86_400_000], 1, 250, 1000)).toEqual([-21_600_000, 64_800_000]);
  });
  it("selects the closest visible observation for touch and hover details", () => {
    const points = [{ t: 0 }, { t: 300_000 }, { t: 600_000 }];
    expect(nearestChartPoint(points, 430_000, [200_000, 700_000])).toEqual({ t: 300_000 });
    expect(nearestChartPoint(points, 50_000, [200_000, 700_000])).toEqual({ t: 300_000 });
    expect(nearestChartPoint(points, 0, [1, 2])).toBeUndefined();
  });
  it("uses only enabled price lines and leaves missing prices unknown", () => {
    expect(visiblePriceDomain([{ t: 10, high: 110, low: 100 }], [5, 15], false, true)).toEqual([99, 101]);
    expect(visiblePriceDomain([{ t: 10, high: null, low: null }], [5, 15])).toBeUndefined();
  });
});