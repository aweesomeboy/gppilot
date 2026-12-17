import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { bucketGloop, TOP_N, volume24, type GloopPoint, type WikiCandle } from "./pattern";

export const WIKI = "https://prices.runescape.wiki/api/v2/osrs";
const UA = { "User-Agent": "GpPilot OSRS market alerts" };

export type MappingItem = {
  id: number;
  name: string;
  members?: boolean;
  limit?: number | null;
  [key: string]: unknown;
};
export type LatestQuote = {
  high: number | null;
  highTime: number;
  low: number | null;
  lowTime: number;
};
export type Candidate = { item: MappingItem; quote: LatestQuote; volume1h: number };

type CacheEntry<T> = { at: number; value: T };
const mappingCache: { at: number; value: MappingItem[] }[] = [];
const latestCache: { at: number; value: Record<string, LatestQuote> }[] = [];
const hourCache: {
  at: number;
  value: Record<string, { highPriceVolume?: number; lowPriceVolume?: number }>;
}[] = [];
const timeseriesCache = new Map<
  number,
  { at: number; value: { data: WikiCandle[]; timestep: number } }
>();
const gloopCache = new Map<number, { at: number; value: GloopPoint[] }>();

async function wiki(path: string) {
  const response = await fetch(`${WIKI}${path}`, {
    headers: UA,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`OSRS Wiki quote feed returned ${response.status}`);
  return response.json() as Promise<any>;
}

export const getArbitrageUniverse = createServerFn({ method: "GET" }).handler(async () => {
  let mapping: MappingItem[];
  if (mappingCache[0] && Date.now() - mappingCache[0].at < 86400000)
    mapping = mappingCache[0].value;
  else {
    const raw = await wiki("/mapping");
    mapping = Array.isArray(raw) ? raw : Array.isArray(raw.data) ? raw.data : [];
    mappingCache[0] = { at: Date.now(), value: mapping };
  }
  let latest: Record<string, LatestQuote>;
  if (latestCache[0] && Date.now() - latestCache[0].at < 60000) latest = latestCache[0].value;
  else {
    const raw = await wiki("/latest");
    latest = raw.data ?? {};
    latestCache[0] = { at: Date.now(), value: latest };
  }
  let hour: Record<string, { highPriceVolume?: number; lowPriceVolume?: number }>;
  if (hourCache[0] && Date.now() - hourCache[0].at < 300000) hour = hourCache[0].value;
  else {
    const raw = await wiki("/1h");
    hour = raw.data ?? {};
    hourCache[0] = { at: Date.now(), value: hour };
  }
  const candidates = mapping
    .map((item) => {
      const quote = latest[String(item.id)];
      const h = hour[String(item.id)];
      if (!quote || !h) return null;
      const volume1h = (Number(h.highPriceVolume) || 0) + (Number(h.lowPriceVolume) || 0);
      if (volume1h <= 0) return null;
      return { item, quote, volume1h };
    })
    .filter((value): value is Candidate => value !== null)
    .sort((a, b) => b.volume1h - a.volume1h)
    .slice(0, TOP_N);
  const times = [...candidates]
    .flatMap(({ quote }) => [quote.highTime, quote.lowTime])
    .filter((t) => t > 0);
  return { candidates, mapped: mapping.length, asOf: times.length ? Math.max(...times) : 0 };
});

export const getArbitrageHistories = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({ ids: z.array(z.number().int().positive()).min(1).max(8) }).parse(input),
  )
  .handler(async ({ data }) => {
    return Promise.all(
      data.ids.map(async (id) => {
        try {
          const [gloop, wikiHistory] = await Promise.all([
            (async () => {
              const cached = gloopCache.get(id);
              if (cached && Date.now() - cached.at < 3600000) return cached.value;
              const response = await fetch(
                `https://api.weirdgloop.org/exchange/history/osrs/last90d?id=${id}`,
                { headers: UA, signal: AbortSignal.timeout(12000) },
              );
              if (!response.ok)
                throw new Error(`Weird Gloop 90-day history returned ${response.status}`);
              const raw = (await response.json()) as Record<string, GloopPoint[]>;
              const points = raw[String(id)];
              if (!Array.isArray(points) || points.length === 0)
                throw new Error(`Weird Gloop returned no 90-day history for item ${id}`);
              const clean = [...points]
                .filter((p) => p.price > 0 && Number.isFinite(p.timestamp))
                .sort((a, b) => a.timestamp - b.timestamp);
              gloopCache.set(id, { at: Date.now(), value: clean });
              return clean;
            })(),
            (async () => {
              const cached = timeseriesCache.get(id);
              if (cached && Date.now() - cached.at < 3600000) return cached.value;
              const raw = await wiki(`/timeseries?id=${id}&lookback=30d`);
              const dataArray = Array.isArray(raw.data) ? raw.data : [];
              const clean = { data: dataArray as WikiCandle[], timestep: Number(raw.timestep) };
              timeseriesCache.set(id, { at: Date.now(), value: clean });
              return clean;
            })(),
          ]);
          const history = bucketGloop(gloop);
          return { id, history, quoteHistory: wikiHistory, volume24: volume24(gloop) };
        } catch {
          return { id, error: true as const };
        }
      }),
    );
  });
