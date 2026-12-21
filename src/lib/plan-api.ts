import { z } from "zod";
import type { ListFilters } from "./list-filters";
import { categorySort } from "./market-categories";
import { compareNumbers, filterFlips, screenerItems } from "./market-screener";
import type { MarketItem } from "./osrs.functions";

const integerParam = z
  .string()
  .trim()
  .min(1)
  .regex(/^\d+$/, "Must contain decimal digits only")
  .refine((value) => Number.isSafeInteger(Number(value)), "Must be a safe integer")
  .transform(Number)
  .pipe(z.number().int().safe());

const planQuerySchema = z
  .object({
    cash: integerParam.pipe(z.number().positive()),
    slots: z.preprocess((value) => value ?? "8", integerParam.pipe(z.number().int().min(1).max(8))),
  })
  .strict();

export type PlanQuery = z.infer<typeof planQuerySchema>;

export function parsePlanQuery(searchParams: URLSearchParams): PlanQuery {
  const values: Record<string, string> = {};
  for (const [key, value] of searchParams) {
    if (Object.hasOwn(values, key)) {
      throw new z.ZodError([{ code: "custom", path: [key], message: "Repeated query parameter" }]);
    }
    values[key] = value;
  }
  return planQuerySchema.parse(values);
}

export type PlanItem = {
  itemId: number;
  name: string;
  buyPrice: number;
  sellPrice: number;
  quantity: number;
  cost: number;
  profit: number;
  roi: number;
  volume24h: number;
  confidence: number;
};

export type PublicPlan = {
  updatedAt: string;
  totalCost: number;
  totalProfit: number;
  items: PlanItem[];
};

const defaultFilters: ListFilters = {
  ranges: {},
  membership: "all",
  profitable: true,
  skill: "all",
};

export function buildPublicPlan(
  marketItems: MarketItem[],
  query: PlanQuery,
  updatedAt: number,
): PublicPlan {
  const candidates = filterFlips(screenerItems(marketItems, query.cash), {
    cash: query.cash,
    risk: "balanced",
    filters: defaultFilters,
  })
    .filter(
      (item) =>
        item.low != null &&
        item.high != null &&
        item.limit != null &&
        item.limit > 0 &&
        item.profit != null &&
        item.profit > 0 &&
        Math.round(item.low) > 0,
    )
    .sort((a, b) =>
      compareNumbers(a[categorySort("all", "flips")], b[categorySort("all", "flips")], -1),
    );

  let selected: typeof candidates = [];
  let budgetPerItem = 0;
  for (let count = Math.min(query.slots, candidates.length); count > 0; count--) {
    const share = Math.floor(query.cash / count);
    const viable = candidates.filter((item) => Math.round(item.low!) <= share).slice(0, count);
    if (viable.length === count) {
      selected = viable;
      budgetPerItem = share;
      break;
    }
  }

  const items = selected.map((item): PlanItem => {
    const buyPrice = Math.round(item.low!);
    const sellPrice = Math.round(item.high!);
    const quantity = Math.min(item.limit!, Math.floor(budgetPerItem / buyPrice));
    const cost = buyPrice * quantity;
    const profitPerItem = Math.round(item.profit!);
    const profit = profitPerItem * quantity;
    return {
      itemId: item.id,
      name: item.name,
      buyPrice,
      sellPrice,
      quantity,
      cost,
      profit,
      roi: cost > 0 ? (profit / cost) * 100 : 0,
      volume24h: item.volume,
      confidence: item.confidence,
    };
  });

  return {
    updatedAt: new Date(updatedAt).toISOString(),
    totalCost: items.reduce((sum, item) => sum + item.cost, 0),
    totalProfit: items.reduce((sum, item) => sum + item.profit, 0),
    items,
  };
}
