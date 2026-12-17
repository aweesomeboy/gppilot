export const TOP_N = 240;
export const STEP = 21600;
export const MAX_HOLD_STEPS = 12;
export const TAX_RATE = 0.02;
export const TAX_CAP = 5_000_000;

export type GloopPoint = { id: number; price: number; volume: number; timestamp: number };
export type WikiCandle = {
  timestamp: number;
  avgHighPrice: number;
  avgLowPrice: number;
  highPriceVolume: number;
  lowPriceVolume: number;
};
export type LongRangeLookback = "6m" | "1y";
export type LongRangeHistory = {
  id: number;
  lookback: LongRangeLookback;
  data: { timestamp: number; price: number }[];
  timestep: number;
};
export type LongRangeRegimeSummary = {
  observationCount: number;
  coverageDays: number;
  timestep: number;
  firstPeriodMedian: number | null;
  recentPeriodMedian: number | null;
  previousPeriodMedian: number | null;
  periodChangePct: number | null;
  recentChangePct: number | null;
};
export type HistoricalCycle = {
  buyAt: number;
  sellAt: number;
  buyGp: number;
  sellGp: number;
  buyVolume: number;
  sellVolume: number;
};

const EXEMPT_NAMES = new Set([
  "old school bond",
  "energy potion",
  "bronze arrow",
  "bronze dart",
  "iron arrow",
  "iron dart",
  "mind rune",
  "steel arrow",
  "steel dart",
  "bass",
  "bread",
  "cake",
  "cooked chicken",
  "cooked meat",
  "herring",
  "lobster",
  "mackerel",
  "meat pie",
  "pike",
  "salmon",
  "shrimps",
  "tuna",
  "ardougne teleport",
  "camelot teleport",
  "civitas illa fortis teleport",
  "falador teleport",
  "games necklace(8)",
  "kourend castle teleport",
  "lumbridge teleport",
  "ring of dueling(8)",
  "teleport to house",
  "varrock teleport",
  "chisel",
  "gardening trowel",
  "glassblowing pipe",
  "hammer",
  "needle",
  "pestle and mortar",
  "rake",
  "saw",
  "secateurs",
  "seed dibber",
  "shears",
  "spade",
  "watering can",
]);

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function opportunityQualityScore({
  priceAligned,
  confidenceScore,
  netRoiRank,
  netLimitProfitRank,
  activityRank,
  sampleRank,
}: {
  priceAligned: boolean;
  confidenceScore: number;
  netRoiRank: number;
  netLimitProfitRank: number;
  activityRank: number;
  sampleRank: number;
}) {
  const rank = (value: number) => clamp(Number.isFinite(value) ? value : 0, 0, 1);
  return Math.round(
    (priceAligned ? 35 : 0) +
      clamp(Number.isFinite(confidenceScore) ? confidenceScore : 0, 0, 100) * 0.25 +
      rank(netRoiRank) * 15 +
      rank(netLimitProfitRank) * 15 +
      rank(activityRank) * 5 +
      rank(sampleRank) * 5,
  );
}

export function geTax(name: string, sell: number) {
  if (!Number.isFinite(sell) || sell <= 0 || EXEMPT_NAMES.has(name.trim().toLowerCase())) return 0;
  return Math.min(Math.floor(sell * TAX_RATE), TAX_CAP);
}

export function median(values: number[]): number | null {
  const finite = values.filter(Number.isFinite);
  if (!finite.length) return null;
  const sorted = [...finite].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function quantile(values: number[], q: number): number | null {
  const positive = values
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  if (!positive.length) return null;
  return positive[Math.min(positive.length - 1, Math.max(0, Math.ceil(q * positive.length) - 1))]!;
}

export function wilsonLower(wins: number, n: number): number | null {
  if (n <= 0) return null;
  const z = 1.96,
    p = wins / n;
  const lower =
    (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) /
    (1 + (z * z) / n);
  return Math.round(clamp(lower, 0, 1) * 100);
}

export function percentileRank(value: number, all: number[], invert = false) {
  if (!Number.isFinite(value)) return 0;
  const finite = all.filter(Number.isFinite).sort((a, b) => a - b);
  const n = finite.length;
  if (!n) return 0;
  const first = finite.indexOf(value),
    last = finite.lastIndexOf(value);
  const pos = n === 1 ? 1 : (first + last) / 2 / (n - 1);
  return invert ? 1 - pos : pos;
}

export function bucketGloop(points: GloopPoint[]) {
  const buckets = new Map<number, { prices: number[]; volume: number }>();
  for (const point of points) {
    if (!Number.isFinite(point.timestamp)) continue;
    const bucket = Math.floor(point.timestamp / 1000 / STEP) * STEP;
    const entry = buckets.get(bucket) ?? { prices: [], volume: 0 };
    if (point.price > 0) entry.prices.push(point.price);
    entry.volume += Math.max(0, Number.isFinite(point.volume) ? point.volume : 0);
    buckets.set(bucket, entry);
  }
  const data = [...buckets.entries()]
    .map(([timestamp, entry]) => ({
      timestamp,
      price: median(entry.prices),
      volume: entry.volume,
    }))
    .filter(
      (point): point is { timestamp: number; price: number; volume: number } =>
        point.price != null && point.price > 0,
    )
    .sort((a, b) => a.timestamp - b.timestamp);
  return { data, timestep: STEP };
}

export function volume24(points: GloopPoint[]) {
  if (!points.length) return 0;
  const last = Math.max(
    ...points.filter((p) => Number.isFinite(p.timestamp)).map((p) => p.timestamp),
  );
  return points
    .filter((p) => Number.isFinite(p.timestamp) && p.timestamp >= last - 86_400_000)
    .reduce((sum, p) => sum + Math.max(0, Number.isFinite(p.volume) ? p.volume : 0), 0);
}

export function summarizeLongRangeRegime(
  history: Pick<LongRangeHistory, "data" | "timestep">,
): LongRangeRegimeSummary {
  const points = history.data
    .filter(
      (point) =>
        Number.isFinite(point.timestamp) &&
        Number.isFinite(point.price) &&
        point.timestamp > 0 &&
        point.price > 0,
    )
    .sort((a, b) => a.timestamp - b.timestamp);
  const first = points[0]?.timestamp;
  const last = points[points.length - 1]?.timestamp;
  const windowSeconds = 30 * 86400;
  const medianInWindow = (start: number, end: number) => {
    const values = points
      .filter((point) => point.timestamp >= start && point.timestamp < end)
      .map((point) => point.price);
    return values.length >= 3 ? median(values) : null;
  };
  const firstPeriodMedian =
    first != null && history.timestep > 0 ? medianInWindow(first, first + windowSeconds) : null;
  const recentPeriodMedian =
    last != null && history.timestep > 0
      ? medianInWindow(last - windowSeconds + history.timestep, last + history.timestep)
      : null;
  const previousPeriodMedian =
    last != null && history.timestep > 0
      ? medianInWindow(
          last - 2 * windowSeconds + history.timestep,
          last - windowSeconds + history.timestep,
        )
      : null;
  const coverageDays =
    first != null && last != null && history.timestep > 0
      ? Math.max(0, (last - first + history.timestep) / 86400)
      : 0;
  const percentChange = (from: number | null, to: number | null) =>
    from != null && to != null && from > 0 ? (to / from - 1) * 100 : null;

  return {
    observationCount: points.length,
    coverageDays,
    timestep: history.timestep,
    firstPeriodMedian,
    recentPeriodMedian,
    previousPeriodMedian,
    periodChangePct:
      coverageDays >= 60 ? percentChange(firstPeriodMedian, recentPeriodMedian) : null,
    recentChangePct: percentChange(previousPeriodMedian, recentPeriodMedian),
  };
}

export type ArbitragePattern = {
  entry: number;
  hold: number;
  score: number;
  trainingCycles: number;
  roi: number;
  buyGp: number;
  sellGp: number;
  profitGp: number;
  netProfitGp: number;
  netRoi: number;
  buyZoneMaxGp: number | null;
  wins: number;
  count: number;
  repeat: number;
  confidenceScore: number;
  riskScore: number;
  entryHour: number;
  exitHour: number;
  holdHours: number;
  stepHours: number;
  holdoutCycles: HistoricalCycle[];
};

export function findPattern(
  history: { data: { timestamp: number; price: number }[]; timestep: number },
  quoteHistory: { data: WikiCandle[]; timestep: number },
  minHoldMinutes: number,
  itemName: string,
): ArbitragePattern | null {
  const h = [...history.data].filter((p) => p.price > 0).sort((a, b) => a.timestamp - b.timestamp);
  const w = [...quoteHistory.data]
    .filter((p) => p.avgHighPrice > 0 && p.avgLowPrice > 0)
    .sort((a, b) => a.timestamp - b.timestamp);
  const step = history.timestep;
  const c = Math.round(86400 / step);
  if (h.length < 32 || w.length < 12 || step !== STEP || quoteHistory.timestep !== step || c < 1)
    return null;
  const first = h[0]!.timestamp,
    last = h[h.length - 1]!.timestamp;
  const split = Math.ceil((first + (last - first) * 0.7) / step) * step;
  const tr = h.filter((p) => p.timestamp < split);
  const ho = w.filter((p) => p.timestamp >= split);
  if (tr.length < 24 || ho.length < 12) return null;
  const minHold = Math.max(1, Math.ceil(minHoldMinutes / (step / 60)));
  const maxHold = Math.min(
    MAX_HOLD_STEPS,
    Math.floor((ho[ho.length - 1]!.timestamp - split) / step),
  );
  if (minHold > maxHold) return null;
  const slot = (ts: number) => Math.floor((((ts % 86400) + 86400) % 86400) / step);
  const best = pickTrainingPattern(tr, step, minHold, maxHold);
  if (!best) return null;
  const hoMap = new Map(ho.map((p) => [p.timestamp, p]));
  const trades: {
    buy: number;
    sell: number;
    tax: number;
    roi: number;
    netRoi: number;
    cycle: HistoricalCycle;
  }[] = [];
  for (const point of ho) {
    if (slot(point.timestamp) !== best.entry || point.avgLowPrice <= 0) continue;
    const sellAt = point.timestamp + best.hold * step;
    const future = hoMap.get(sellAt);
    if (!future || future.avgHighPrice <= 0) continue;
    const buy = point.avgLowPrice,
      sell = future.avgHighPrice,
      tax = geTax(itemName, sell);
    trades.push({
      buy,
      sell,
      tax,
      roi: (sell / buy - 1) * 100,
      netRoi: ((sell - tax) / buy - 1) * 100,
      cycle: {
        buyAt: point.timestamp * 1000,
        sellAt: sellAt * 1000,
        buyGp: buy,
        sellGp: sell,
        buyVolume: point.lowPriceVolume,
        sellVolume: future.highPriceVolume,
      },
    });
  }
  if (trades.length < 3) return null;
  const buys = trades.map((t) => t.buy),
    sells = trades.map((t) => t.sell);
  const rois = trades.map((t) => t.roi),
    netRois = trades.map((t) => t.netRoi);
  const roi = median(rois),
    buyGp = median(buys),
    sellGp = median(sells);
  const profitGp = median(sells.map((sell, i) => sell - buys[i]!));
  const netProfitGp = median(sells.map((sell, i) => sell - buys[i]! - trades[i]!.tax));
  const netRoi = median(netRois),
    buyZoneMaxGp = quantile(buys, 0.75);
  if (
    roi == null ||
    buyGp == null ||
    sellGp == null ||
    profitGp == null ||
    netProfitGp == null ||
    netRoi == null
  )
    return null;
  const wins = trades.filter((t) => t.netRoi > 0).length,
    count = trades.length;
  const repeat = wins / count;
  const confidenceScore = wilsonLower(wins, count) ?? 0;
  return {
    ...best,
    roi,
    buyGp,
    sellGp,
    profitGp,
    netProfitGp,
    netRoi,
    buyZoneMaxGp,
    wins,
    count,
    repeat,
    confidenceScore,
    riskScore: 100 - confidenceScore,
    entryHour: Math.round((best.entry * step) / 3600),
    exitHour: Math.round((((best.entry + best.hold) % c) * step) / 3600),
    holdHours: (best.hold * step) / 3600,
    stepHours: step / 3600,
    holdoutCycles: trades.map((trade) => trade.cycle),
  };
}

export function enrichPattern(
  row: { item: { limit?: number | null }; volume24: number },
  pattern: ArbitragePattern | null,
) {
  if (!pattern)
    return {
      buyLimit: null,
      profitLimitGp: null,
      netProfitLimitGp: null,
      volumeLimitRatio: null,
    };
  const limit = Number(row.item.limit);
  const buyLimit = Number.isFinite(limit) && limit > 0 ? limit : null;
  const profitLimitGp = buyLimit == null ? null : pattern.profitGp * buyLimit;
  const netProfitLimitGp = buyLimit == null ? null : pattern.netProfitGp * buyLimit;
  const volumeLimitRatio = buyLimit == null ? null : row.volume24 / buyLimit;
  return { buyLimit, profitLimitGp, netProfitLimitGp, volumeLimitRatio };
}

export function liveQuote(
  row: { quote: { low: number | null; lowTime: number | null } },
  pattern: ArbitragePattern | null,
  nowMs: number,
) {
  const lowMs = (row.quote.lowTime ?? 0) * 1000;
  const quoteAgeMinutes = lowMs > 0 && nowMs ? Math.max(0, (nowMs - lowMs) / 60000) : null;
  const quoteFresh = quoteAgeMinutes != null && quoteAgeMinutes <= 30;
  const priceAligned =
    quoteFresh &&
    row.quote.low != null &&
    row.quote.low > 0 &&
    pattern?.buyZoneMaxGp != null &&
    row.quote.low <= pattern.buyZoneMaxGp;
  let priceStatus = "NO LIVE BUY QUOTE";
  if (row.quote.low != null && row.quote.low > 0) {
    if (quoteFresh) priceStatus = priceAligned ? "BUY PRICE IN BAND" : "ABOVE BUY BAND";
    else if (quoteAgeMinutes != null) priceStatus = "QUOTE STALE";
  } else if (quoteAgeMinutes == null) priceStatus = "NO LIVE BUY QUOTE";
  return { quoteAgeMinutes, quoteFresh, priceAligned, priceStatus };
}

function pickTrainingPattern(
  points: { timestamp: number; price: number }[],
  step: number,
  minHoldSteps = 1,
  maxHoldSteps = MAX_HOLD_STEPS,
) {
  const slotsPerDay = Math.round(86400 / step);
  if (slotsPerDay < 1) return null;
  const byTimestamp = new Map(points.map((point) => [point.timestamp, point]));
  let best: { entry: number; hold: number; score: number; trainingCycles: number } | null = null;
  for (let entry = 0; entry < slotsPerDay; entry++) {
    for (
      let hold = Math.max(1, minHoldSteps);
      hold <= Math.min(MAX_HOLD_STEPS, maxHoldSteps);
      hold++
    ) {
      const returns: number[] = [];
      for (const point of points) {
        if (Math.floor((((point.timestamp % 86400) + 86400) % 86400) / step) !== entry) continue;
        const future = byTimestamp.get(point.timestamp + hold * step);
        if (future && future.price > 0) returns.push((future.price / point.price - 1) * 100);
      }
      if (returns.length >= 8) {
        const score = median(returns);
        if (score != null && (!best || score > best.score))
          best = { entry, hold, score, trainingCycles: returns.length };
      }
    }
  }
  return best;
}

export function walkForwardCycles(
  history: { data: { timestamp: number; price: number }[]; timestep: number },
  quoteHistory: { data: WikiCandle[]; timestep: number },
): HistoricalCycle[] {
  if (history.timestep !== STEP || quoteHistory.timestep !== STEP) return [];
  const training = history.data
    .filter((point) => Number.isFinite(point.timestamp) && point.price > 0)
    .sort((a, b) => a.timestamp - b.timestamp);
  const observed = quoteHistory.data
    .filter(
      (point) =>
        Number.isFinite(point.timestamp) &&
        Number.isFinite(point.avgHighPrice) &&
        Number.isFinite(point.avgLowPrice) &&
        point.avgHighPrice > 0 &&
        point.avgLowPrice > 0 &&
        Number.isFinite(point.highPriceVolume) &&
        Number.isFinite(point.lowPriceVolume),
    )
    .sort((a, b) => a.timestamp - b.timestamp);
  if (training.length < 32 || observed.length < 12) return [];

  const foldSize = 7 * 86400;
  const firstValidation = Math.max(observed[0]!.timestamp, training[0]!.timestamp + 14 * 86400);
  const firstFold = Math.ceil(firstValidation / foldSize) * foldSize;
  const cycles: HistoricalCycle[] = [];
  const observedByTimestamp = new Map(observed.map((point) => [point.timestamp, point]));

  for (
    let foldStart = firstFold;
    foldStart + foldSize <= observed[observed.length - 1]!.timestamp + STEP;
    foldStart += foldSize
  ) {
    const trainingBeforeFold = training.filter((point) => point.timestamp < foldStart);
    if (trainingBeforeFold.length < 32) continue;
    const best = pickTrainingPattern(trainingBeforeFold, STEP);
    if (!best) continue;
    const foldEnd = foldStart + foldSize;

    for (const point of observed) {
      if (point.timestamp < foldStart || point.timestamp >= foldEnd) continue;
      const slot = Math.floor((((point.timestamp % 86400) + 86400) % 86400) / STEP);
      if (slot !== best.entry || point.avgLowPrice <= 0) continue;
      const sellAt = point.timestamp + best.hold * STEP;
      if (sellAt >= foldEnd) continue;
      const sellPoint = observedByTimestamp.get(sellAt);
      if (!sellPoint || sellPoint.avgHighPrice <= 0) continue;
      cycles.push({
        buyAt: point.timestamp * 1000,
        sellAt: sellAt * 1000,
        buyGp: point.avgLowPrice,
        sellGp: sellPoint.avgHighPrice,
        buyVolume: point.lowPriceVolume,
        sellVolume: sellPoint.highPriceVolume,
      });
    }
  }
  return cycles;
}

export function minutesUntilBuy(entryHour: number | null, now: number) {
  if (entryHour == null || !now) return null;
  const date = new Date(now);
  let start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), entryHour);
  const end = start + 6 * 3600000;
  if (start <= now && now < end) return 0;
  if (now >= end) start += 86400000;
  return Math.ceil((start - now) / 60000);
}
