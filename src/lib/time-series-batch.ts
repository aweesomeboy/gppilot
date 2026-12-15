import { z } from "zod";

export const TIMESERIES_BATCH_SIZE = 10;
export const TIMESERIES_BATCH_CONCURRENCY = 2;

export const timeseriesBatchInputSchema = z
  .object({
    ids: z.array(z.number().int().positive()).min(1).max(TIMESERIES_BATCH_SIZE),
    step: z.enum(["5m", "1h", "6h", "24h"]),
  })
  .refine(({ ids }) => new Set(ids).size === ids.length, "IDs must be unique");

export type BatchFetchResult<T> = { id: number; value: T } | { id: number; error: string };

export async function fetchTimeseriesBatch<T>(
  ids: number[],
  fetchOne: (id: number) => Promise<T>,
): Promise<Array<BatchFetchResult<T>>> {
  const results: Array<BatchFetchResult<T>> = new Array(ids.length);
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(TIMESERIES_BATCH_CONCURRENCY, ids.length) },
    async () => {
      while (nextIndex < ids.length) {
        const index = nextIndex++;
        const id = ids[index]!;
        try {
          results[index] = { id, value: await fetchOne(id) };
        } catch (error) {
          results[index] = {
            id,
            error: error instanceof Error ? error.message : "Price history request failed",
          };
        }
      }
    },
  );
  await Promise.all(workers);
  return results;
}
