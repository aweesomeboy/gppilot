import { describe, expect, it } from "vitest";
import {
  fetchTimeseriesBatch,
  TIMESERIES_BATCH_SIZE,
  timeseriesBatchInputSchema,
} from "@/lib/time-series-batch";

describe("hourly-history request batches", () => {
  it("accepts bounded unique item IDs and rejects invalid batches", () => {
    const ids = Array.from({ length: TIMESERIES_BATCH_SIZE }, (_, index) => index + 1);
    expect(timeseriesBatchInputSchema.parse({ ids, step: "1h" })).toEqual({ ids, step: "1h" });
    expect(() =>
      timeseriesBatchInputSchema.parse({
        ids: [...ids, TIMESERIES_BATCH_SIZE + 1],
        step: "1h",
      }),
    ).toThrow();
    expect(() => timeseriesBatchInputSchema.parse({ ids: [1, 1], step: "1h" })).toThrow();
    expect(() => timeseriesBatchInputSchema.parse({ ids: [0], step: "1h" })).toThrow();
  });

  it("keeps per-item failures visible while limiting upstream concurrency", async () => {
    let active = 0;
    let maxActive = 0;
    const results = await fetchTimeseriesBatch([1, 2, 3, 4], async (id) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active--;
      if (id === 2) throw new Error("Wiki API unavailable");
      return `history-${id}`;
    });

    expect(maxActive).toBe(2);
    expect(results).toEqual([
      { id: 1, value: "history-1" },
      { id: 2, error: "Wiki API unavailable" },
      { id: 3, value: "history-3" },
      { id: 4, value: "history-4" },
    ]);
  });
});
