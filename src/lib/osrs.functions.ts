import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { fetchTimeseriesBatch, timeseriesBatchInputSchema } from "./time-series-batch";

const BASE = "https://prices.runescape.wiki/api/v1/osrs";
const UA = { "User-Agent": "osrs-flip-tool (lovable app) - contact via app" };

export type MarketItem = {
  id: number;
  name: string;
  examine: string;
  members: boolean;
  icon: string;
  limit: number | null;
  value: number;
  lowalch: number | null;
  highalch: number | null;
  high: number | null;
  highTime: number | null;
  low: number | null;
  lowTime: number | null;
  avgHigh: number | null;
  avgLow: number | null;
  highVol: number;
  lowVol: number;
  guidePrice?: number | null;
  recentHigh?: number | null;
  recentLow?: number | null;
  recentVolume?: number | null;
};

type Cache = { at: number; items: MarketItem[] };
let cache: Cache | null = null;
let mappingCache: any[] | null = null;
let guideCache: { at: number; prices: Record<string, { price?: number }> } | null = null;

async function getGuidePrices() {
  if (guideCache && Date.now() - guideCache.at < 3_600_000) return guideCache.prices;
  try {
    const response = await fetch("https://chisel.weirdgloop.org/gazproj/gazbot/os_dump.json", {
      headers: UA,
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return guideCache?.prices ?? {};
    const prices = (await response.json()) as Record<string, { price?: number }>;
    guideCache = { at: Date.now(), prices };
    return prices;
  } catch {
    return guideCache?.prices ?? {};
  }
}

async function getJson(path: string) {
  const r = await fetch(`${BASE}${path}`, {
    headers: UA,
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`Wiki API ${path} failed: ${r.status}`);
  return r.json();
}

export const getMarket = createServerFn({ method: "GET" }).handler(async () => {
  if (cache && Date.now() - cache.at < 60_000) return cache;
  const [mapping, latest, day, recent, guides] = await Promise.all([
    mappingCache ? Promise.resolve(mappingCache) : getJson("/mapping"),
    getJson("/latest"),
    getJson("/24h"),
    getJson("/5m").catch(() => null),
    getGuidePrices(),
  ]);
  mappingCache = mapping;
  const items: MarketItem[] = (mapping as any[]).map((m) => {
    const l = latest.data[m.id] ?? {};
    const d = day.data[m.id] ?? {};
    const short = recent?.data?.[m.id];
    return {
      id: m.id,
      name: m.name,
      examine: m.examine ?? "",
      members: !!m.members,
      icon: m.icon ?? "",
      limit: m.limit ?? null,
      value: m.value ?? 0,
      lowalch: m.lowalch ?? null,
      highalch: m.highalch ?? null,
      high: l.high ?? null,
      highTime: l.highTime ?? null,
      low: l.low ?? null,
      lowTime: l.lowTime ?? null,
      avgHigh: d.avgHighPrice ?? null,
      avgLow: d.avgLowPrice ?? null,
      highVol: d.highPriceVolume ?? 0,
      lowVol: d.lowPriceVolume ?? 0,
      guidePrice: guides[m.id]?.price ?? null,
      recentHigh: short?.avgHighPrice ?? null,
      recentLow: short?.avgLowPrice ?? null,
      recentVolume: recent ? (short?.highPriceVolume ?? 0) + (short?.lowPriceVolume ?? 0) : null,
    };
  });
  cache = { at: Date.now(), items };
  return cache;
});

export type SeriesPoint = {
  timestamp: number;
  avgHighPrice: number | null;
  avgLowPrice: number | null;
  highPriceVolume: number;
  lowPriceVolume: number;
};

export type TimeseriesBatchEntry =
  { id: number; points: SeriesPoint[] } | { id: number; error: string };

async function getTimeseriesPoints(id: number, step: "5m" | "1h" | "6h" | "24h") {
  const j = await getJson(`/timeseries?timestep=${step}&id=${id}`);
  return (j.data ?? []) as SeriesPoint[];
}

export const getTimeseries = createServerFn({ method: "GET" })
  .inputValidator((d) =>
    z.object({ id: z.number().int().positive(), step: z.enum(["5m", "1h", "6h", "24h"]) }).parse(d),
  )
  .handler(async ({ data }) => getTimeseriesPoints(data.id, data.step));

export const getTimeseriesBatch = createServerFn({ method: "POST" })
  .inputValidator((d) => timeseriesBatchInputSchema.parse(d))
  .handler(async ({ data }): Promise<TimeseriesBatchEntry[]> =>
    (await fetchTimeseriesBatch(data.ids, (id) => getTimeseriesPoints(id, data.step))).map(
      (entry) => ("error" in entry ? entry : { id: entry.id, points: entry.value }),
    ),
  );
