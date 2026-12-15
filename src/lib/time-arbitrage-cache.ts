import type { UpcomingAnalysis, UpcomingProfile } from "./time-arbitrage";

export const TIME_ARBITRAGE_CACHE_KEY = "osrs-upcoming-arbitrage-v3";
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
    "validationSamples",
    "validationLowerQuartileNetGp",
    "worstValidationNetGp",
    "trainingObservations",
    "validationMeanNetGp",
  ];
  const calendar = profile["calendar"];
  const volumes = profile["validationBuyHourVolumes"];
  const hourlyTraining = profile["hourlyTraining"];
  const calendarRecord =
    calendar != null && typeof calendar === "object" ? (calendar as Record<string, unknown>) : null;
  const weekday = calendarRecord?.["weekday"];
  const month = calendarRecord?.["month"];
  return (
    numericKeys.every((key) => typeof profile[key] === "number" && Number.isFinite(profile[key])) &&
    (profile["averageLosingDayNetGp"] === null ||
      (typeof profile["averageLosingDayNetGp"] === "number" &&
        Number.isFinite(profile["averageLosingDayNetGp"]))) &&
    Array.isArray(volumes) &&
    volumes.length === 7 &&
    volumes.every(
      (volume) => volume === null || (typeof volume === "number" && Number.isFinite(volume)),
    ) &&
    Array.isArray(weekday) &&
    weekday.length === 7 &&
    weekday.every((item, index) => isCalendarEvidence(item, index)) &&
    Array.isArray(month) &&
    month.length === 12 &&
    month.every((item, index) => isCalendarEvidence(item, index)) &&
    typeof profile["trainingStart"] === "string" &&
    Number.isFinite(Date.parse(profile["trainingStart"])) &&
    typeof profile["trainingEnd"] === "string" &&
    Number.isFinite(Date.parse(profile["trainingEnd"])) &&
    typeof profile["validationStart"] === "string" &&
    Number.isFinite(Date.parse(profile["validationStart"])) &&
    typeof profile["validationEnd"] === "string" &&
    Number.isFinite(Date.parse(profile["validationEnd"])) &&
    typeof profile["historyUpdatedAt"] === "string" &&
    Number.isFinite(Date.parse(profile["historyUpdatedAt"])) &&
    Date.parse(profile["trainingStart"]) < Date.parse(profile["trainingEnd"]) &&
    Date.parse(profile["trainingEnd"]) === Date.parse(profile["validationStart"]) &&
    Date.parse(profile["validationStart"]) < Date.parse(profile["validationEnd"]) &&
    Array.isArray(hourlyTraining) &&
    hourlyTraining.length === 24 &&
    hourlyTraining.every((item, index) => isHourlyTrainingEvidence(item, index)) &&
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

function isHourlyTrainingEvidence(value: unknown, hour: number) {
  if (!value || typeof value !== "object") return false;
  const evidence = value as Record<string, unknown>;
  return (
    evidence["hourUtc"] === hour &&
    typeof evidence["buyObservations"] === "number" &&
    Number.isFinite(evidence["buyObservations"]) &&
    (evidence["buyMedianGp"] === null ||
      (typeof evidence["buyMedianGp"] === "number" && Number.isFinite(evidence["buyMedianGp"]))) &&
    typeof evidence["sellObservations"] === "number" &&
    Number.isFinite(evidence["sellObservations"]) &&
    (evidence["sellMedianGp"] === null ||
      (typeof evidence["sellMedianGp"] === "number" && Number.isFinite(evidence["sellMedianGp"])))
  );
}

function isCalendarEvidence(value: unknown, bucket: number) {
  if (!value || typeof value !== "object") return false;
  const evidence = value as Record<string, unknown>;
  return (
    evidence["bucket"] === bucket &&
    ["insufficient", "unconfirmed", "supported-positive", "supported-negative"].includes(
      String(evidence["status"]),
    ) &&
    typeof evidence["trainingSamples"] === "number" &&
    Number.isFinite(evidence["trainingSamples"]) &&
    typeof evidence["validationSamples"] === "number" &&
    Number.isFinite(evidence["validationSamples"]) &&
    (evidence["trainingDeltaGp"] === null ||
      (typeof evidence["trainingDeltaGp"] === "number" &&
        Number.isFinite(evidence["trainingDeltaGp"]))) &&
    (evidence["validationDeltaGp"] === null ||
      (typeof evidence["validationDeltaGp"] === "number" &&
        Number.isFinite(evidence["validationDeltaGp"])))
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
      "no-profitable-training-pattern",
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
    if (data["version"] !== 3 || !entries || typeof entries !== "object") return {};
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
  return JSON.stringify({ version: 3, entries });
}

export function createCachedUpcomingProfile(analysis: UpcomingAnalysis, nowMs = Date.now()) {
  return { expiresAt: nowMs + TIME_ARBITRAGE_CACHE_TTL, analysis };
}
