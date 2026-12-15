import type { UpcomingAnalysis, UpcomingProfile } from "./time-arbitrage";

export const TIME_ARBITRAGE_CACHE_KEY = "osrs-upcoming-arbitrage-v1";
export const TIME_ARBITRAGE_CACHE_TTL = 60 * 60 * 1000;

export type CachedUpcomingProfile = {
  expiresAt: number;
  analysis: UpcomingAnalysis;
};

export type UpcomingProfileCache = Record<string, CachedUpcomingProfile>;

function isProfile(value: unknown): value is UpcomingProfile {
  if (!value || typeof value !== "object") return false;
  const profile = value as Record<string, unknown>;
  const numericKeys = [
    "buyHourUtc",
    "sellHourUtc",
    "targetBuyGp",
    "targetSellGp",
    "netProfitGp",
    "roiPercent",
    "averageBuyHourVolume",
    "cycleQuantity",
    "cycleProfitGp",
    "validationNetProfitGp",
    "positiveDays",
  ];
  return (
    numericKeys.every((key) => typeof profile[key] === "number" && Number.isFinite(profile[key])) &&
    typeof profile["validationDays"] === "number" &&
    profile["validationDays"] === 7 &&
    typeof profile["buyHourUtc"] === "number" &&
    profile["buyHourUtc"] >= 0 &&
    profile["buyHourUtc"] < 24 &&
    typeof profile["sellHourUtc"] === "number" &&
    profile["sellHourUtc"] >= 0 &&
    profile["sellHourUtc"] < 24 &&
    typeof profile["positiveDays"] === "number" &&
    profile["positiveDays"] >= 0 &&
    profile["positiveDays"] <= 7
  );
}

function isAnalysis(value: unknown): value is UpcomingAnalysis {
  if (!value || typeof value !== "object") return false;
  const analysis = value as Record<string, unknown>;
  if (analysis["status"] === "ready") return isProfile(analysis["profile"]);
  return (
    analysis["status"] === "excluded" &&
    [
      "insufficient-history",
      "stale-history",
      "no-hourly-pattern",
      "no-profitable-validation",
    ].includes(String(analysis["reason"]))
  );
}

export function parseUpcomingProfileCache(
  raw: string | null,
  nowMs = Date.now(),
): UpcomingProfileCache {
  if (raw == null) return {};
  try {
    const stored: unknown = JSON.parse(raw);
    if (!stored || typeof stored !== "object") return {};
    const data = stored as Record<string, unknown>;
    const entries = data["entries"];
    if (data["version"] !== 1 || !entries || typeof entries !== "object") return {};
    return Object.fromEntries(
      Object.entries(entries).filter(([, value]) => {
        if (!value || typeof value !== "object") return false;
        const entry = value as Record<string, unknown>;
        return (
          typeof entry["expiresAt"] === "number" &&
          entry["expiresAt"] > nowMs &&
          isAnalysis(entry["analysis"])
        );
      }),
    ) as UpcomingProfileCache;
  } catch {
    return {};
  }
}

export function serializeUpcomingProfileCache(entries: UpcomingProfileCache) {
  return JSON.stringify({ version: 1, entries });
}

export function createCachedUpcomingProfile(analysis: UpcomingAnalysis, nowMs = Date.now()) {
  return { expiresAt: nowMs + TIME_ARBITRAGE_CACHE_TTL, analysis };
}
