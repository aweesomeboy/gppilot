import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { StoredHistoryPoint } from "./price-history.server";

const getStoredHistoryInput = z.object({
  itemId: z.number().int().positive().safe(),
  fromTs: z.union([z.string().datetime({ offset: true }), z.number().finite()]),
  toTs: z.union([z.string().datetime({ offset: true }), z.number().finite()]),
  step: z.enum(["1h", "6h"]),
});

export const getStoredHistory = createServerFn({ method: "GET" })
  .inputValidator((input) => getStoredHistoryInput.parse(input))
  .handler(async ({ data }): Promise<StoredHistoryPoint[]> => {
    const { readStoredHistory } = await import("./price-history.server");
    return readStoredHistory(data.itemId, data.fromTs, data.toTs, data.step);
  });
