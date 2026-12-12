import { z } from "zod";
import { MARKET_CATEGORIES, categorySort } from "./market-categories";
import type { ListFilters } from "./list-filters";
import { affordableQuantity, compareNumbers, filterFlips, screenerItems, type ScreenerItem } from "./market-screener";
import { iconUrl } from "./osrs";
import type { MarketItem } from "./osrs.functions";

const numericParam = z.string().trim().min(1).refine((value) => Number.isFinite(Number(value)), "Must be a finite number").transform(Number).pipe(z.number().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER));
const cashParam = numericParam.pipe(z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER));
const pageSizeParam = numericParam.pipe(z.number().int().min(1).max(100));
const offsetParam = numericParam.pipe(z.number().int().nonnegative().max(1_000_000));
const booleanParam = z.enum(["true", "false", "1", "0"]).transform((value) => value === "true" || value === "1");

export const flipQuerySchema = z.object({
  cash: cashParam.optional(),
  category: z.enum(MARKET_CATEGORIES).default("all"),
  risk: z.enum(["conservative", "balanced", "aggressive"]).default("balanced"),
  minVolume: numericParam.optional(),
  maxVolume: numericParam.optional(),
  minProfit: numericParam.optional(),
  maxProfit: numericParam.optional(),
  minRoi: numericParam.optional(),
  maxRoi: numericParam.optional(),
  minPrice: numericParam.optional(),
  maxPrice: numericParam.optional(),
  minLimit: numericParam.optional(),
  maxLimit: numericParam.optional(),
  minPotential: numericParam.optional(),
  maxPotential: numericParam.optional(),
  minConfidence: numericParam.optional(),
  maxConfidence: numericParam.optional(),
  minMomentum: numericParam.optional(),
  maxMomentum: numericParam.optional(),
  membership: z.enum(["all", "p2p", "f2p"]).default("all"),
  profitable: z.preprocess((value) => value ?? "false", booleanParam),
  q: z.string().trim().max(100).default(""),
  sort: z.enum(["name", "potential", "profit", "roi", "volume", "low", "limit", "confidence", "momentum", "volumeSpike", "fluxChange"]).optional(),
  direction: z.enum(["asc", "desc"]).default("desc"),
  limit: z.preprocess((value) => value ?? "50", pageSizeParam),
  offset: z.preprocess((value) => value ?? "0", offsetParam),
}).strict();

export type FlipApiQuery = z.infer<typeof flipQuerySchema>;

export function parseFlipQuery(searchParams: URLSearchParams): FlipApiQuery {
  const values: Record<string, string> = {};
  for (const [key, value] of searchParams) {
    if (Object.hasOwn(values, key)) throw new z.ZodError([{ code: "custom", path: [key], message: "Repeated query parameter" }]);
    values[key] = value;
  }
  return flipQuerySchema.parse(values);
}

const RANGE_PARAMS = [
  ["low", "minPrice", "maxPrice"],
  ["profit", "minProfit", "maxProfit"],
  ["roi", "minRoi", "maxRoi"],
  ["volume", "minVolume", "maxVolume"],
  ["limit", "minLimit", "maxLimit"],
  ["potential", "minPotential", "maxPotential"],
  ["confidence", "minConfidence", "maxConfidence"],
  ["momentum", "minMomentum", "maxMomentum"],
] as const;

function listFilters(query: FlipApiQuery): ListFilters {
  const ranges: ListFilters["ranges"] = {};
  for (const [key, minKey, maxKey] of RANGE_PARAMS) {
    const min = query[minKey];
    const max = query[maxKey];
    if (min !== undefined || max !== undefined) ranges[key] = { min: min?.toString() ?? "", max: max?.toString() ?? "" };
  }
  return { ranges, membership: query.membership, profitable: query.profitable, skill: "all" };
}

function serializeSuggestion(item: ScreenerItem, cash: number | null) {
  const affordableQty = affordableQuantity(item.low, item.limit, cash);
  return {
    id: item.id,
    name: item.name,
    slug: item.slug,
    itemPath: `/item/${item.slug}`,
    iconUrl: iconUrl(item.icon),
    members: item.members,
    buyPrice: item.low,
    sellPrice: item.high,
    margin: item.margin,
    geTax: item.tax,
    netProfit: item.profit,
    roiPercent: item.roi,
    buyLimit4h: item.limit,
    profitPerLimit: item.potential,
    affordableQuantity: affordableQty,
    budgetedProfit: affordableQty != null && item.profit != null ? affordableQty * item.profit : null,
    volume24h: item.volume,
    volumePressure: item.pressure,
    confidence: item.confidence,
    momentumPercent: item.momentum,
    lastTrade: item.lastTrade,
    signal: item.signal,
    priceChangePercent: item.fluxChange,
    volumeSpike: item.volumeSpike,
    volume5m: item.recentVolume ?? null,
  };
}

export function getFlipApiPage(marketItems: MarketItem[], query: FlipApiQuery) {
  const cash = query.cash ?? null;
  const filters = listFilters(query);
  const sort = query.sort ?? categorySort(query.category, "flips");
  const direction = query.direction === "asc" ? 1 : -1;
  const rows = filterFlips(screenerItems(marketItems, cash), {
    cash,
    risk: query.risk,
    category: query.category,
    filters,
    query: query.q,
  }).sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) * direction : compareNumbers(a[sort], b[sort], direction));
  const items = rows.slice(query.offset, query.offset + query.limit).map((item) => serializeSuggestion(item, cash));
  return {
    total: rows.length,
    count: items.length,
    offset: query.offset,
    limit: query.limit,
    filters: {
      cash,
      risk: query.risk,
      membership: query.membership,
      profitable: query.profitable,
      search: query.q,
      ranges: filters.ranges,
      category: query.category,
      sort,
      direction: query.direction,
    },
    items,
  };
}
