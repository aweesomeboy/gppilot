import { createServerFn } from "@tanstack/react-start";
import {
  enrichPattern,
  findPattern,
  liveQuote,
  opportunityQualityScore,
  percentileRank,
  TOP_N,
  type ArbitragePattern,
} from "./arbitrage/pattern";
import { getArbitrageHistories, getArbitrageUniverse, type Candidate } from "./arbitrage/sources";
import { DEFAULT_TRADING_PROFILE, isStrategyHoldAllowed } from "./arbitrage/strategy";

const CACHE_TTL = 60 * 1000;
const HISTORY_BATCH_SIZE = 8;

export type PublicTimeArbitrageItem = {
  id: number;
  name: string;
  expectedBuyGp: number;
  expectedSellGp: number;
  expectedNetGp: number;
  expectedNetPct: number;
  trades: number;
  wins: number;
  winPct: number;
  confidenceScore: number;
  trainingCycles: number;
  holdHours: number;
  buyHour: number;
  sellHour: number;
  buyLimit: number | null;
  volume24h: number;
  qualityScore: number;
};

export type TimeArbitrageResult = {
  at: number;
  priceUpdatedAt: number | null;
  stale: boolean;
  candidateCount: number;
  skipped: number;
  items: PublicTimeArbitrageItem[];
  totals: {
    trades: number;
    wins: number;
    winPct: number;
  };
};

type RankedPattern = {
  candidate: Candidate;
  pattern: ArbitragePattern;
  buyLimit: number | null;
  netProfitLimitGp: number | null;
  volumeLimitRatio: number | null;
  volume24: number;
  qualityScore: number;
};

let cache: TimeArbitrageResult | null = null;

async function loadTimeArbitrage(): Promise<TimeArbitrageResult> {
  const universe = await getArbitrageUniverse();
  const candidates = universe.candidates.slice(0, TOP_N);
  const patterns: Omit<RankedPattern, "qualityScore">[] = [];
  let skipped = 0;
  let stale = false;
  const now = Date.now();

  for (let start = 0; start < candidates.length; start += HISTORY_BATCH_SIZE) {
    const batch = candidates.slice(start, start + HISTORY_BATCH_SIZE);
    const results = await getArbitrageHistories({
      data: { ids: batch.map(({ item }) => item.id) },
    });

    for (const result of results) {
      const candidate = batch.find(({ item }) => item.id === result.id);
      if (!candidate) continue;
      if (result.failures.length > 0) stale = true;
      if ("error" in result) {
        skipped++;
        continue;
      }

      const row = { ...candidate, volume24: result.volume24 };
      const pattern = findPattern(result.history, result.quoteHistory, 360, candidate.item.name);
      if (!pattern || result.volume24 < 1000 || pattern.netRoi < 0) {
        continue;
      }

      const enriched = enrichPattern(row, pattern);
      patterns.push({
        candidate,
        pattern,
        buyLimit: enriched.buyLimit,
        netProfitLimitGp: enriched.netProfitLimitGp,
        volumeLimitRatio: enriched.volumeLimitRatio,
        volume24: result.volume24,
      });
    }
  }

  if (candidates.length > 0 && skipped === candidates.length) {
    throw new Error("No arbitrage histories could be loaded.");
  }

  const rois = patterns.map(({ pattern }) => pattern.netRoi);
  const profits = patterns
    .map(({ netProfitLimitGp }) => netProfitLimitGp)
    .filter((value): value is number => value != null);
  const activities = patterns
    .map(({ volumeLimitRatio }) => volumeLimitRatio)
    .filter((value): value is number => value != null);
  const samples = patterns.map(({ pattern }) => pattern.trainingCycles);

  const ranked: RankedPattern[] = patterns.map((entry) => {
    const quote = liveQuote(entry.candidate, entry.pattern, now);
    const qualityScore = opportunityQualityScore({
      priceAligned: quote.priceAligned,
      confidenceScore: entry.pattern.confidenceScore,
      netRoiRank: percentileRank(entry.pattern.netRoi, rois),
      netLimitProfitRank: percentileRank(entry.netProfitLimitGp ?? NaN, profits),
      activityRank: percentileRank(entry.volumeLimitRatio ?? NaN, activities),
      sampleRank: percentileRank(entry.pattern.trainingCycles, samples),
    });
    return { ...entry, qualityScore };
  });

  const visible = ranked.filter(({ pattern }) =>
    isStrategyHoldAllowed(
      DEFAULT_TRADING_PROFILE.mode,
      DEFAULT_TRADING_PROFILE.maxHoldHours,
      pattern.holdHours,
    ),
  );
  visible.sort((a, b) => {
    const scoreDiff = b.qualityScore - a.qualityScore;
    if (scoreDiff) return scoreDiff;
    const profitDiff = a.pattern.netProfitGp - b.pattern.netProfitGp;
    if (profitDiff) return profitDiff;
    return b.candidate.volume1h - a.candidate.volume1h;
  });

  const items = visible.map(({ candidate, pattern, buyLimit, volume24, qualityScore }) => ({
    id: candidate.item.id,
    name: candidate.item.name,
    expectedBuyGp: pattern.buyGp,
    expectedSellGp: pattern.sellGp,
    expectedNetGp: pattern.netProfitGp,
    expectedNetPct: pattern.netRoi,
    trades: pattern.count,
    wins: pattern.wins,
    winPct: pattern.repeat * 100,
    confidenceScore: pattern.confidenceScore,
    trainingCycles: pattern.trainingCycles,
    holdHours: pattern.holdHours,
    buyHour: pattern.entryHour,
    sellHour: pattern.exitHour,
    buyLimit,
    volume24h: volume24,
    qualityScore,
  }));
  const trades = items.reduce((sum, item) => sum + item.trades, 0);
  const wins = items.reduce((sum, item) => sum + item.wins, 0);

  return {
    at: Date.now(),
    priceUpdatedAt: universe.asOf > 0 ? universe.asOf * 1000 : null,
    stale,
    candidateCount: candidates.length,
    skipped,
    items,
    totals: { trades, wins, winPct: trades ? (wins / trades) * 100 : 0 },
  };
}

export const getTimeArbitrage = createServerFn({ method: "GET" }).handler(async () => {
  if (cache && Date.now() - cache.at < CACHE_TTL) return cache;
  try {
    const result = await loadTimeArbitrage();
    cache = result;
    return result;
  } catch (error) {
    if (cache) return { ...cache, stale: true };
    throw error;
  }
});
