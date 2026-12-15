import { allMetrics, breakEvenSellPrice, geTax, NATURE_RUNE_ID, type Metrics } from "./osrs";
import type { MarketItem } from "./osrs.functions";
import { matchesMembership, matchesRanges, type ListFilters } from "./list-filters";
import exclusions from "./coffer-exclusions.json";
import { matchesCategory, type MarketCategory } from "./market-categories";

export type MarketTab = "flips" | "alch" | "coffer" | "flux";
export type RiskProfile = "conservative" | "balanced" | "aggressive";
export type BuyMode = "instant" | "patient";
export const ALCH_CASTS_PER_HOUR = 1200;
const excludedCofferItems = new Set(exclusions);

export function cofferCredit(name: string, guidePrice: number | null | undefined) {
  if (guidePrice == null || guidePrice < 10_000 || excludedCofferItems.has(name.toLowerCase()))
    return null;
  return Math.min(Math.floor((guidePrice * 105) / 100), 2_100_000_000);
}

export function affordableQuantity(
  price: number | null,
  limit: number | null,
  cash: number | null,
) {
  if (price == null || price <= 0 || limit == null || limit <= 0) return null;
  return cash == null ? limit : Math.max(0, Math.min(limit, Math.floor(cash / price)));
}

export function matchesRisk(m: Metrics, profile: RiskProfile) {
  if (profile === "aggressive") return true;
  const conservative = profile === "conservative";
  return (
    m.confidence >= (conservative ? 70 : 40) &&
    m.volume >= (conservative ? 1000 : 100) &&
    m.roi != null &&
    Math.abs(m.roi) <= (conservative ? 10 : 30)
  );
}

export type FlipFilterOptions = {
  cash: number | null;
  risk: RiskProfile;
  filters: ListFilters;
  query?: string;
  cashInvalid?: boolean;
  category?: MarketCategory;
};

/** Shared by the market hub and public API so both expose identical flip matching. */
export function filterFlips(
  metrics: ScreenerItem[],
  { cash, risk, filters, query = "", cashInvalid = false, category = "all" }: FlipFilterOptions,
) {
  const search = query.toLowerCase();
  return metrics.filter((item) => {
    if (
      cashInvalid ||
      !matchesMembership(item.members, filters.membership) ||
      !item.name.toLowerCase().includes(search)
    )
      return false;
    if (
      item.low == null ||
      (cash != null && item.low > cash) ||
      item.high == null ||
      !matchesRisk(item, risk)
    )
      return false;
    if (filters.profitable && (item.profit == null || item.profit <= 0)) return false;
    return matchesCategory(item, category, "flips") && matchesRanges(item, filters.ranges);
  });
}

export type ScreenerItem = Metrics & {
  buyPrice: number | null;
  sellPrice: number | null;
  quantity: number | null;
  instantProfit: number | null;
  breakEvenSell: number | null;
  stressProfit5: number | null;
  budgetedFlipProfit: number | null;
  gpPerLimitHour: number | null;
  alchCost: number | null;
  alchRoi: number | null;
  alchHourly: number | null;
  alchLimitProfit: number | null;
  cofferCredit: number | null;
  cofferSaving: number | null;
  cofferDiscount: number | null;
  cofferPotential: number | null;
  volumeSpike: number | null;
  fluxChange: number | null;
  signal: "dump" | "pump" | null;
};

/** Shared by non-flip tabs and their public APIs; alch ranges use alchemy profit/ROI. */
export function filterMarketTab(
  metrics: ScreenerItem[],
  tab: Exclude<MarketTab, "flips">,
  {
    cash,
    filters,
    query = "",
    cashInvalid = false,
    radar = "all",
    category = "all",
  }: Omit<FlipFilterOptions, "risk"> & { radar?: string },
) {
  return metrics.filter((m) => {
    if (
      cashInvalid ||
      !matchesMembership(m.members, filters.membership) ||
      !m.name.toLowerCase().includes(query.toLowerCase())
    )
      return false;
    const price = tab === "flux" ? m.high : m.buyPrice;
    if (price == null || (cash != null && price > cash)) return false;
    let profit = m.profit,
      roi = m.roi;
    if (tab === "alch") {
      if (m.alchProfit == null) return false;
      profit = m.alchProfit;
      roi = m.alchRoi;
    }
    if (tab === "coffer") {
      if (m.cofferCredit == null || (m.cofferSaving ?? 0) <= 0) return false;
      profit = m.cofferSaving;
      roi = m.cofferDiscount;
    }
    if (tab === "flux" && (m.signal == null || (radar !== "all" && radar !== m.signal)))
      return false;
    if (tab !== "flux" && filters.profitable && (profit == null || profit <= 0)) return false;
    return (
      (tab !== "alch" || matchesCategory(m, category, "alch")) &&
      matchesRanges({ ...m, profit, roi }, filters.ranges)
    );
  });
}

export function screenerItems(
  items: MarketItem[],
  cash: number | null = null,
  mode: BuyMode = "instant",
): ScreenerItem[] {
  const nature = items.find((item) => item.id === NATURE_RUNE_ID)?.high ?? null;
  return allMetrics(items).map((m) => {
    const buyPrice = mode === "instant" ? m.high : m.low;
    const quantity = affordableQuantity(buyPrice, m.limit, cash);
    const flipQuantity = affordableQuantity(m.low, m.limit, cash);
    const instantProfit = m.high != null && m.low != null ? m.low - m.high - geTax(m.low) : null;
    const stressedSell = m.high == null ? null : Math.floor(m.high * 0.95);
    const stressProfit5 =
      m.low != null && stressedSell != null ? stressedSell - m.low - geTax(stressedSell) : null;
    const budgetedFlipProfit =
      m.profit != null && flipQuantity != null ? m.profit * flipQuantity : null;
    const alchCost = buyPrice != null && nature != null ? buyPrice + nature : null;
    const alchProfit =
      alchCost != null && m.highalch != null && m.highalch > 0 ? m.highalch - alchCost : null;
    const credit = cofferCredit(m.name, m.guidePrice);
    const saving = credit != null && buyPrice != null ? credit - buyPrice : null;
    const recentMid =
      m.recentHigh != null && m.recentLow != null ? (m.recentHigh + m.recentLow) / 2 : null;
    const dayMid = m.avgHigh != null && m.avgLow != null ? (m.avgHigh + m.avgLow) / 2 : null;
    const fluxChange =
      recentMid != null && dayMid != null && dayMid > 0 ? (recentMid / dayMid - 1) * 100 : null;
    const volumeSpike =
      m.recentVolume != null && m.volume > 0 ? m.recentVolume / (m.volume / 288) : null;
    const signal =
      fluxChange != null &&
      Math.abs(fluxChange) >= 5 &&
      volumeSpike != null &&
      volumeSpike >= 2 &&
      (m.recentVolume ?? 0) >= 10
        ? fluxChange < 0
          ? "dump"
          : "pump"
        : null;
    return {
      ...m,
      buyPrice,
      sellPrice: m.high,
      quantity,
      instantProfit,
      breakEvenSell: m.low == null ? null : breakEvenSellPrice(m.low),
      stressProfit5,
      budgetedFlipProfit,
      gpPerLimitHour: budgetedFlipProfit == null ? null : budgetedFlipProfit / 4,
      alchCost,
      alchProfit,
      alchRoi:
        alchProfit != null && alchCost != null && alchCost > 0
          ? (alchProfit / alchCost) * 100
          : null,
      alchHourly: alchProfit != null ? alchProfit * ALCH_CASTS_PER_HOUR : null,
      alchLimitProfit:
        alchProfit != null && affordableQuantity(alchCost, m.limit, cash) != null
          ? alchProfit * (affordableQuantity(alchCost, m.limit, cash) ?? 0)
          : null,
      cofferCredit: credit,
      cofferSaving: saving,
      cofferDiscount: saving != null && credit != null ? (saving / credit) * 100 : null,
      cofferPotential: saving != null && quantity != null ? saving * quantity : null,
      fluxChange,
      volumeSpike,
      signal,
    };
  });
}

/** Missing numbers sort last in either direction. */
export function compareNumbers(a: unknown, b: unknown, direction: 1 | -1) {
  const validA = typeof a === "number" && Number.isFinite(a);
  const validB = typeof b === "number" && Number.isFinite(b);
  if (!validA) return validB ? 1 : 0;
  if (!validB) return -1;
  return (a - b) * direction;
}
