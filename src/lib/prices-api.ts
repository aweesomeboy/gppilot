import { z } from "zod";
import { computeMetrics, slugify } from "./osrs";
import type { MarketItem } from "./osrs.functions";
import { marketApiError, marketJson, publicMarketHeaders } from "./public-market-response";

const priceIdSchema = z
  .string()
  .regex(/^[1-9]\d*$/, "Each ID must be a positive decimal integer")
  .transform(Number)
  .refine(Number.isSafeInteger, "Each ID must be a safe integer");

const priceIdsSchema = z
  .array(priceIdSchema)
  .min(1, "At least one ID is required")
  .max(200, "At most 200 IDs are allowed")
  .refine((ids) => new Set(ids).size === ids.length, "IDs must not repeat");

export function parsePriceIds(params: URLSearchParams) {
  z.object({ ids: z.string() }).strict().parse(Object.fromEntries(params));
  const [rawIds] = z.tuple([z.string()]).parse(params.getAll("ids"));
  return priceIdsSchema.parse(rawIds.split(","));
}

export function getPricesApiResponse(items: MarketItem[], ids: number[], updatedAt: number) {
  const itemById = new Map(items.map((item) => [item.id, item]));
  const priceItems = ids.flatMap((id) => {
    const item = itemById.get(id);
    if (!item) return [];
    const metrics = computeMetrics(item, null);
    return [
      {
        id: item.id,
        name: item.name,
        members: item.members,
        buyLimit4h: item.limit,
        instantBuyPrice: item.high,
        instantBuyTime: item.highTime,
        instantSellPrice: item.low,
        instantSellTime: item.lowTime,
        averageBuyPrice5m: item.recentHigh ?? null,
        averageSellPrice5m: item.recentLow ?? null,
        volume5m: item.recentVolume ?? null,
        averageBuyPrice24h: item.avgHigh,
        averageSellPrice24h: item.avgLow,
        volume24h: metrics.volume,
        margin: metrics.margin,
        geTax: metrics.tax,
        netProfit: metrics.profit,
        itemPath: `/item/${slugify(item.name)}`,
      },
    ];
  });

  return {
    source: "RuneScape Wiki Real-Time Prices API",
    priceUpdatedAt: new Date(updatedAt).toISOString(),
    count: priceItems.length,
    items: priceItems,
    missingIds: ids.filter((id) => !itemById.has(id)),
  };
}

export async function handlePricesGet(
  request: Request,
  getMarket: () => Promise<{ at: number; items: MarketItem[] }>,
) {
  try {
    const ids = parsePriceIds(new URL(request.url).searchParams);
    const market = await getMarket();
    return marketJson(getPricesApiResponse(market.items, ids, market.at));
  } catch (error) {
    return marketApiError(error);
  }
}

export function handlePricesOptions() {
  return new Response(null, { status: 204, headers: publicMarketHeaders });
}
