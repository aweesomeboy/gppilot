export type PriceHistoryStep = "1h" | "6h";

export type PricePointInsert = {
  item_id: number;
  ts: string;
  source: "wiki";
  step: PriceHistoryStep;
  avg_high: number | null;
  avg_low: number | null;
  high_volume: number;
  low_volume: number;
};

const HOUR_MS = 60 * 60 * 1000;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function integerOrNull(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.round(value);
}

function volume(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

function hourTimestamp(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const timestampMs = value < 100_000_000_000 ? value * 1000 : value;
  const hourStart = Math.floor(timestampMs / HOUR_MS) * HOUR_MS;
  const date = new Date(hourStart);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function pointRow(
  itemId: number,
  step: PriceHistoryStep,
  timestamp: unknown,
  value: unknown,
): PricePointInsert | null {
  const ts = hourTimestamp(timestamp);
  const point = record(value);
  if (!ts || !point) return null;

  return {
    item_id: itemId,
    ts,
    source: "wiki",
    step,
    avg_high: integerOrNull(point["avgHighPrice"]),
    avg_low: integerOrNull(point["avgLowPrice"]),
    high_volume: volume(point["highPriceVolume"]),
    low_volume: volume(point["lowPriceVolume"]),
  };
}

export function normalizeWikiHourlyResponse(
  payload: unknown,
  now = Date.now(),
): PricePointInsert[] {
  const response = record(payload);
  const data = record(response?.["data"]);
  if (!data) throw new Error("Wiki hourly response did not contain item data.");

  const fallbackHour = new Date(Math.floor(now / HOUR_MS) * HOUR_MS - HOUR_MS).toISOString();
  const rows: PricePointInsert[] = [];
  for (const [rawId, value] of Object.entries(data)) {
    const itemId = Number(rawId);
    if (!Number.isSafeInteger(itemId) || itemId <= 0) continue;
    const item = record(value);
    if (!item) continue;
    rows.push({
      item_id: itemId,
      ts: hourTimestamp(item["timestamp"]) ?? fallbackHour,
      source: "wiki",
      step: "1h",
      avg_high: integerOrNull(item["avgHighPrice"]),
      avg_low: integerOrNull(item["avgLowPrice"]),
      high_volume: volume(item["highPriceVolume"]),
      low_volume: volume(item["lowPriceVolume"]),
    });
  }
  return rows;
}

export function normalizeWikiTimeseries(
  itemId: number,
  step: PriceHistoryStep,
  points: unknown,
): PricePointInsert[] {
  if (!Array.isArray(points)) throw new Error("Wiki timeseries response did not contain points.");
  const rows: PricePointInsert[] = [];
  for (const value of points) {
    const point = record(value);
    const row = pointRow(itemId, step, point?.["timestamp"], point);
    if (row) rows.push(row);
  }
  return rows;
}
