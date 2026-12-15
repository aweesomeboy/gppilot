import { geTax } from "./ge-tax";

export type SeriesPoint = {
  timestamp: number;
  avgHighPrice: number | null;
  avgLowPrice: number | null;
  highPriceVolume: number;
  lowPriceVolume: number;
};

export type TimeArbitrageInput = {
  id: number;
  name: string;
  icon: string;
  members: boolean;
  buyLimit: number;
  volume24h: number;
  points: SeriesPoint[];
};

export type TimeArbitrageMarketItem = {
  high: number | null;
  low: number | null;
  limit: number | null;
  highVol: number;
  lowVol: number;
  dailyVolumeKnown?: boolean;
};

export type BacktestTrade = {
  date: string;
  buyHour: number;
  sellHour: number;
  buyGp: number;
  sellGp: number;
  taxGp: number;
  netGp: number;
  netPct: number;
  result: "win" | "loss";
};

export type TimeArbitrageItem = {
  id: number;
  name: string;
  icon: string;
  members: boolean;
  buyLimit: number;
  volume24h: number;
  trades: number;
  wins: number;
  winPct: number;
  avgNetPct: number;
  avgNetGp: number;
  worstNetPct: number;
  averageLossPct: number | null;
  lostOver5Count: number;
  lostOver5Pct: number;
  last14: Array<"win" | "loss" | "none">;
  buyHour: number | null;
  sellHour: number | null;
  expectedBuyGp: number | null;
  expectedSellGp: number | null;
  expectedNetGp: number | null;
  expectedNetPct: number | null;
  perLimit: number | null;
  hourProfile: Array<number | null>;
};

export type TimeArbitrageTotals = {
  trades: number;
  wins: number;
  winPct: number;
  avgNetPct: number;
  lostOver5Count: number;
  lostOver5Pct: number;
};

export function isTimeArbitrageCandidate(item: TimeArbitrageMarketItem) {
  return (
    item.dailyVolumeKnown === true &&
    item.high != null &&
    Number.isFinite(item.high) &&
    item.high > 100 &&
    item.low != null &&
    Number.isFinite(item.low) &&
    item.low > 100 &&
    item.limit != null &&
    Number.isFinite(item.limit) &&
    item.limit > 0 &&
    Number.isFinite(item.highVol) &&
    Number.isFinite(item.lowVol) &&
    item.highVol + item.lowVol >= 1_000
  );
}

export function formatTimeArbitrageHour(
  hourUtc: number | null,
  referenceMs: number,
  timeZone?: string,
) {
  if (hourUtc == null || !referenceMs) return "—:—";
  const today = new Date(referenceMs);
  const date = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), hourUtc),
  );
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

type PreparedPoint = {
  hour: number;
  timestampMs: number;
  avgHighPrice: number;
  avgLowPrice: number;
};

type Day = {
  key: string;
  mean: number;
  hours: Map<number, PreparedPoint>;
};

type HourlyProfile = {
  normLow: Array<number | null>;
  normHigh: Array<number | null>;
  mid: Array<number | null>;
};

type HourPair = { buyHour: number; sellHour: number };

function timestampMs(timestamp: number) {
  return timestamp < 100_000_000_000 ? timestamp * 1000 : timestamp;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!;
}

function cleanAndGroup(points: SeriesPoint[]) {
  const byDay = new Map<string, Map<number, PreparedPoint>>();

  for (const point of points) {
    if (
      point.avgHighPrice == null ||
      point.avgLowPrice == null ||
      !Number.isFinite(point.avgHighPrice) ||
      !Number.isFinite(point.avgLowPrice) ||
      point.avgHighPrice <= 0 ||
      point.avgLowPrice <= 0 ||
      !Number.isFinite(point.highPriceVolume) ||
      !Number.isFinite(point.lowPriceVolume) ||
      point.highPriceVolume < 5 ||
      point.lowPriceVolume < 5 ||
      !Number.isFinite(point.timestamp)
    ) {
      continue;
    }

    const time = new Date(timestampMs(point.timestamp));
    if (!Number.isFinite(time.getTime())) continue;
    const key = time.toISOString().slice(0, 10);
    const hour = time.getUTCHours();
    const hourMap = byDay.get(key) ?? new Map<number, PreparedPoint>();
    const existing = hourMap.get(hour);
    if (!existing || timestampMs(point.timestamp) > existing.timestampMs) {
      hourMap.set(hour, {
        hour,
        timestampMs: timestampMs(point.timestamp),
        avgHighPrice: point.avgHighPrice,
        avgLowPrice: point.avgLowPrice,
      });
    }
    byDay.set(key, hourMap);
  }

  const allDays = new Map<string, Day>();
  const validDays: Day[] = [];
  for (const [key, hours] of byDay) {
    const mean =
      [...hours.values()].reduce(
        (sum, point) => sum + (point.avgHighPrice + point.avgLowPrice) / 2,
        0,
      ) / hours.size;
    const day = { key, mean, hours };
    allDays.set(key, day);
    if (hours.size >= 16) validDays.push(day);
  }
  validDays.sort((a, b) => a.key.localeCompare(b.key));
  return { allDays, validDays };
}

function profileForDays(days: Day[]): HourlyProfile {
  const lows = Array.from({ length: 24 }, () => [] as number[]);
  const highs = Array.from({ length: 24 }, () => [] as number[]);
  const mids = Array.from({ length: 24 }, () => [] as number[]);

  for (const day of days) {
    for (const [hour, point] of day.hours) {
      lows[hour]!.push(point.avgLowPrice / day.mean);
      highs[hour]!.push(point.avgHighPrice / day.mean);
      mids[hour]!.push((point.avgHighPrice + point.avgLowPrice) / 2);
    }
  }

  return {
    normLow: lows.map(median),
    normHigh: highs.map(median),
    mid: mids.map(median),
  };
}

export function getTimeArbitrageHourlyProfile(points: SeriesPoint[], maxDays = 14): HourlyProfile {
  const { validDays } = cleanAndGroup(points);
  return profileForDays(validDays.slice(-Math.max(1, maxDays)));
}

function pickHours(profile: HourlyProfile): HourPair | null {
  let buyHour: number | null = null;
  for (let hour = 0; hour < 24; hour++) {
    const value = profile.normLow[hour];
    if (value != null && (buyHour == null || value < profile.normLow[buyHour]!)) {
      buyHour = hour;
    }
  }
  if (buyHour == null) return null;

  let sellHour: number | null = null;
  for (let hour = 0; hour < 24; hour++) {
    const hoursAfterBuy = (hour - buyHour + 24) % 24;
    const value = profile.normHigh[hour];
    if (
      hoursAfterBuy >= 2 &&
      hoursAfterBuy <= 20 &&
      value != null &&
      (sellHour == null || value > profile.normHigh[sellHour]!)
    ) {
      sellHour = hour;
    }
  }
  return sellHour == null ? null : { buyHour, sellHour };
}

export function calculateTimeArbitrageTax(sellGp: number, itemName: string) {
  return itemName.trim().toLowerCase() === "old school bond" ? 0 : geTax(sellGp);
}

function nextDayKey(key: string) {
  const next = new Date(`${key}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

function tradeForDay(
  day: Day,
  pair: HourPair,
  allDays: Map<string, Day>,
  itemName: string,
): BacktestTrade | null {
  const buyPoint = day.hours.get(pair.buyHour);
  const sellDay = pair.sellHour < pair.buyHour ? allDays.get(nextDayKey(day.key)) : day;
  const sellPoint = sellDay?.hours.get(pair.sellHour);
  if (!buyPoint || !sellPoint) return null;

  const buyGp = buyPoint.avgLowPrice;
  const sellGp = sellPoint.avgHighPrice;
  const taxGp = calculateTimeArbitrageTax(sellGp, itemName);
  const netGp = sellGp - buyGp - taxGp;
  const netPct = (netGp / buyGp) * 100;
  return {
    date: day.key,
    buyHour: pair.buyHour,
    sellHour: pair.sellHour,
    buyGp,
    sellGp,
    taxGp,
    netGp,
    netPct,
    result: netGp > 0 ? "win" : "loss",
  };
}

export function backtestTimeArbitrage(points: SeriesPoint[], itemName: string): BacktestTrade[] {
  const { allDays, validDays } = cleanAndGroup(points);
  const trades: BacktestTrade[] = [];

  for (let index = 7; index < validDays.length; index++) {
    const trainingDays = validDays.slice(Math.max(0, index - 14), index);
    const pair = pickHours(profileForDays(trainingDays));
    if (!pair) continue;
    const trade = tradeForDay(validDays[index]!, pair, allDays, itemName);
    if (trade) trades.push(trade);
  }
  return trades;
}

export function analyzeTimeArbitrageItem(input: TimeArbitrageInput): TimeArbitrageItem {
  const { allDays, validDays } = cleanAndGroup(input.points);
  const backtest: BacktestTrade[] = [];
  const tradeByDay = new Map<string, BacktestTrade>();

  for (let index = 7; index < validDays.length; index++) {
    const trainingDays = validDays.slice(Math.max(0, index - 14), index);
    const pair = pickHours(profileForDays(trainingDays));
    if (!pair) continue;
    const trade = tradeForDay(validDays[index]!, pair, allDays, input.name);
    if (trade) {
      backtest.push(trade);
      tradeByDay.set(trade.date, trade);
    }
  }

  const recent14 = validDays.slice(-14);
  const recentProfile = profileForDays(recent14);
  const pair = pickHours(recentProfile);
  const recent7 = validDays.slice(-7);
  const expectedBuyPrices: number[] = [];
  const expectedSellPrices: number[] = [];

  if (pair) {
    for (const day of recent7) {
      const buyPoint = day.hours.get(pair.buyHour);
      const sellDay = pair.sellHour < pair.buyHour ? allDays.get(nextDayKey(day.key)) : day;
      const sellPoint = sellDay?.hours.get(pair.sellHour);
      if (buyPoint) expectedBuyPrices.push(buyPoint.avgLowPrice);
      if (sellPoint) expectedSellPrices.push(sellPoint.avgHighPrice);
    }
  }

  const expectedBuyGp = median(expectedBuyPrices);
  const expectedSellGp = median(expectedSellPrices);
  const expectedNetGp =
    expectedBuyGp != null && expectedSellGp != null
      ? expectedSellGp - expectedBuyGp - calculateTimeArbitrageTax(expectedSellGp, input.name)
      : null;
  const expectedNetPct =
    expectedNetGp != null && expectedBuyGp ? (expectedNetGp / expectedBuyGp) * 100 : null;
  const wins = backtest.filter((trade) => trade.result === "win").length;
  const lostOver5Count = backtest.filter((trade) => trade.netPct < -5).length;
  const last14 = recent14.map((day) => tradeByDay.get(day.key)?.result ?? "none");

  while (last14.length < 14) last14.unshift("none");

  return {
    id: input.id,
    name: input.name,
    icon: input.icon,
    members: input.members,
    buyLimit: input.buyLimit,
    volume24h: input.volume24h,
    trades: backtest.length,
    wins,
    winPct: backtest.length ? (wins / backtest.length) * 100 : 0,
    avgNetPct: backtest.length
      ? backtest.reduce((sum, trade) => sum + trade.netPct, 0) / backtest.length
      : 0,
    avgNetGp: backtest.length
      ? backtest.reduce((sum, trade) => sum + trade.netGp, 0) / backtest.length
      : 0,
    averageLossPct: averageHistoricalLoss(backtest),
    worstNetPct: backtest.length ? Math.min(...backtest.map((trade) => trade.netPct)) : 0,
    lostOver5Count,
    lostOver5Pct: backtest.length ? (lostOver5Count / backtest.length) * 100 : 0,
    last14,
    buyHour: pair?.buyHour ?? null,
    sellHour: pair?.sellHour ?? null,
    expectedBuyGp,
    expectedSellGp,
    expectedNetGp,
    expectedNetPct,
    perLimit: expectedNetGp == null ? null : expectedNetGp * input.buyLimit,
    hourProfile: recentProfile.mid,
  };
}

export const HISTORICAL_WIN_CHOICES = [0, 50, 60, 70, 80, 90] as const;
export const DEFAULT_HISTORICAL_WIN = 60;
export const HISTORICAL_ROI_CHOICES = [0, 0.5, 1, 3, 5] as const;

export function matchesHistoricalThresholds(
  item: Pick<TimeArbitrageItem, "winPct" | "avgNetPct">,
  minWin: number,
  minRoi: number,
) {
  return (minWin === 0 || (Number.isFinite(item.winPct) && item.winPct >= minWin)) &&
    (minRoi === 0 || (Number.isFinite(item.avgNetPct) && item.avgNetPct >= minRoi));
}

export function averageHistoricalLoss(trades: Pick<BacktestTrade, "netPct">[]): number | null {
  const losses = trades.filter((trade) => trade.netPct < 0);
  return losses.length ? losses.reduce((sum, trade) => sum + trade.netPct, 0) / losses.length : null;
}

export function qualifiesForTimeArbitrage(
  item: Pick<TimeArbitrageItem, "trades" | "winPct" | "avgNetPct">,
) {
  return item.trades >= 20;
}

export function summarizeTimeArbitrage(items: TimeArbitrageItem[]): TimeArbitrageTotals {
  const trades = items.reduce((sum, item) => sum + item.trades, 0);
  const wins = items.reduce((sum, item) => sum + item.wins, 0);
  const lostOver5Count = items.reduce((sum, item) => sum + item.lostOver5Count, 0);
  return {
    trades,
    wins,
    winPct: trades ? (wins / trades) * 100 : 0,
    avgNetPct: trades
      ? items.reduce((sum, item) => sum + item.avgNetPct * item.trades, 0) / trades
      : 0,
    lostOver5Count,
    lostOver5Pct: trades ? (lostOver5Count / trades) * 100 : 0,
  };
}
