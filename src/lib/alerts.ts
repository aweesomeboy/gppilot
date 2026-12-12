import { z } from "zod";
import type { ListFilters } from "./list-filters";
import {
  affordableQuantity,
  filterFlips,
  filterMarketTab,
  screenerItems,
  type ScreenerItem,
} from "./market-screener";
import { iconUrl } from "./osrs";
import type { MarketItem } from "./osrs.functions";

export const ALERT_TYPES = ["flip", "alch", "dump", "pump"] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

const numericParam = z
  .string()
  .trim()
  .min(1)
  .refine((value) => Number.isFinite(Number(value)), "Must be a finite number")
  .transform(Number)
  .pipe(z.number().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER));
const nonnegativeParam = numericParam.pipe(z.number().nonnegative());
const confidenceParam = numericParam.pipe(z.number().min(0).max(100));
const cashParam = numericParam.pipe(z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER));
const itemIdParam = z
  .string()
  .regex(/^\d+$/, "IDs must be positive integers")
  .transform(Number)
  .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER));
const itemIdListParam = z.preprocess(
  (value) => (typeof value === "string" ? value.split(",").map((id) => id.trim()) : value),
  z
    .array(itemIdParam)
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, "IDs must be unique")
    .transform((ids) => [...ids].sort((a, b) => a - b)),
);
const typeListParam = z
  .preprocess(
    (value) => (typeof value === "string" ? value.split(",").map((type) => type.trim()) : value),
    z
      .array(z.enum(ALERT_TYPES))
      .min(1)
      .max(ALERT_TYPES.length)
      .refine((types) => new Set(types).size === types.length, "Types must be unique")
      .transform((types) => ALERT_TYPES.filter((type) => types.includes(type))),
  )
  .default(["flip", "dump"]);

const alertQuerySchema = z
  .object({
    types: typeListParam,
    cash: cashParam.optional(),
    membership: z.enum(["all", "p2p", "f2p"]).default("all"),
    risk: z.enum(["conservative", "balanced", "aggressive"]).default("balanced"),
    include: itemIdListParam.optional().default([]),
    exclude: itemIdListParam.optional().default([]),
    minProfit: numericParam.optional(),
    minRoi: numericParam.optional(),
    maxRoi: numericParam.optional(),
    minVolume: nonnegativeParam.optional(),
    maxVolume: nonnegativeParam.optional(),
    minConfidence: confidenceParam.optional(),
    minLimit: nonnegativeParam.optional(),
    minPrice: nonnegativeParam.optional(),
    maxPrice: nonnegativeParam.optional(),
    minBudgetedProfit: numericParam.optional(),
    minSpike: nonnegativeParam.optional(),
    minChange: numericParam.optional(),
    maxChange: numericParam.optional(),
    q: z.string().trim().max(100).default(""),
    limit: z.preprocess(
      (value) => value ?? "10",
      numericParam.pipe(z.number().int().min(1).max(25)),
    ),
  })
  .strict()
  .superRefine((query, context) => {
    for (const range of ["Roi", "Volume", "Price", "Change"] as const) {
      const min = query[`min${range}`];
      const max = query[`max${range}`];
      if (min !== undefined && max !== undefined && min > max) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [`min${range}`],
          message: `min${range} must be less than or equal to max${range}`,
        });
      }
    }
  });

export type AlertQuery = z.infer<typeof alertQuerySchema>;

export function parseAlertQuery(searchParams: URLSearchParams): AlertQuery {
  const values: Record<string, string> = {};
  for (const [key, value] of searchParams) {
    if (Object.hasOwn(values, key)) {
      throw new z.ZodError([{ code: "custom", path: [key], message: "Repeated query parameter" }]);
    }
    values[key] = value;
  }
  return alertQuerySchema.parse(values);
}

type AlertMetrics = {
  profit: number | null;
  roi: number | null;
  volume: number;
  confidence: number;
  limit: number | null;
  price: number | null;
  affordableQuantity: number | null;
  budgetedProfit: number | null;
  spike: number | null;
  change: number | null;
};

function boundedScore(value: number | null, scale: number) {
  if (value == null || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(100, (Math.log1p(value) / Math.log1p(scale)) * 100);
}

/** A deterministic 0–100 rank; inputs are calculated observations, never predictions. */
export function scoreAlert(
  type: AlertType,
  metrics: Pick<AlertMetrics, "budgetedProfit" | "roi" | "volume" | "confidence" | "spike">,
) {
  const budgetedProfit = boundedScore(metrics.budgetedProfit, 1_000_000);
  const roi = Math.max(0, Math.min(100, (metrics.roi ?? 0) * 5));
  const volume = boundedScore(metrics.volume, 100_000);
  const confidence = Math.max(0, Math.min(100, metrics.confidence));
  const baseline = budgetedProfit * 0.3 + roi * 0.25 + volume * 0.2 + confidence * 0.25;
  const score =
    type === "dump" || type === "pump"
      ? baseline * 0.9 + boundedScore(metrics.spike, 4) * 0.1
      : baseline;
  return Math.round(score * 10) / 10;
}

function amount(value: number | null) {
  return value == null ? "unknown" : `${Math.round(value).toLocaleString("en-US")} GP`;
}

function reasonFor(type: AlertType, metrics: AlertMetrics) {
  if (type === "dump" || type === "pump") {
    const change =
      metrics.change == null
        ? "unknown"
        : `${metrics.change >= 0 ? "+" : ""}${metrics.change.toFixed(2)}%`;
    const spike = metrics.spike == null ? "unknown" : `${metrics.spike.toFixed(2)}x`;
    return `Observed ${type} signal: ${change} versus the 24h baseline and ${spike} recent volume at ${metrics.confidence.toFixed(0)}% confidence; net flip profit ${amount(metrics.profit)}.`;
  }
  const label = type === "alch" ? "Alchemy estimate" : "GE flip";
  const roi = metrics.roi == null ? "unknown" : `${metrics.roi.toFixed(2)}%`;
  const volume = Math.round(metrics.volume).toLocaleString("en-US");
  return `${label}: ${amount(metrics.profit)} per item at ${roi} ROI; ${volume} observed trades in 24h at ${metrics.confidence.toFixed(0)}% confidence.`;
}

type AlertCandidate = {
  type: AlertType;
  market: ScreenerItem;
};

function range(min: number | undefined, max: number | undefined) {
  return { min: min?.toString() ?? "", max: max?.toString() ?? "" };
}

function makeSharedFilters(query: AlertQuery, priceField: "low" | "buyPrice"): ListFilters {
  return {
    membership: query.membership,
    profitable: false,
    skill: "all",
    ranges: {
      profit: range(query.minProfit, undefined),
      roi: range(query.minRoi, query.maxRoi),
      volume: range(query.minVolume, query.maxVolume),
      confidence: range(query.minConfidence, undefined),
      limit: range(query.minLimit, undefined),
      [priceField]: range(query.minPrice, query.maxPrice),
    },
  };
}

function matchesRange(value: number | null, min: number | undefined, max: number | undefined) {
  if (min === undefined && max === undefined) return true;
  return (
    value != null &&
    Number.isFinite(value) &&
    (min === undefined || value >= min) &&
    (max === undefined || value <= max)
  );
}

function primaryMetrics(candidate: AlertCandidate, cash: number | null): AlertMetrics {
  const item = candidate.market;
  const alch = candidate.type === "alch";
  const price = item.buyPrice;
  const unitCost = alch ? item.alchCost : item.low;
  const quantity = affordableQuantity(unitCost, item.limit, cash);
  const profit = alch ? item.alchProfit : item.profit;
  const roi = alch ? item.alchRoi : item.roi;
  return {
    profit,
    roi,
    volume: item.volume,
    confidence: item.confidence,
    limit: item.limit,
    price,
    affordableQuantity: quantity,
    budgetedProfit: alch
      ? item.alchLimitProfit
      : quantity != null && item.profit != null
        ? quantity * item.profit
        : null,
    spike: item.volumeSpike,
    change: item.fluxChange,
  };
}

function matchesAlertThresholds(
  candidate: AlertCandidate,
  query: AlertQuery,
  metrics: AlertMetrics,
) {
  return (
    matchesRange(metrics.profit, query.minProfit, undefined) &&
    matchesRange(metrics.roi, query.minRoi, query.maxRoi) &&
    matchesRange(metrics.volume, query.minVolume, query.maxVolume) &&
    matchesRange(metrics.confidence, query.minConfidence, undefined) &&
    matchesRange(metrics.limit, query.minLimit, undefined) &&
    matchesRange(metrics.price, query.minPrice, query.maxPrice) &&
    matchesRange(metrics.budgetedProfit, query.minBudgetedProfit, undefined) &&
    matchesRange(metrics.spike, query.minSpike, undefined) &&
    matchesRange(metrics.change, query.minChange, query.maxChange)
  );
}

function serializeAlert(candidate: AlertCandidate, cash: number | null) {
  const { type, market } = candidate;
  const metrics = primaryMetrics(candidate, cash);
  const alch = type === "alch";
  const sellPrice = alch ? market.highalch : market.high;
  const roundedBuy = market.buyPrice == null ? "unknown" : Math.round(market.buyPrice);
  const roundedSell = sellPrice == null ? "unknown" : Math.round(sellPrice);
  const budgetedProfit = metrics.budgetedProfit;
  return {
    alertKey: `${type}:${market.id}:${roundedBuy}:${roundedSell}`,
    type,
    score: scoreAlert(type, metrics),
    reason: reasonFor(type, metrics),
    id: market.id,
    name: market.name,
    slug: market.slug,
    itemPath: `https://gppilot.lovable.app/item/${market.slug}`,
    iconUrl: iconUrl(market.icon),
    members: market.members,
    buyPrice: market.buyPrice,
    sellPrice,
    netProfit: metrics.profit,
    roiPercent: metrics.roi,
    buyLimit4h: market.limit,
    affordableQuantity: metrics.affordableQuantity,
    budgetedProfit,
    volume24h: market.volume,
    confidence: market.confidence,
    signal: market.signal,
    priceChangePercent: market.fluxChange,
    volumeSpike: market.volumeSpike,
  };
}

function normalizedFilters(query: AlertQuery) {
  return {
    types: query.types,
    cash: query.cash ?? null,
    membership: query.membership,
    risk: query.risk,
    include: query.include,
    exclude: query.exclude,
    minProfit: query.minProfit ?? null,
    minRoi: query.minRoi ?? null,
    maxRoi: query.maxRoi ?? null,
    minVolume: query.minVolume ?? null,
    maxVolume: query.maxVolume ?? null,
    minConfidence: query.minConfidence ?? null,
    minLimit: query.minLimit ?? null,
    minPrice: query.minPrice ?? null,
    maxPrice: query.maxPrice ?? null,
    minBudgetedProfit: query.minBudgetedProfit ?? null,
    minSpike: query.minSpike ?? null,
    minChange: query.minChange ?? null,
    maxChange: query.maxChange ?? null,
    q: query.q,
    limit: query.limit,
  };
}

export function getAlertApiPage(marketItems: MarketItem[], query: AlertQuery) {
  const cash = query.cash ?? null;
  const types = new Set(query.types);
  const patient = screenerItems(marketItems, cash, "patient");
  const instant = screenerItems(marketItems, cash, "instant");
  const queryText = query.q.toLowerCase();
  const candidates: AlertCandidate[] = [];
  const include = new Set(query.include);
  const exclude = new Set(query.exclude);

  if (types.has("flip") || types.has("dump") || types.has("pump")) {
    const matches = filterFlips(patient, {
      cash,
      risk: query.risk,
      query: query.q,
      filters: makeSharedFilters(query, "low"),
    });
    for (const market of matches) {
      if (types.has("flip")) candidates.push({ type: "flip", market });
      if (market.signal === "dump" && types.has("dump")) candidates.push({ type: "dump", market });
      if (market.signal === "pump" && types.has("pump")) candidates.push({ type: "pump", market });
    }
  }

  if (types.has("alch")) {
    const matches = filterMarketTab(instant, "alch", {
      cash,
      query: query.q,
      filters: makeSharedFilters(query, "buyPrice"),
    });
    candidates.push(...matches.map((market) => ({ type: "alch" as const, market })));
  }

  const filtered = candidates.filter((candidate) => {
    if (exclude.has(candidate.market.id)) return false;
    if (include.size > 0 && !include.has(candidate.market.id)) return false;
    if (!candidate.market.name.toLowerCase().includes(queryText)) return false;
    return matchesAlertThresholds(candidate, query, primaryMetrics(candidate, cash));
  });
  const items = filtered
    .map((candidate) => serializeAlert(candidate, cash))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.netProfit ?? Number.NEGATIVE_INFINITY) - (a.netProfit ?? Number.NEGATIVE_INFINITY) ||
        (b.volume24h ?? 0) - (a.volume24h ?? 0) ||
        a.id - b.id ||
        a.type.localeCompare(b.type),
    )
    .slice(0, query.limit);

  return {
    total: filtered.length,
    count: items.length,
    limit: query.limit,
    filters: normalizedFilters(query),
    items,
  };
}

export function getAlertApiResponse(
  marketItems: MarketItem[],
  query: AlertQuery,
  generatedAt: string,
  marketAt: number,
) {
  return {
    source: "RuneScape Wiki Real-Time Prices API",
    generatedAt,
    priceUpdatedAt: new Date(marketAt).toISOString(),
    ...getAlertApiPage(marketItems, query),
  };
}
