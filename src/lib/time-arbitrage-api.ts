import type { TimeArbitrageResult } from "./time-arbitrage.functions";

export const PUBLIC_TIME_ARBITRAGE_CANDIDATE_LIMIT = 48;
export const PUBLIC_TIME_ARBITRAGE_CACHE_CONTROL =
  "public, max-age=15, s-maxage=900, stale-while-revalidate=300";

export function selectPublicTimeArbitrageCandidates<T>(candidates: readonly T[]) {
  return candidates.slice(0, PUBLIC_TIME_ARBITRAGE_CANDIDATE_LIMIT);
}

export type PublicHistorySource = "Weird Gloop" | "OSRS Wiki";

export function summarizePublicHistoryFailures(
  failures: readonly { source: PublicHistorySource; message?: string }[],
) {
  const counts = { weirdGloop: 0, osrsWiki: 0 };
  for (const { source } of failures) {
    if (source === "Weird Gloop") counts.weirdGloop++;
    else counts.osrsWiki++;
  }
  return counts;
}

export function toPublicTimeArbitrageResponse(result: TimeArbitrageResult) {
  const items = result.items.map((item) => ({
    ...item,
    expectedBuyGp: Math.round(item.expectedBuyGp),
    expectedSellGp: Math.round(item.expectedSellGp),
    expectedNetGp: Math.round(item.expectedNetGp),
  }));

  return {
    source: "Weird Gloop and RuneScape Wiki historical prices",
    generatedAt: new Date(result.at).toISOString(),
    priceUpdatedAt:
      result.priceUpdatedAt == null ? null : new Date(result.priceUpdatedAt).toISOString(),
    stale: result.stale,
    total: items.length,
    count: items.length,
    totals: result.totals,
    items,
  };
}
