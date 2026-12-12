import { z } from "zod";
import { ALCH_CATEGORIES, categorySort } from "./market-categories";
import type { ListFilters } from "./list-filters";
import { affordableQuantity, ALCH_CASTS_PER_HOUR, compareNumbers, filterMarketTab, screenerItems } from "./market-screener";
import { iconUrl, NATURE_RUNE_ID } from "./osrs";
import type { MarketItem } from "./osrs.functions";

const numberParam = z.string().trim().min(1).refine((v) => Number.isFinite(Number(v)), "Must be a finite number")
  .transform(Number).pipe(z.number().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER));
const common = z.object({
  cash: numberParam.pipe(z.number().int().nonnegative()).optional(),
  membership: z.enum(["all", "p2p", "f2p"]).default("all"),
  q: z.string().trim().max(100).default(""),
  minVolume: numberParam.optional(), maxVolume: numberParam.optional(),
  direction: z.enum(["asc", "desc"]).default("desc"),
  limit: z.preprocess((v) => v ?? "50", numberParam.pipe(z.number().int().min(1).max(100))),
  offset: z.preprocess((v) => v ?? "0", numberParam.pipe(z.number().int().nonnegative().max(1_000_000))),
});
export const alchQuerySchema = common.extend({
  category: z.enum(ALCH_CATEGORIES).default("all"),
  mode: z.enum(["instant", "patient"]).default("instant"),
  profitable: z.preprocess((v) => v ?? "false", z.enum(["true", "false", "1", "0"]).transform((v) => v === "true" || v === "1")),
  minPrice: numberParam.optional(), maxPrice: numberParam.optional(),
  minProfit: numberParam.optional(), maxProfit: numberParam.optional(),
  minRoi: numberParam.optional(), maxRoi: numberParam.optional(),
  minHourly: numberParam.optional(), maxHourly: numberParam.optional(),
  minLimit: numberParam.optional(), maxLimit: numberParam.optional(),
  sort: z.enum(["name", "buyPrice", "highalch", "alchCost", "alchProfit", "alchRoi", "alchHourly", "limit", "alchLimitProfit", "quantity", "volume", "lastTrade"]).optional(),
}).strict();
export const fluxQuerySchema = common.extend({
  radar: z.enum(["all", "dump", "pump"]).default("all"),
  minChange: numberParam.optional(), maxChange: numberParam.optional(),
  minSpike: numberParam.optional(), maxSpike: numberParam.optional(),
  minRecentVolume: numberParam.optional(), maxRecentVolume: numberParam.optional(),
  minConfidence: numberParam.optional(), maxConfidence: numberParam.optional(),
  minMomentum: numberParam.optional(), maxMomentum: numberParam.optional(),
  sort: z.enum(["name", "high", "low", "fluxChange", "momentum", "recentVolume", "volumeSpike", "volume", "confidence", "lastTrade"]).default("volumeSpike"),
}).strict();
export type AlchApiQuery = z.infer<typeof alchQuerySchema>;
export type FluxApiQuery = z.infer<typeof fluxQuerySchema>;

function parameters(params: URLSearchParams) {
  const values: Record<string, string> = {};
  for (const [key, value] of params) {
    if (Object.hasOwn(values, key)) throw new z.ZodError([{ code: "custom", path: [key], message: "Repeated query parameter" }]);
    values[key] = value;
  }
  return values;
}
export const parseAlchQuery = (params: URLSearchParams) => alchQuerySchema.parse(parameters(params));
export const parseFluxQuery = (params: URLSearchParams) => fluxQuerySchema.parse(parameters(params));

const alchRanges = [
  ["buyPrice", "minPrice", "maxPrice"], ["profit", "minProfit", "maxProfit"],
  ["roi", "minRoi", "maxRoi"], ["alchHourly", "minHourly", "maxHourly"],
  ["limit", "minLimit", "maxLimit"], ["volume", "minVolume", "maxVolume"],
] as const;
const fluxRanges = [
  ["fluxChange", "minChange", "maxChange"], ["volumeSpike", "minSpike", "maxSpike"],
  ["recentVolume", "minRecentVolume", "maxRecentVolume"], ["volume", "minVolume", "maxVolume"],
  ["confidence", "minConfidence", "maxConfidence"], ["momentum", "minMomentum", "maxMomentum"],
] as const;

function rangesFor(query: object, mapping: readonly (readonly [string, string, string])[]) {
  const values = query as Record<string, unknown>;
  const ranges: ListFilters["ranges"] = {};
  for (const [key, minKey, maxKey] of mapping) {
    const min = values[minKey], max = values[maxKey];
    if (min !== undefined || max !== undefined) ranges[key] = {
      min: typeof min === "number" ? String(min) : "", max: typeof max === "number" ? String(max) : "",
    };
  }
  return ranges;
}

export function getMarketApiPage(items: MarketItem[], tab: "alch", query: AlchApiQuery): ReturnType<typeof buildMarketApiPage>;
export function getMarketApiPage(items: MarketItem[], tab: "flux", query: FluxApiQuery): ReturnType<typeof buildMarketApiPage>;
export function getMarketApiPage(items: MarketItem[], tab: "alch" | "flux", query: AlchApiQuery | FluxApiQuery) {
  return buildMarketApiPage(items, tab, query);
}
function buildMarketApiPage(marketItems: MarketItem[], tab: "alch" | "flux", query: AlchApiQuery | FluxApiQuery) {
  const cash = query.cash ?? null;
  const mode = "mode" in query ? query.mode : "instant";
  const radar = "radar" in query ? query.radar : "all";
  const filters: ListFilters = { membership: query.membership, profitable: "profitable" in query && query.profitable,
    skill: "all", ranges: rangesFor(query, tab === "alch" ? alchRanges : fluxRanges) };
  const category = "category" in query ? query.category : "all";
  const sort = query.sort ?? categorySort(category, tab);
  const direction = query.direction === "asc" ? 1 : -1;
  const rows = filterMarketTab(screenerItems(marketItems, cash, mode), tab, { cash, filters, query: query.q, radar, category })
    .sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) * direction : compareNumbers(a[sort], b[sort], direction));
  const items = rows.slice(query.offset, query.offset + query.limit).map((m) => {
    const identity = { id: m.id, name: m.name, slug: m.slug, itemPath: `/item/${m.slug}`, iconUrl: iconUrl(m.icon), members: m.members,
      buyLimit4h: m.limit, volume24h: m.volume, volumePressure: m.pressure, confidence: m.confidence,
      momentumPercent: m.momentum, lastTrade: m.lastTrade };
    if (tab === "flux") return { ...identity, instantBuyPrice: m.high, instantSellPrice: m.low, signal: m.signal,
      priceChangePercent: m.fluxChange, volumeSpike: m.volumeSpike, volume5m: m.recentVolume ?? null,
      averageBuyPrice5m: m.recentHigh ?? null, averageSellPrice5m: m.recentLow ?? null,
      averageBuyPrice24h: m.avgHigh, averageSellPrice24h: m.avgLow };
    return { ...identity, buyPrice: m.buyPrice, alchValue: m.highalch, totalCost: m.alchCost,
      profitPerAlch: m.alchProfit, roiPercent: m.alchRoi, hourlyProfitEstimate: m.alchHourly,
      profitPerLimit: m.alchLimitProfit, affordableQuantity: affordableQuantity(m.alchCost, m.limit, cash) };
  });
  return { total: rows.length, count: items.length, offset: query.offset, limit: query.limit,
    filters: { cash, membership: query.membership, search: query.q, ranges: filters.ranges, sort, direction: query.direction,
      ...(tab === "alch" ? { mode, category, profitable: filters.profitable } : { radar }) },
    assumptions: tab === "alch" ? { natureRunePrice: marketItems.find((m) => m.id === NATURE_RUNE_ID)?.high ?? null,
      castsPerHour: ALCH_CASTS_PER_HOUR, magicLevel: 55, fireStaff: true, geTax: 0,
      note: "Hourly profit and limit fills are estimates, not guaranteed earnings." }
      : { comparison: "Last completed 5m window versus 24h average", minimumChangePercent: 5, minimumVolumeSpike: 2,
        minimumTrades5m: 10, note: "Observed signals are not guaranteed rebounds or buy recommendations." }, items };
}