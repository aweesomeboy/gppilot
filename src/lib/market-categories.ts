import type { ScreenerItem, MarketTab } from "./market-screener";

export const MARKET_CATEGORIES = ["all", "high-volume", "high-roi", "dump", "pump", "safe-stable", "quick-scalps"] as const;
export const ALCH_CATEGORIES = ["all", "high-volume", "high-roi", "quick-scalps"] as const;
export type MarketCategory = typeof MARKET_CATEGORIES[number];
export const CATEGORY_LABELS: Record<MarketCategory, string> = {
  all: "All opportunities", "high-volume": "High volume", "high-roi": "High ROI",
  dump: "Market dumps", pump: "Market pumps", "safe-stable": "Safe & stable", "quick-scalps": "Quick scalps",
};
export function categorySort(category: MarketCategory, tab: MarketTab): keyof ScreenerItem {
  if (category === "high-volume") return "volume";
  if (category === "high-roi") return tab === "alch" ? "alchRoi" : "roi";
  if (category === "dump") return "volumeSpike";
  if (category === "pump") return "momentum";
  if (category === "safe-stable") return "confidence";
  return tab === "alch" ? category === "quick-scalps" ? "alchLimitProfit" : "alchProfit" : "potential";
}
/** Presets intersect with user filters; volume measures observations, not fill speed. */
export function matchesCategory(item: ScreenerItem, category: MarketCategory, tab: "flips" | "alch") {
  switch (category) {
    case "high-volume": return item.volume >= 25_000;
    case "high-roi": { const roi = tab === "alch" ? item.alchRoi : item.roi; return roi != null && roi >= 5; }
    case "dump": return tab === "flips" && item.signal === "dump";
    case "pump": return tab === "flips" && item.signal === "pump";
    case "safe-stable": return tab === "flips" && item.confidence >= 80 && item.volume >= 1000 && item.roi != null && Math.abs(item.roi) <= 10;
    case "quick-scalps": return item.limit != null && item.limit >= 1000;
    default: return true;
  }
}