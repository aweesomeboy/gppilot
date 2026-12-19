import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  bucketGloop,
  TOP_N,
  volume24,
  type GloopPoint,
  type LongRangeHistory,
  type WikiCandle,
} from "./pattern";

export const WIKI = "https://prices.runescape.wiki/api/v2/osrs";
const UA = { "User-Agent": "GpPilot OSRS market alerts" };

export type MappingItem = {
  id: number;
  name: string;
  members?: boolean;
  limit?: number | null;
};
export type LatestQuote = {
  high: number | null;
  highTime: number | null;
  low: number | null;
  lowTime: number | null;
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
const longRangeCache = new Map<string, { at: number; value: LongRangeHistory }>();
const gloopCache = new Map<number, { at: number; value: GloopPoint[] }>();

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseMappingItem(value: unknown): MappingItem | null {
  const item = asRecord(value);
  if (
    !item ||
    !Number.isSafeInteger(item["id"]) ||
    typeof item["name"] !== "string" ||
    (item["members"] != null && typeof item["members"] !== "boolean") ||
    (item["limit"] != null && (!Number.isSafeInteger(item["limit"]) || Number(item["limit"]) < 1))
  )
    return null;
  return {
    id: Number(item["id"]),
    name: item["name"],
    ...(typeof item["members"] === "boolean" ? { members: item["members"] } : {}),
    ...(item["limit"] === null || isFiniteNumber(item["limit"]) ? { limit: item["limit"] } : {}),
  };
}

function parseLatestQuotes(value: unknown): Record<string, LatestQuote> {
  const data = asRecord(asRecord(value)?.["data"]);
  const quotes: Record<string, LatestQuote> = {};
  if (!data) return quotes;
  for (const [id, value] of Object.entries(data)) {
    const quote = asRecord(value);
    if (!quote) continue;
    quotes[id] = {
      high: isFiniteNumber(quote["high"]) ? quote["high"] : null,
      highTime: isFiniteNumber(quote["highTime"]) ? quote["highTime"] : null,
      low: isFiniteNumber(quote["low"]) ? quote["low"] : null,
      lowTime: isFiniteNumber(quote["lowTime"]) ? quote["lowTime"] : null,
    };
  }
  return quotes;
}

function parseHourVolumes(
  value: unknown,
): Record<string, { highPriceVolume?: number; lowPriceVolume?: number }> {
  const data = asRecord(asRecord(value)?.["data"]);
  const volumes: Record<string, { highPriceVolume?: number; lowPriceVolume?: number }> = {};
  if (!data) return volumes;
  for (const [id, value] of Object.entries(data)) {
    const volume = asRecord(value);
    if (!volume) continue;
    const highPriceVolume = volume["highPriceVolume"];
    const lowPriceVolume = volume["lowPriceVolume"];
    if (!isFiniteNumber(highPriceVolume) && !isFiniteNumber(lowPriceVolume)) continue;
    volumes[id] = {
      ...(isFiniteNumber(highPriceVolume) ? { highPriceVolume } : {}),
      ...(isFiniteNumber(lowPriceVolume) ? { lowPriceVolume } : {}),
    };
  }
  return volumes;
}

async function wiki(path: string) {
  const response = await fetch(`${WIKI}${path}`, {
    headers: UA,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`OSRS Wiki quote feed returned ${response.status}`);
  return (await response.json()) as unknown;
}

export const getArbitrageUniverse = createServerFn({ method: "GET" }).handler(async () => {
  let mapping: MappingItem[];
  if (mappingCache[0] && Date.now() - mappingCache[0].at < 86400000)
    mapping = mappingCache[0].value;
  else {
    const raw = await wiki("/mapping");
    const wrapped = asRecord(raw)?.["data"];
    const rawItems = Array.isArray(raw) ? raw : Array.isArray(wrapped) ? wrapped : [];
    mapping = rawItems.map(parseMappingItem).filter((item): item is MappingItem => item !== null);
    if (!mapping.length) throw new Error("OSRS Wiki returned no usable item mapping.");
    mappingCache[0] = { at: Date.now(), value: mapping };
  }
  let latest: Record<string, LatestQuote>;
  if (latestCache[0] && Date.now() - latestCache[0].at < 60000) latest = latestCache[0].value;
  else {
    latest = parseLatestQuotes(await wiki("/latest"));
    if (!Object.keys(latest).length) throw new Error("OSRS Wiki returned no usable latest quotes.");
    latestCache[0] = { at: Date.now(), value: latest };
  }
  let hour: Record<string, { highPriceVolume?: number; lowPriceVolume?: number }>;
  if (hourCache[0] && Date.now() - hourCache[0].at < 300000) hour = hourCache[0].value;
  else {
    hour = parseHourVolumes(await wiki("/1h"));
    if (!Object.keys(hour).length) throw new Error("OSRS Wiki returned no usable hourly volumes.");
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
    .filter((t): t is number => t != null && t > 0);
  return { candidates, mapped: mapping.length, asOf: times.length ? Math.max(...times) : 0 };
});

export const getArbitrageHistories = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({ ids: z.array(z.number().int().positive()).min(1).max(8) }).parse(input),
  )
  .handler(async ({ data }) => {
    return Promise.all(
      data.ids.map(async (id) => {
        const failures: Array<{ source: "Weird Gloop" | "OSRS Wiki"; message: string }> = [];
        let gloop: GloopPoint[] | null = null;
        let gloopCachedAt: number | null = null;
        let wikiHistory: { data: WikiCandle[]; timestep: number } | null = null;
        let wikiCachedAt: number | null = null;

        try {
          const cached = gloopCache.get(id);
          if (cached) {
            gloop = cached.value;
            gloopCachedAt = cached.at;
            if (Date.now() - cached.at >= 3600000) gloop = null;
          }
          if (!gloop) {
            const response = await fetch(
              `https://api.weirdgloop.org/exchange/history/osrs/last90d?id=${id}`,
              { headers: UA, signal: AbortSignal.timeout(12000) },
            );
            if (!response.ok)
              throw new Error(`Weird Gloop 90-day history returned ${response.status}`);
            const points: unknown = asRecord(await response.json())?.[String(id)];
            if (!Array.isArray(points) || points.length === 0)
              throw new Error(`Weird Gloop returned no 90-day history for item ${id}`);
            const clean = points
              .map((point) => {
                const parsed = asRecord(point);
                const parsedId =
                  typeof parsed?.["id"] === "string" ? Number(parsed["id"]) : parsed?.["id"];
                if (
                  !parsed ||
                  !Number.isSafeInteger(parsedId) ||
                  Number(parsedId) <= 0 ||
                  !isFiniteNumber(parsed["price"]) ||
                  !isFiniteNumber(parsed["volume"]) ||
                  !isFiniteNumber(parsed["timestamp"])
                )
                  return null;
                return {
                  id: Number(parsedId),
                  price: parsed["price"],
                  volume: parsed["volume"],
                  timestamp: parsed["timestamp"],
                };
              })
              .filter((point): point is GloopPoint => point !== null)
              .filter((point) => point.price > 0)
              .sort((a, b) => a.timestamp - b.timestamp);
            if (!clean.length)
              throw new Error(`Weird Gloop returned no usable 90-day history for item ${id}`);
            gloop = clean;
            gloopCachedAt = Date.now();
            gloopCache.set(id, { at: gloopCachedAt, value: clean });
          }
        } catch (error) {
          failures.push({
            source: "Weird Gloop",
            message: error instanceof Error ? error.message : "Weird Gloop request failed",
          });
          if (gloopCache.has(id)) {
            gloop = gloopCache.get(id)!.value;
            gloopCachedAt = gloopCache.get(id)!.at;
          }
        }

        try {
          const cached = timeseriesCache.get(id);
          if (cached) {
            wikiHistory = cached.value;
            wikiCachedAt = cached.at;
            if (Date.now() - cached.at >= 3600000) wikiHistory = null;
          }
          if (!wikiHistory) {
            const raw = asRecord(await wiki(`/timeseries?id=${id}&lookback=30d`));
            const rawData = raw?.["data"];
            const step = Number(raw?.["timestep"]);
            if (!Array.isArray(rawData) || !Number.isFinite(step) || step <= 0)
              throw new Error(`OSRS Wiki returned invalid time-series data for item ${id}`);
            const dataArray = rawData
              .map((candle) => {
                const parsed = asRecord(candle);
                if (
                  !parsed ||
                  !isFiniteNumber(parsed["timestamp"]) ||
                  !isFiniteNumber(parsed["avgHighPrice"]) ||
                  !isFiniteNumber(parsed["avgLowPrice"]) ||
                  !isFiniteNumber(parsed["highPriceVolume"]) ||
                  !isFiniteNumber(parsed["lowPriceVolume"])
                )
                  return null;
                return {
                  timestamp: parsed["timestamp"],
                  avgHighPrice: parsed["avgHighPrice"],
                  avgLowPrice: parsed["avgLowPrice"],
                  highPriceVolume: parsed["highPriceVolume"],
                  lowPriceVolume: parsed["lowPriceVolume"],
                };
              })
              .filter((candle): candle is WikiCandle => candle !== null);
            wikiHistory = { data: dataArray, timestep: step };
            wikiCachedAt = Date.now();
            timeseriesCache.set(id, { at: wikiCachedAt, value: wikiHistory });
          }
        } catch (error) {
          failures.push({
            source: "OSRS Wiki",
            message: error instanceof Error ? error.message : "OSRS Wiki request failed",
          });
          if (timeseriesCache.has(id)) {
            wikiHistory = timeseriesCache.get(id)!.value;
            wikiCachedAt = timeseriesCache.get(id)!.at;
          }
        }

        if (!gloop || !wikiHistory) {
          return {
            id,
            error: true as const,
            failures,
            gloopCachedAt,
            wikiCachedAt,
          };
        }
        const history = bucketGloop(gloop);
        return {
          id,
          history,
          quoteHistory: wikiHistory,
          volume24: volume24(gloop),
          failures,
          gloopCachedAt,
          wikiCachedAt,
        };
      }),
    );
  });

export const getArbitrageLongHistory = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({
        id: z.number().int().positive(),
        lookback: z.enum(["6m", "1y"]),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const key = `${data.id}:${data.lookback}`;
    const cached = longRangeCache.get(key);
    if (cached && Date.now() - cached.at < 3600000) return cached.value;

    const raw = asRecord(await wiki(`/timeseries?id=${data.id}&lookback=${data.lookback}`));
    const rawData = raw?.["data"];
    const timestep = raw?.["timestep"];
    if (
      !Array.isArray(rawData) ||
      !isFiniteNumber(timestep) ||
      timestep <= 0 ||
      !Number.isSafeInteger(timestep)
    )
      throw new Error(`OSRS Wiki returned invalid ${data.lookback} history for item ${data.id}.`);

    const observations = new Map<number, number>();
    for (const candle of rawData) {
      const parsed = asRecord(candle);
      if (
        !parsed ||
        !isFiniteNumber(parsed["timestamp"]) ||
        parsed["timestamp"] <= 0 ||
        !isFiniteNumber(parsed["avgHighPrice"]) ||
        !isFiniteNumber(parsed["avgLowPrice"]) ||
        parsed["avgHighPrice"] <= 0 ||
        parsed["avgLowPrice"] <= 0
      )
        continue;
      observations.set(parsed["timestamp"], (parsed["avgHighPrice"] + parsed["avgLowPrice"]) / 2);
    }

    const history: LongRangeHistory = {
      id: data.id,
      lookback: data.lookback,
      timestep,
      data: [...observations.entries()]
        .map(([timestamp, price]) => ({ timestamp, price }))
        .sort((a, b) => a.timestamp - b.timestamp),
    };
    if (!history.data.length)
      throw new Error(`OSRS Wiki returned no usable ${data.lookback} history for item ${data.id}.`);

    longRangeCache.set(key, { at: Date.now(), value: history });
    return history;
  });
