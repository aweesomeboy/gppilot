import type { TimeArbitrageResult } from "./time-arbitrage.functions";

export function toPublicTimeArbitrageResponse(result: TimeArbitrageResult) {
  return {
    source: "Weird Gloop and RuneScape Wiki historical prices",
    generatedAt: new Date(result.at).toISOString(),
    priceUpdatedAt:
      result.priceUpdatedAt == null ? null : new Date(result.priceUpdatedAt).toISOString(),
    stale: result.stale,
    total: result.items.length,
    count: result.items.length,
    totals: result.totals,
    items: result.items,
  };
}
