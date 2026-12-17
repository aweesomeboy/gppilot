import { getMarket, getTimeseriesPoints, getWikiHourlyPrices } from "./osrs.functions";
import { isTimeArbitrageCandidate } from "./time-arbitrage";
import {
  normalizeWikiHourlyResponse,
  normalizeWikiTimeseries,
  type PriceHistoryStep,
  type PricePointInsert,
} from "./price-history";
import { withPriceHistoryTable } from "@/integrations/supabase/price-history-types";

const UPSERT_BATCH_SIZE = 500;
const HISTORY_PAGE_SIZE = 1000;
const ONE_SECOND = 1000;
const MAX_HISTORY_RANGE_MS = 366 * 24 * 60 * 60 * 1000;

async function upsertRows(rows: PricePointInsert[]) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = withPriceHistoryTable(supabaseAdmin);
  for (let start = 0; start < rows.length; start += UPSERT_BATCH_SIZE) {
    const batch = rows.slice(start, start + UPSERT_BATCH_SIZE);
    const { error } = await db
      .from("price_points")
      .upsert(batch, { onConflict: "item_id,ts,source,step" });
    if (error) throw new Error(`Could not store price history: ${error.message}`);
  }
}

export async function collectWikiHourly() {
  const snapshot = await getWikiHourlyPrices();
  const rows = normalizeWikiHourlyResponse(snapshot);
  await upsertRows(rows);
  return { rowsStored: rows.length, timestamp: rows[0]?.ts ?? null };
}

export type WikiHistoryBackfillResult = {
  candidates: number;
  rowsStored: number;
  failures: Array<{ itemId: number; step: PriceHistoryStep; error: string }>;
};

export async function backfillWikiHistory(): Promise<WikiHistoryBackfillResult> {
  const { items } = await getMarket();
  const candidates = items.filter(isTimeArbitrageCandidate);
  const result: WikiHistoryBackfillResult = {
    candidates: candidates.length,
    rowsStored: 0,
    failures: [],
  };
  let lastRequestAt: number | null = null;

  for (const item of candidates) {
    for (const step of ["1h", "6h"] as const) {
      if (lastRequestAt !== null) {
        const remaining = ONE_SECOND - (Date.now() - lastRequestAt);
        if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
      }
      lastRequestAt = Date.now();

      try {
        const points = await getTimeseriesPoints(item.id, step);
        const rows = normalizeWikiTimeseries(item.id, step, points);
        await upsertRows(rows);
        result.rowsStored += rows.length;
      } catch (error) {
        result.failures.push({
          itemId: item.id,
          step,
          error: error instanceof Error ? error.message : "Wiki history request failed.",
        });
      }
    }
  }
  return result;
}

function parseTimestamp(value: string | number): number {
  const timestampMs =
    typeof value === "number"
      ? value < 100_000_000_000
        ? value * 1000
        : value
      : Date.parse(value);
  if (!Number.isFinite(new Date(timestampMs).getTime())) {
    throw new Error("Invalid history timestamp.");
  }
  return timestampMs;
}

export type StoredHistoryPoint = {
  timestamp: number;
  avgHighPrice: number | null;
  avgLowPrice: number | null;
  highPriceVolume: number;
  lowPriceVolume: number;
};

export async function readStoredHistory(
  itemId: number,
  fromTs: string | number,
  toTs: string | number,
  step: PriceHistoryStep,
): Promise<StoredHistoryPoint[]> {
  const fromMs = parseTimestamp(fromTs);
  const toMs = parseTimestamp(toTs);
  if (fromMs >= toMs) throw new Error("fromTs must be earlier than toTs.");
  if (toMs - fromMs > MAX_HISTORY_RANGE_MS) {
    throw new Error("History ranges cannot exceed 366 days.");
  }

  const fromIso = new Date(fromMs).toISOString();
  const toIso = new Date(toMs).toISOString();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = withPriceHistoryTable(supabaseAdmin);
  const result: StoredHistoryPoint[] = [];
  for (let offset = 0; ; offset += HISTORY_PAGE_SIZE) {
    const { data, error } = await db
      .from("price_points")
      .select("ts,avg_high,avg_low,high_volume,low_volume")
      .eq("item_id", itemId)
      .eq("source", "wiki")
      .eq("step", step)
      .gte("ts", fromIso)
      .lte("ts", toIso)
      .order("ts", { ascending: true })
      .range(offset, offset + HISTORY_PAGE_SIZE - 1);
    if (error) throw new Error(`Could not read price history: ${error.message}`);

    for (const row of data) {
      result.push({
        timestamp: Date.parse(row.ts) / 1000,
        avgHighPrice: row.avg_high,
        avgLowPrice: row.avg_low,
        highPriceVolume: row.high_volume,
        lowPriceVolume: row.low_volume,
      });
    }
    if (data.length < HISTORY_PAGE_SIZE) break;
  }
  return result;
}
