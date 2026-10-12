import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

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
};

type Cache = { at: number; items: MarketItem[] };
let cache: Cache | null = null;
let mappingCache: any[] | null = null;

async function getJson(path: string) {
  const r = await fetch(`${BASE}${path}`, { headers: UA });
  if (!r.ok) throw new Error(`Wiki API ${path} failed: ${r.status}`);
  return r.json();
}

export const getMarket = createServerFn({ method: "GET" }).handler(async () => {
  if (cache && Date.now() - cache.at < 60_000) return cache;
  const [mapping, latest, day] = await Promise.all([
    mappingCache ? Promise.resolve(mappingCache) : getJson("/mapping"),
    getJson("/latest"),
    getJson("/24h"),
  ]);
  mappingCache = mapping;
  const items: MarketItem[] = (mapping as any[]).map((m) => {
    const l = latest.data[m.id] ?? {};
    const d = day.data[m.id] ?? {};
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

export const getTimeseries = createServerFn({ method: "GET" })
  .inputValidator((d) =>
    z.object({ id: z.number().int().positive(), step: z.enum(["5m", "1h", "6h", "24h"]) }).parse(d),
  )
  .handler(async ({ data }) => {
    const j = await getJson(`/timeseries?timestep=${data.step}&id=${data.id}`);
    return (j.data ?? []) as SeriesPoint[];
  });
