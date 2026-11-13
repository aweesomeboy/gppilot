import type { MarketTab, ScreenerItem } from "./market-screener";

export function summaryCandidates(rows: ScreenerItem[], tab: MarketTab) {
  return rows.filter((row) => tab === "flux" ? row.signal != null :
    (tab === "alch" ? row.alchProfit ?? 0 : tab === "coffer" ? row.cofferSaving ?? 0 : row.profit ?? 0) > 0
  ).slice(0, 8).map((row) => ({
    name: row.name,
    profit: tab === "alch" ? row.alchProfit : tab === "coffer" ? row.cofferSaving : row.profit,
    volume: row.volume, momentum: row.momentum, confidence: row.confidence,
    roi: tab === "alch" ? row.alchRoi : tab === "coffer" ? row.cofferDiscount : row.roi,
    limit: row.limit, signal: row.signal, volumeSpike: row.volumeSpike, fluxChange: row.fluxChange,
  }));
}