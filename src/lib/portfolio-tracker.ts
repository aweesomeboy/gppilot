import { useEffect, useState } from "react";
import { geTax } from "./osrs";
import type { MarketItem } from "./osrs.functions";

export const PORTFOLIO_STORAGE_KEY = "osrs-manual-portfolio-v1";

export type PortfolioTrade = {
  id: string;
  itemId: number;
  itemName: string;
  quantity: number;
  buyPrice: number;
  boughtAt: number;
  sellPrice?: number;
  soldAt?: number;
};

const isValidTrade = (value: unknown): value is PortfolioTrade => {
  if (!value || typeof value !== "object") return false;
  const trade = value as Record<string, unknown>;
  const itemId = trade["itemId"],
    quantity = trade["quantity"],
    buyPrice = trade["buyPrice"],
    boughtAt = trade["boughtAt"];
  const sellPrice = trade["sellPrice"],
    soldAt = trade["soldAt"];
  const isClosed = sellPrice != null && soldAt != null;
  return (
    typeof trade["id"] === "string" &&
    typeof itemId === "number" &&
    Number.isSafeInteger(itemId) &&
    itemId > 0 &&
    typeof trade["itemName"] === "string" &&
    typeof quantity === "number" &&
    Number.isInteger(quantity) &&
    quantity > 0 &&
    typeof buyPrice === "number" &&
    Number.isFinite(buyPrice) &&
    buyPrice >= 0 &&
    typeof boughtAt === "number" &&
    Number.isFinite(boughtAt) &&
    ((sellPrice == null && soldAt == null) ||
      (isClosed &&
        typeof sellPrice === "number" &&
        Number.isFinite(sellPrice) &&
        sellPrice >= 0 &&
        typeof soldAt === "number" &&
        Number.isFinite(soldAt)))
  );
};

export function parsePortfolioTrades(raw: string | null): PortfolioTrade[] | null {
  if (raw == null) return [];
  try {
    const data: unknown = JSON.parse(raw);
    return Array.isArray(data) && data.every(isValidTrade) ? data : null;
  } catch {
    return null;
  }
}

export function usePortfolioTrades() {
  const [trades, setTrades] = useState<PortfolioTrade[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [storageError, setStorageError] = useState("");

  useEffect(() => {
    try {
      const saved = parsePortfolioTrades(localStorage.getItem(PORTFOLIO_STORAGE_KEY));
      if (saved == null)
        setStorageError("Saved portfolio data was invalid and could not be loaded.");
      else setTrades(saved);
    } catch {
      setStorageError("Browser storage is unavailable; portfolio changes will not persist.");
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded || storageError) return;
    try {
      localStorage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(trades));
    } catch {
      setStorageError("Browser storage is unavailable; portfolio changes will not persist.");
    }
  }, [trades, loaded, storageError]);

  return { trades, setTrades, storageError };
}

export function closePortfolioTrade(
  trade: PortfolioTrade,
  sellPrice: number,
  soldAt = Date.now(),
): PortfolioTrade {
  if (!Number.isFinite(sellPrice) || sellPrice < 0)
    throw new RangeError("Sell price must be a non-negative number.");
  return { ...trade, sellPrice, soldAt };
}

export function portfolioTotals(trades: PortfolioTrade[], items: MarketItem[]) {
  const openTrades = trades.filter((trade) => trade.sellPrice == null);
  const invested = openTrades.reduce((sum, trade) => sum + trade.buyPrice * trade.quantity, 0);
  const marketById = new Map(items.map((item) => [item.id, item]));
  const liquidationValues = openTrades.map((trade) => {
    const low = marketById.get(trade.itemId)?.low;
    return low == null ? null : (low - geTax(low)) * trade.quantity;
  });
  const liquidationValue = liquidationValues.every((value) => value != null)
    ? liquidationValues.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    : null;
  const realized = trades.reduce(
    (sum, trade) =>
      trade.sellPrice == null
        ? sum
        : sum + (trade.sellPrice - geTax(trade.sellPrice) - trade.buyPrice) * trade.quantity,
    0,
  );
  const exposureByItem = new Map<string, number>();
  for (const trade of openTrades) {
    exposureByItem.set(
      trade.itemName,
      (exposureByItem.get(trade.itemName) ?? 0) + trade.buyPrice * trade.quantity,
    );
  }
  const concentration = [...exposureByItem.entries()]
    .map(([itemName, value]) => ({
      itemName,
      value,
      percentage: invested > 0 ? (value / invested) * 100 : 0,
    }))
    .sort((a, b) => b.value - a.value);
  return {
    openTrades,
    invested,
    liquidationValue,
    unrealized: liquidationValue == null ? null : liquidationValue - invested,
    realized,
    unknownQuotes: liquidationValues.filter((value) => value == null).length,
    concentration,
  };
}

export const BUY_LIMIT_WINDOW_MS = 4 * 60 * 60 * 1000;

export function estimatedLimitReset(boughtAt: number) {
  return boughtAt + BUY_LIMIT_WINDOW_MS;
}
