import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  fetchTimeseriesBatch,
  TIMESERIES_BATCH_SIZE,
  type BatchFetchResult,
} from "./time-series-batch";
import {
  analyzeTimeArbitrageItem,
  isTimeArbitrageCandidate,
  qualifiesForTimeArbitrage,
  summarizeTimeArbitrage,
  type TimeArbitrageItem,
  type TimeArbitrageTotals,
} from "./time-arbitrage";
import { getMarket, getTimeseriesPoints, type SeriesPoint } from "./osrs.functions";

const CACHE_TTL = 60 * 60 * 1000;

export type TimeArbitrageResult = {
  at: number;
  stale: boolean;
  candidateCount: number;
  skipped: number;
  items: TimeArbitrageItem[];
  totals: TimeArbitrageTotals;
};

let cache: TimeArbitrageResult | null = null;

async function loadTimeArbitrage(): Promise<TimeArbitrageResult> {
  const { items: marketItems } = await getMarket();
  const candidates = marketItems
    .filter(isTimeArbitrageCandidate)
    .map((item) => ({
      item,
      volume24h: item.highVol + item.lowVol,
      price: item.high != null && item.low != null ? (item.high + item.low) / 2 : null,
    }))
    .filter(({ price }) => price != null)
    .sort((a, b) => b.volume24h * b.price! - a.volume24h * a.price!)
    .slice(0, 150);

  const histories: BatchFetchResult<SeriesPoint[]>[] = [];
  for (let start = 0; start < candidates.length; start += TIMESERIES_BATCH_SIZE) {
    const batch = candidates.slice(start, start + TIMESERIES_BATCH_SIZE);
    histories.push(
      ...(await fetchTimeseriesBatch(
        batch.map(({ item }) => item.id),
        (id) => getTimeseriesPoints(id, "1h"),
      )),
    );
  }
  const historiesById = new Map(histories.map((entry) => [entry.id, entry]));
  const eligible: TimeArbitrageItem[] = [];
  let skipped = 0;
  let successfulHistories = 0;

  for (const { item, volume24h } of candidates) {
    const history = historiesById.get(item.id);
    if (!history || "error" in history || history.value.length === 0) {
      skipped++;
      continue;
    }
    successfulHistories++;
    const analysis = analyzeTimeArbitrageItem({
      id: item.id,
      name: item.name,
      icon: item.icon,
      members: item.members,
      buyLimit: item.limit!,
      volume24h,
      points: history.value,
    });
    if (qualifiesForTimeArbitrage(analysis)) eligible.push(analysis);
  }

  if (candidates.length > 0 && successfulHistories === 0) {
    throw new Error("No hourly price histories could be loaded.");
  }

  return {
    at: Date.now(),
    stale: false,
    candidateCount: candidates.length,
    skipped,
    items: eligible,
    totals: summarizeTimeArbitrage(eligible),
  };
}

export const getTimeArbitrage = createServerFn({ method: "GET" })
  .inputValidator((input) => z.object({ refresh: z.boolean().default(false) }).parse(input))
  .handler(async ({ data }) => {
    if (!data.refresh && cache && Date.now() - cache.at < CACHE_TTL) return cache;
    try {
      const result = await loadTimeArbitrage();
      cache = result;
      return result;
    } catch (error) {
      if (cache) return { ...cache, stale: true };
      throw error;
    }
  });
