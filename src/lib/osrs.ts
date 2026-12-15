import { queryOptions } from "@tanstack/react-query";
import { getMarket, type MarketItem } from "./osrs.functions";

export const marketQuery = queryOptions({
  queryKey: ["market"],
  queryFn: () => getMarket(),
  staleTime: 60_000,
  refetchInterval: 60_000,
});

export const slugify = (n: string) =>
  n
    .toLowerCase()
    .replace(/['()]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const iconUrl = (icon: string) =>
  `https://oldschool.runescape.wiki/images/${encodeURIComponent(icon.replace(/ /g, "_"))}`;

/** GE tax: 2% of sell price, capped at 5m, items sold under 50gp exempt. */
export const geTax = (sell: number) =>
  sell < 50 ? 0 : Math.min(Math.floor(sell * 0.02), 5_000_000);

export function breakEvenSellPrice(buy: number) {
  if (!Number.isFinite(buy) || buy < 0) return null;
  let low = Math.ceil(buy);
  let high = low + 5_000_001;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (mid - geTax(mid) >= buy) high = mid;
    else low = mid + 1;
  }
  return low;
}

export const NATURE_RUNE_ID = 561;

export function fmt(n: number | null | undefined, short = false) {
  if (n == null || !isFinite(n)) return "—";
  if (short) {
    const a = Math.abs(n);
    if (a >= 1e9) return `${+(n / 1e9).toFixed(2)}b`;
    if (a >= 1e6) return `${+(n / 1e6).toFixed(2)}m`;
    if (a >= 1e4) return `${+(n / 1e3).toFixed(1)}k`;
  }
  return Math.round(n).toLocaleString("en-US");
}
export const signed = (n: number | null, short = true) =>
  n == null ? "—" : `${n > 0 ? "+" : ""}${fmt(n, short)}`;

export function ago(t: number | null) {
  if (!t) return "—";
  const s = Math.max(0, Date.now() / 1000 - t);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export type Metrics = MarketItem & {
  slug: string;
  margin: number | null;
  tax: number | null;
  profit: number | null;
  roi: number | null;
  volume: number;
  potential: number | null;
  pressure: number | null; // 0..1 share of volume that was instant-buys
  momentum: number | null; // latest mid vs 24h avg mid
  confidence: number; // 0..100
  lastTrade: number | null;
  alchProfit: number | null;
};

export function computeMetrics(it: MarketItem, natPrice: number | null): Metrics {
  const { high, low } = it;
  const tax = high != null ? geTax(high) : null;
  const margin = high != null && low != null ? high - low : null;
  const profit = margin != null && tax != null ? margin - tax : null;
  const roi = profit != null && low ? (profit / low) * 100 : null;
  const volume = it.highVol + it.lowVol;
  const pressure = volume ? it.highVol / volume : null;
  const mid = high != null && low != null ? (high + low) / 2 : null;
  const avgMid = it.avgHigh && it.avgLow ? (it.avgHigh + it.avgLow) / 2 : (it.avgHigh ?? it.avgLow);
  const momentum = mid && avgMid ? ((mid - avgMid) / avgMid) * 100 : null;
  const lastTrade = Math.max(it.highTime ?? 0, it.lowTime ?? 0) || null;
  const age = Math.max(
    Math.abs(Date.now() / 1000 - (it.highTime ?? 0)),
    Math.abs(Date.now() / 1000 - (it.lowTime ?? 0)),
  );
  const volScore = Math.min(1, Math.log10(volume + 1) / 4); // 10k/day = full
  const freshScore = age < 600 ? 1 : age < 3600 ? 0.75 : age < 21600 ? 0.45 : age < 86400 ? 0.2 : 0;
  const spreadScore = roi == null ? 0 : roi < 0 ? 0.2 : roi > 50 ? 0.2 : 1;
  const confidence = Math.round((volScore * 0.5 + freshScore * 0.35 + spreadScore * 0.15) * 100);
  const potential = profit != null && it.limit ? profit * it.limit : null;
  const alchProfit = it.highalch && high != null ? it.highalch - high - (natPrice ?? 0) : null;
  return {
    ...it,
    slug: slugify(it.name),
    margin,
    tax,
    profit,
    roi,
    volume,
    potential,
    pressure,
    momentum,
    confidence,
    lastTrade,
    alchProfit,
  };
}

export function allMetrics(items: MarketItem[]) {
  const nat = items.find((i) => i.id === NATURE_RUNE_ID)?.high ?? null;
  return items.map((i) => computeMetrics(i, nat));
}

export const confidenceLabel = (c: number) => (c >= 70 ? "High" : c >= 40 ? "Medium" : "Low");
