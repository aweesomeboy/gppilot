import { geTax } from "./osrs";

export type HourlyMarketPoint = {
  timestamp: number;
  avgHighPrice: number | null;
  avgLowPrice: number | null;
  highPriceVolume: number | null;
  lowPriceVolume: number | null;
};

type WindowStats = {
  samples: number;
  meanBuyGp: number;
  meanSellGp: number;
  meanNetGp: number;
  meanNetReturnPercent: number;
};

type Candidate = {
  buyHourUtc: number;
  sellHourUtc: number;
  training: WindowStats;
};

type AnalysisBase = {
  observations: number;
  historyStart: string;
  trainingStart: string;
  testStart: string;
  testEnd: string;
};

export type TimeArbitrageAnalysis =
  | {
      status: "insufficient-history";
      observations: number;
      availableHours: number;
      requiredHours: number;
    }
  | (AnalysisBase & {
      status: "insufficient-training-pairs";
    })
  | (AnalysisBase & {
      status: "no-positive-pattern";
      bestTraining: Candidate;
    })
  | (AnalysisBase & {
      status: "insufficient-test-pairs";
      candidate: Candidate;
      testSamples: number;
    })
  | (AnalysisBase & {
      status: "ready";
      candidate: Candidate;
      test: WindowStats & {
        medianNetGp: number;
        positiveSamples: number;
        lossOverFivePercent: number;
      };
      hourlyTraining: Array<{
        hourUtc: number;
        buyObservations: number;
        meanBuyGp: number | null;
        sellObservations: number;
        meanSellGp: number | null;
      }>;
    });

export type LocalTimeContext = {
  timestamp: number;
  timeZone: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
};

export function getLocalTimeContext(timestamp: number, timeZone: string): LocalTimeContext {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const year = Number(values["year"]);
  const month = Number(values["month"]);
  const day = Number(values["day"]);

  return {
    timestamp,
    timeZone,
    year,
    month,
    day,
    hour: Number(values["hour"]),
    minute: Number(values["minute"]),
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

export function formatLocalTimeContext(context: LocalTimeContext, locale?: string) {
  return new Intl.DateTimeFormat(formatLocalTimeLocale(locale, context.timeZone), {
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: context.timeZone,
    ...(context.timeZone.startsWith("Europe/") ? { hourCycle: "h23" } : {}),
  }).format(context.timestamp);
}

function formatLocalTimeLocale(locale: string | undefined, timeZone: string) {
  if (!timeZone.startsWith("Europe/")) return locale;
  return new Intl.Locale(locale ?? Intl.DateTimeFormat().resolvedOptions().locale, {
    region: "GB",
  }).toString();
}

export type TimeArbitrageRankEntry = {
  id: number;
  name: string;
  observedVolume: number;
  analysis: Extract<TimeArbitrageAnalysis, { status: "ready" }>;
  hoursUntilBuyWindow: number;
};

export type UpcomingProfile = {
  buyHourUtc: number;
  sellHourUtc: number;
  targetBuyGp: number;
  targetSellGp: number;
  netProfitGp: number;
  roiPercent: number;
  averageBuyHourVolume: number;
  cycleQuantity: number;
  cycleProfitGp: number;
  validationNetProfitGp: number;
  positiveDays: number;
  validationSamples: number;
  validationLowerQuartileNetGp: number;
  worstValidationNetGp: number;
  averageLosingDayNetGp: number | null;
  validationBuyHourVolumes: Array<number | null>;
  calendar: {
    weekday: CalendarBucketEvidence[];
    month: CalendarBucketEvidence[];
  };
  validationDays: 7;
  trainingStart: string;
  trainingEnd: string;
  validationStart: string;
  validationEnd: string;
  historyUpdatedAt: string;
  trainingObservations: number;
  validationMeanNetGp: number;
  hourlyTraining: Array<{
    hourUtc: number;
    buyObservations: number;
    buyMedianGp: number | null;
    sellObservations: number;
    sellMedianGp: number | null;
  }>;
};

export type CalendarBucketEvidence = {
  bucket: number;
  status: "insufficient" | "unconfirmed" | "supported-positive" | "supported-negative";
  trainingSamples: number;
  validationSamples: number;
  trainingDeltaGp: number | null;
  validationDeltaGp: number | null;
};

export type UpcomingAnalysis =
  | {
      status: "excluded";
      reason:
        | "insufficient-history"
        | "stale-history"
        | "no-hourly-pattern"
        | "no-profitable-training-pattern"
        | "no-profitable-validation";
    }
  | { status: "ready"; profile: UpcomingProfile };

export type UpcomingSuggestion = {
  id: number;
  name: string;
  icon: string;
  members: boolean;
  dailyVolume: number;
  limit: number;
  profile: Extract<UpcomingAnalysis, { status: "ready" }>["profile"];
  hoursUntilBuy: number;
  signal: "buy-now" | "buy-in" | "sell-window" | "upcoming";
  signalLabel: string;
  estimatedQuantity: number;
  cycleProfitGp: number;
  score: number;
  volumeCoverageDays: number;
  volumeCoverageSamples: number;
  recentVolume: number | null;
  lastTradeTimestamp: number | null;
  recentImmediateNetGp: number | null;
  latestInstantBuyGp: number | null;
  latestInstantBuyTime: number | null;
  latestInstantSellGp: number | null;
  latestInstantSellTime: number | null;
  calendarEffects: {
    weekday: CalendarBucketEvidence | null;
    month: CalendarBucketEvidence | null;
  };
};

export type BankrollAllocation = {
  id: number;
  name: string;
  quantity: number;
  cashUsedGp: number;
  conservativeNetGp: number;
};

type UpcomingMarketItem = {
  id: number;
  name: string;
  icon: string;
  members: boolean;
  limit: number | null;
  highVol: number;
  lowVol: number;
  dailyVolumeKnown?: boolean;
  avgHigh: number | null;
  avgLow: number | null;
};

export function prefilterUpcomingCandidates(items: UpcomingMarketItem[]) {
  return items
    .filter((item) => {
      const dailyVolume = item.highVol + item.lowVol;
      const price =
        item.avgHigh != null && item.avgLow != null
          ? (item.avgHigh + item.avgLow) / 2
          : (item.avgHigh ?? item.avgLow);
      return (
        item.dailyVolumeKnown !== false &&
        Number.isFinite(item.highVol) &&
        item.highVol >= 0 &&
        Number.isFinite(item.lowVol) &&
        item.lowVol >= 0 &&
        Number.isFinite(dailyVolume) &&
        dailyVolume >= 5_000 &&
        price != null &&
        Number.isFinite(price) &&
        price >= 500 &&
        item.limit != null &&
        item.limit > 0
      );
    })
    .sort((a, b) => b.highVol + b.lowVol - (a.highVol + a.lowVol) || a.id - b.id);
}

export function analyzeUpcomingArbitrage(
  points: HourlyMarketPoint[],
  limit: number | null,
  nowMs = Date.now(),
): UpcomingAnalysis {
  if (limit == null || !Number.isFinite(limit) || limit <= 0)
    return { status: "excluded", reason: "no-hourly-pattern" };

  const history = normalizedPoints(points, nowMs);
  const currentHour = Math.floor(nowMs / 1000 / HOUR_SECONDS) * HOUR_SECONDS;
  const todayStart =
    Math.floor(currentHour / (DAY_HOURS * HOUR_SECONDS)) * DAY_HOURS * HOUR_SECONDS;
  const lastCompletedHour = currentHour - HOUR_SECONDS;
  const last = history.at(-1);
  if (!last || last.timestamp < lastCompletedHour - 6 * HOUR_SECONDS)
    return { status: "excluded", reason: "stale-history" };

  const validationStart = todayStart - 7 * DAY_HOURS * HOUR_SECONDS;
  const trainingStart = todayStart - 30 * DAY_HOURS * HOUR_SECONDS;
  const training = history.filter(
    (point) => point.timestamp >= trainingStart && point.timestamp < validationStart,
  );
  if (training.length < 23 * 24 * 0.35)
    return { status: "excluded", reason: "insufficient-history" };

  const hourly = Array.from({ length: DAY_HOURS }, () => ({
    buyPrices: [] as number[],
    sellPrices: [] as number[],
    volume: 0,
    volumeObservations: 0,
  }));
  for (const point of training) {
    const stats = hourly[utcHour(point.timestamp)]!;
    if (isPrice(point.avgLowPrice)) stats.buyPrices.push(point.avgLowPrice);
    if (isPrice(point.avgHighPrice)) stats.sellPrices.push(point.avgHighPrice);
    const volume = observedHourlyVolume(point);
    if (volume != null) {
      stats.volume += volume;
      stats.volumeObservations++;
    }
  }

  const medians = hourly.map((stats) => ({
    buy: stats.buyPrices.length >= 8 ? median(stats.buyPrices) : null,
    sell: stats.sellPrices.length >= 8 ? median(stats.sellPrices) : null,
    averageVolume: stats.volumeObservations > 0 ? stats.volume / stats.volumeObservations : null,
  }));
  const validationByTimestamp = new Map(
    history
      .filter((point) => point.timestamp >= validationStart && point.timestamp < todayStart)
      .map((point) => [point.timestamp, point]),
  );
  let bestTraining: Pick<
    UpcomingProfile,
    | "buyHourUtc"
    | "sellHourUtc"
    | "targetBuyGp"
    | "targetSellGp"
    | "netProfitGp"
    | "roiPercent"
    | "averageBuyHourVolume"
    | "cycleQuantity"
    | "cycleProfitGp"
  > | null = null;
  let hasHourlyPattern = false;

  for (let buyHourUtc = 0; buyHourUtc < DAY_HOURS; buyHourUtc++) {
    const buyMedian = medians[buyHourUtc]!.buy;
    const averageBuyHourVolume = medians[buyHourUtc]!.averageVolume;
    if (buyMedian == null || averageBuyHourVolume == null || averageBuyHourVolume <= 0) continue;
    for (let sellHourUtc = 0; sellHourUtc < DAY_HOURS; sellHourUtc++) {
      const hoursAfterBuy = (sellHourUtc - buyHourUtc + DAY_HOURS) % DAY_HOURS;
      const sellMedian = medians[sellHourUtc]!.sell;
      if (hoursAfterBuy < 2 || sellMedian == null) continue;
      hasHourlyPattern = true;
      const targetBuyGp = Math.round(buyMedian);
      const targetSellGp = Math.round(sellMedian);
      if (targetBuyGp <= 0) continue;
      const netProfitGp = targetSellGp - targetBuyGp - geTax(targetSellGp);
      if (netProfitGp <= 0) continue;
      const cycleQuantity = Math.min(limit, Math.floor(averageBuyHourVolume));
      if (cycleQuantity <= 0) continue;

      const candidate = {
        buyHourUtc,
        sellHourUtc,
        targetBuyGp,
        targetSellGp,
        netProfitGp,
        roiPercent: (netProfitGp / targetBuyGp) * 100,
        averageBuyHourVolume,
        cycleQuantity,
        cycleProfitGp: netProfitGp * cycleQuantity,
      };
      if (
        !bestTraining ||
        candidate.cycleProfitGp > bestTraining.cycleProfitGp ||
        (candidate.cycleProfitGp === bestTraining.cycleProfitGp &&
          (candidate.roiPercent > bestTraining.roiPercent ||
            (candidate.roiPercent === bestTraining.roiPercent &&
              (candidate.buyHourUtc < bestTraining.buyHourUtc ||
                (candidate.buyHourUtc === bestTraining.buyHourUtc &&
                  candidate.sellHourUtc < bestTraining.sellHourUtc)))))
      )
        bestTraining = candidate;
    }
  }

  if (!bestTraining)
    return {
      status: "excluded",
      reason: hasHourlyPattern ? "no-profitable-training-pattern" : "no-hourly-pattern",
    };

  const hoursAfterBuy =
    (bestTraining.sellHourUtc - bestTraining.buyHourUtc + DAY_HOURS) % DAY_HOURS;
  let validationNetProfitGp = 0;
  let positiveDays = 0;
  const validationNetPerItem: number[] = [];
  const validationBuyHourVolumes: Array<number | null> = Array(7).fill(null);
  for (let day = 0; day < 7; day++) {
    const buyTimestamp =
      validationStart + day * DAY_HOURS * HOUR_SECONDS + bestTraining.buyHourUtc * HOUR_SECONDS;
    const buy = validationByTimestamp.get(buyTimestamp);
    const sell = validationByTimestamp.get(buyTimestamp + hoursAfterBuy * HOUR_SECONDS);
    const observedVolume = buy ? observedHourlyVolume(buy) : null;
    if (observedVolume != null) validationBuyHourVolumes[day] = Math.floor(observedVolume);
    if (!buy || !sell || !isPrice(buy.avgLowPrice) || !isPrice(sell.avgHighPrice)) continue;
    if (observedVolume == null) continue;
    const dayNet = sell.avgHighPrice - buy.avgLowPrice - geTax(sell.avgHighPrice);
    const volume = Math.floor(observedVolume);
    const dayQuantity = Math.min(limit, Math.max(0, volume));
    validationNetPerItem.push(dayNet);
    if (dayNet > 0 && dayQuantity > 0) positiveDays++;
    validationNetProfitGp += dayNet * dayQuantity;
  }
  if (positiveDays < 5 || validationNetProfitGp <= 0)
    return { status: "excluded", reason: "no-profitable-validation" };

  return {
    status: "ready",
    profile: {
      ...bestTraining,
      validationNetProfitGp,
      positiveDays,
      validationSamples: validationNetPerItem.length,
      validationLowerQuartileNetGp: quantile(validationNetPerItem, 0.25),
      worstValidationNetGp: Math.min(...validationNetPerItem),
      averageLosingDayNetGp: averageNegative(validationNetPerItem),
      validationBuyHourVolumes,
      validationDays: 7,
      trainingStart: new Date(trainingStart * 1000).toISOString(),
      trainingEnd: new Date(validationStart * 1000).toISOString(),
      validationStart: new Date(validationStart * 1000).toISOString(),
      validationEnd: new Date(todayStart * 1000).toISOString(),
      historyUpdatedAt: new Date(last.timestamp * 1000).toISOString(),
      trainingObservations: training.length,
      validationMeanNetGp:
        validationNetPerItem.reduce((total, value) => total + value, 0) /
        validationNetPerItem.length,
      hourlyTraining: hourly.map((stats, hourUtc) => ({
        hourUtc,
        buyObservations: stats.buyPrices.length,
        buyMedianGp: stats.buyPrices.length >= 8 ? median(stats.buyPrices) : null,
        sellObservations: stats.sellPrices.length,
        sellMedianGp: stats.sellPrices.length >= 8 ? median(stats.sellPrices) : null,
      })),
      calendar: analyzeCalendarEffects(
        history,
        bestTraining.buyHourUtc,
        bestTraining.sellHourUtc,
        nowMs,
      ),
    },
  };
}

export function upcomingTimingSignal(buyHourUtc: number, sellHourUtc: number, nowMs: number) {
  const currentHour = new Date(nowMs).getUTCHours();
  const hoursUntilBuy = (buyHourUtc - currentHour + DAY_HOURS) % DAY_HOURS;
  if (hoursUntilBuy === 0) return { hoursUntilBuy, signal: "buy-now" as const, label: "BUY NOW" };
  if (currentHour === sellHourUtc)
    return { hoursUntilBuy, signal: "sell-window" as const, label: "SELL WINDOW" };
  if (hoursUntilBuy <= 4)
    return { hoursUntilBuy, signal: "buy-in" as const, label: `BUY IN ${hoursUntilBuy}h` };
  return {
    hoursUntilBuy,
    signal: "upcoming" as const,
    label: `UPCOMING (${String(buyHourUtc).padStart(2, "0")}:00 UTC)`,
  };
}

export function upcomingUtcHourTimestamp(hourUtc: number, nowMs: number) {
  if (!Number.isInteger(hourUtc) || hourUtc < 0 || hourUtc >= DAY_HOURS)
    throw new RangeError("UTC hour must be an integer from 0 to 23");
  const currentHourStart = Math.floor(nowMs / (HOUR_SECONDS * 1000)) * HOUR_SECONDS * 1000;
  const currentHourUtc = new Date(nowMs).getUTCHours();
  const hoursUntil = (hourUtc - currentHourUtc + DAY_HOURS) % DAY_HOURS;
  return currentHourStart + hoursUntil * HOUR_SECONDS * 1000;
}

export function upcomingTradeWindow(buyHourUtc: number, sellHourUtc: number, nowMs: number) {
  const timing = upcomingTimingSignal(buyHourUtc, sellHourUtc, nowMs);
  const buyAtMs = upcomingUtcHourTimestamp(buyHourUtc, nowMs);
  const holdingHours = (sellHourUtc - buyHourUtc + DAY_HOURS) % DAY_HOURS;
  return {
    hoursUntilBuy: timing.hoursUntilBuy,
    buyAtMs,
    sellAtMs: buyAtMs + holdingHours * HOUR_SECONDS * 1000,
    holdingHours,
  };
}

export function calculateUpcomingTradePlan(
  profile: UpcomingProfile,
  limit: number | null,
  cashGp: number | null,
  requestedQuantity: number,
) {
  const validLimit = limit != null && Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 0;
  const validCash =
    cashGp == null || (Number.isFinite(cashGp) && cashGp >= 0)
      ? cashGp == null
        ? Number.POSITIVE_INFINITY
        : Math.floor(cashGp)
      : 0;
  const affordableQuantity =
    profile.targetBuyGp > 0 ? Math.floor(validCash / profile.targetBuyGp) : 0;
  const maxQuantity = Math.max(0, Math.min(profile.cycleQuantity, validLimit, affordableQuantity));
  const quantity = Math.max(
    0,
    Math.min(Number.isFinite(requestedQuantity) ? Math.floor(requestedQuantity) : 0, maxQuantity),
  );
  const taxPerItemGp = geTax(profile.targetSellGp);
  const netProfitPerItemGp = profile.targetSellGp - profile.targetBuyGp - taxPerItemGp;
  return {
    quantity,
    maxQuantity,
    capitalRequiredGp: quantity * profile.targetBuyGp,
    taxPerItemGp,
    totalGeTaxGp: quantity * taxPerItemGp,
    netProfitPerItemGp,
    estimatedNetProfitGp: quantity * netProfitPerItemGp,
  };
}

export function formatLocalArbitrageTime(
  timestampMs: number,
  timeZone: string,
  locale?: string,
  includeDate = false,
) {
  const options: Intl.DateTimeFormatOptions = {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    ...(includeDate ? { day: "2-digit", month: "short", year: "numeric" } : {}),
    ...(timeZone.startsWith("Europe/") ? { hourCycle: "h23" } : {}),
  };
  return new Intl.DateTimeFormat(formatLocalTimeLocale(locale, timeZone), options).format(
    timestampMs,
  );
}

export function formatUpcomingTimingLabel(
  buyHourUtc: number,
  sellHourUtc: number,
  nowMs: number,
  timeZone: string,
  locale?: string,
) {
  const timing = upcomingTimingSignal(buyHourUtc, sellHourUtc, nowMs);
  if (timing.signal !== "upcoming") return timing.label;
  const buyAt = upcomingUtcHourTimestamp(buyHourUtc, nowMs);
  return `UPCOMING (${formatLocalArbitrageTime(buyAt, timeZone, locale)} ${timeZone})`;
}

export type LatestInstantTransactions = {
  latestInstantBuyGp: number | null;
  latestInstantBuyTime: number | null;
  latestInstantSellGp: number | null;
  latestInstantSellTime: number | null;
};

export function mapLatestInstantTransactions(prices: {
  high: number | null;
  highTime: number | null;
  low: number | null;
  lowTime: number | null;
}): LatestInstantTransactions {
  return {
    latestInstantBuyGp: prices.high,
    latestInstantBuyTime: prices.highTime,
    latestInstantSellGp: prices.low,
    latestInstantSellTime: prices.lowTime,
  };
}

export function evaluateLatestInstantPriceCheck(
  transactions: LatestInstantTransactions,
  targetBuyGp: number,
  targetSellGp: number,
) {
  const buyGp = isPrice(transactions.latestInstantBuyGp) ? transactions.latestInstantBuyGp : null;
  const sellGp = isPrice(transactions.latestInstantSellGp)
    ? transactions.latestInstantSellGp
    : null;
  return {
    netAfterTaxGp: buyGp != null && sellGp != null ? sellGp - buyGp - geTax(sellGp) : null,
    meetsHistoricalTargets:
      buyGp != null && sellGp != null && buyGp <= targetBuyGp && sellGp >= targetSellGp,
  };
}

export function rankUpcomingSuggestions(
  items: Array<{
    id: number;
    name: string;
    icon: string;
    members: boolean;
    dailyVolume: number;
    limit: number | null;
    analysis: UpcomingAnalysis;
    recentVolume?: number | null;
    recentHigh?: number | null;
    recentLow?: number | null;
    highTime?: number | null;
    lowTime?: number | null;
    dailyVolumeKnown?: boolean;
    latestInstantBuyGp?: number | null;
    latestInstantBuyTime?: number | null;
    latestInstantSellGp?: number | null;
    latestInstantSellTime?: number | null;
  }>,
  nowMs: number,
  cash: number | null,
): UpcomingSuggestion[] {
  const suggestions = items.flatMap((item) => {
    if (item.analysis.status !== "ready") return [];
    const { profile } = item.analysis;
    const affordable =
      cash == null ? profile.cycleQuantity : Math.floor(cash / profile.targetBuyGp);
    const estimatedQuantity = Math.max(0, Math.min(profile.cycleQuantity, affordable));
    if (!estimatedQuantity) return [];
    const timing = upcomingTimingSignal(profile.buyHourUtc, profile.sellHourUtc, nowMs);
    const buyTimestamp =
      Math.floor(nowMs / (HOUR_SECONDS * 1000)) * HOUR_SECONDS +
      timing.hoursUntilBuy * HOUR_SECONDS;
    const buyDate = new Date(buyTimestamp * 1000);
    const weekday = profile.calendar.weekday[buyDate.getUTCDay()] ?? null;
    const month = profile.calendar.month[buyDate.getUTCMonth()] ?? null;
    const observedVolumes = profile.validationBuyHourVolumes.filter(
      (volume): volume is number => volume != null && Number.isFinite(volume),
    );
    const volumeCoverageDays = observedVolumes.filter(
      (volume) => volume >= estimatedQuantity,
    ).length;
    const lastTradeTimestamp = [item.highTime, item.lowTime].reduce<number | null>(
      (latest, timestamp) =>
        timestamp != null &&
        Number.isFinite(timestamp) &&
        timestamp > 0 &&
        timestamp * 1000 <= nowMs &&
        (latest == null || timestamp > latest)
          ? timestamp
          : latest,
      null,
    );
    const recentImmediateNetGp =
      item.recentHigh != null &&
      item.recentLow != null &&
      isPrice(item.recentHigh) &&
      isPrice(item.recentLow)
        ? item.recentHigh - geTax(item.recentHigh) - item.recentLow
        : null;
    const recentVolume =
      item.recentVolume != null && Number.isFinite(item.recentVolume) && item.recentVolume >= 0
        ? item.recentVolume
        : null;
    const winRate = profile.positiveDays / profile.validationDays;
    const roiScore = Math.min(1, Math.max(0, profile.roiPercent / 100));
    const profitScore = Math.min(1, Math.log10(profile.netProfitGp * estimatedQuantity + 1) / 9);
    const baseScore = winRate * 0.6 + roiScore * 0.2 + profitScore * 0.2;
    const historyLiquidityAdjustment =
      observedVolumes.length > 0 ? (volumeCoverageDays / observedVolumes.length - 0.5) * 0.1 : 0;
    const recentLiquidityAdjustment =
      recentVolume == null
        ? 0
        : (Math.min(1, Math.max(0, recentVolume / estimatedQuantity)) - 0.5) * 0.05;
    const lowerQuartileReturn = profile.validationLowerQuartileNetGp / profile.targetBuyGp;
    const worstLossReturn = Math.max(0, -profile.worstValidationNetGp / profile.targetBuyGp);
    const riskAdjustment =
      Math.max(-0.1, Math.min(0.05, lowerQuartileReturn * 0.05)) -
      Math.min(0.15, worstLossReturn * 0.05);
    const calendarAdjustment = calendarDirection(weekday) * 0.05 + calendarDirection(month) * 0.05;
    return [
      {
        ...item,
        limit: item.limit ?? 0,
        profile,
        hoursUntilBuy: timing.hoursUntilBuy,
        signal: timing.signal,
        signalLabel: timing.label,
        estimatedQuantity,
        cycleProfitGp: profile.netProfitGp * estimatedQuantity,
        score: Math.min(
          1,
          Math.max(
            0,
            baseScore +
              historyLiquidityAdjustment +
              recentLiquidityAdjustment +
              riskAdjustment +
              calendarAdjustment,
          ),
        ),
        volumeCoverageDays,
        volumeCoverageSamples: observedVolumes.length,
        recentVolume,
        lastTradeTimestamp,
        recentImmediateNetGp,
        latestInstantBuyGp: item.latestInstantBuyGp ?? null,
        latestInstantBuyTime: item.latestInstantBuyTime ?? null,
        latestInstantSellGp: item.latestInstantSellGp ?? null,
        latestInstantSellTime: item.latestInstantSellTime ?? null,
        calendarEffects: { weekday, month },
      },
    ];
  });

  return suggestions.sort((a, b) => {
    const actionBucket = (hours: number) => (hours <= 3 ? 0 : hours === 4 ? 1 : 2);
    return (
      actionBucket(a.hoursUntilBuy) - actionBucket(b.hoursUntilBuy) ||
      b.score - a.score ||
      a.hoursUntilBuy - b.hoursUntilBuy ||
      b.profile.positiveDays - a.profile.positiveDays ||
      b.cycleProfitGp - a.cycleProfitGp ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
      a.id - b.id
    );
  });
}

export function allocateUpcomingBankroll(
  suggestions: UpcomingSuggestion[],
  cash: number,
  maxPositions = 4,
) {
  if (!Number.isFinite(cash) || cash < 0 || !Number.isInteger(maxPositions) || maxPositions < 1)
    return {
      allocations: [] as BankrollAllocation[],
      unallocatedGp: Number.isFinite(cash) ? Math.max(0, Math.floor(cash)) : 0,
    };

  const candidates = suggestions
    .filter((entry) => entry.profile.targetBuyGp > 0 && entry.profile.cycleQuantity > 0)
    .slice(0, maxPositions);
  if (candidates.length === 0)
    return { allocations: [] as BankrollAllocation[], unallocatedGp: Math.floor(cash) };

  const budgetPerPosition = Math.floor(cash / candidates.length);
  let unallocatedGp = Math.floor(cash);
  const allocations: BankrollAllocation[] = [];
  for (const candidate of candidates) {
    const quantity = Math.min(
      candidate.profile.cycleQuantity,
      Math.floor(budgetPerPosition / candidate.profile.targetBuyGp),
    );
    if (quantity < 1) continue;
    const cashUsedGp = quantity * candidate.profile.targetBuyGp;
    unallocatedGp -= cashUsedGp;
    allocations.push({
      id: candidate.id,
      name: candidate.name,
      quantity,
      cashUsedGp,
      conservativeNetGp: candidate.profile.validationLowerQuartileNetGp * quantity,
    });
  }
  return { allocations, unallocatedGp };
}

export function rankTimeArbitrageItems(
  items: Array<{
    id: number;
    name: string;
    observedVolume: number;
    analysis: TimeArbitrageAnalysis;
  }>,
  nowMs: number,
): TimeArbitrageRankEntry[] {
  const currentHourUtc = new Date(nowMs).getUTCHours();

  return items
    .filter(
      (
        entry,
      ): entry is typeof entry & {
        analysis: Extract<TimeArbitrageAnalysis, { status: "ready" }>;
      } =>
        entry.analysis.status === "ready" &&
        entry.analysis.test.meanNetGp > 0 &&
        entry.analysis.test.samples > 0,
    )
    .map((entry) => ({
      ...entry,
      observedVolume: Number.isFinite(entry.observedVolume) ? Math.max(0, entry.observedVolume) : 0,
      hoursUntilBuyWindow:
        (entry.analysis.candidate.buyHourUtc - currentHourUtc + DAY_HOURS) % DAY_HOURS,
    }))
    .sort((a, b) => {
      const nameOrder = a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
      return (
        a.hoursUntilBuyWindow - b.hoursUntilBuyWindow ||
        b.analysis.test.positiveSamples / b.analysis.test.samples -
          a.analysis.test.positiveSamples / a.analysis.test.samples ||
        b.analysis.test.meanNetGp - a.analysis.test.meanNetGp ||
        b.observedVolume - a.observedVolume ||
        nameOrder ||
        a.id - b.id
      );
    });
}

export function formatTimeArbitrageRange(
  start: string,
  end: string,
  timeZone = "UTC",
  locale = "en-GB",
) {
  return `${formatLocalArbitrageTime(Date.parse(start), timeZone, locale, true)} – ${formatLocalArbitrageTime(Date.parse(end), timeZone, locale, true)} (${timeZone})`;
}

const HOUR_SECONDS = 60 * 60;
const DAY_HOURS = 24;
const WINDOW_HOURS = 7 * DAY_HOURS;
const MIN_TRAINING_OBSERVATIONS = 120;
const MIN_TEST_OBSERVATIONS = 84;
const MIN_TRAINING_PAIRS = 4;
const MIN_TEST_PAIRS = 3;

function isPrice(value: number | null): value is number {
  return value != null && Number.isFinite(value) && value > 0;
}

function observedHourlyVolume(point: HourlyMarketPoint) {
  const { highPriceVolume, lowPriceVolume } = point;
  if (
    highPriceVolume == null ||
    lowPriceVolume == null ||
    !Number.isFinite(highPriceVolume) ||
    !Number.isFinite(lowPriceVolume) ||
    highPriceVolume < 0 ||
    lowPriceVolume < 0
  )
    return null;
  const volume = highPriceVolume + lowPriceVolume;
  return Number.isFinite(volume) ? volume : null;
}

function normalizedPoints(points: HourlyMarketPoint[], nowMs: number) {
  const lastCompletedHour = Math.floor(nowMs / (HOUR_SECONDS * 1000)) * HOUR_SECONDS - HOUR_SECONDS;
  const unique = new Map<number, HourlyMarketPoint>();

  for (const point of points) {
    if (
      !Number.isSafeInteger(point.timestamp) ||
      point.timestamp < 0 ||
      point.timestamp > lastCompletedHour
    )
      continue;
    unique.set(point.timestamp, point);
  }

  return [...unique.values()].sort((a, b) => a.timestamp - b.timestamp);
}

function utcHour(timestamp: number) {
  return new Date(timestamp * 1000).getUTCHours();
}

function summarize(matches: Array<{ buyGp: number; sellGp: number; netGp: number }>): WindowStats {
  return {
    samples: matches.length,
    meanBuyGp: matches.reduce((sum, match) => sum + match.buyGp, 0) / matches.length,
    meanSellGp: matches.reduce((sum, match) => sum + match.sellGp, 0) / matches.length,
    meanNetGp: matches.reduce((sum, match) => sum + match.netGp, 0) / matches.length,
    meanNetReturnPercent:
      (100 * matches.reduce((sum, match) => sum + match.netGp / match.buyGp, 0)) / matches.length,
  };
}

type HourlyIndex = {
  byTimestamp: Map<number, HourlyMarketPoint>;
  buyPointsByHour: HourlyMarketPoint[][];
};

function indexHourlyPoints(points: HourlyMarketPoint[]): HourlyIndex {
  const buyPointsByHour = Array.from({ length: DAY_HOURS }, () => [] as HourlyMarketPoint[]);
  for (const point of points) {
    if (isPrice(point.avgHighPrice)) buyPointsByHour[utcHour(point.timestamp)]!.push(point);
  }
  return { byTimestamp: new Map(points.map((point) => [point.timestamp, point])), buyPointsByHour };
}

function matchedWindows(
  index: HourlyIndex,
  buyHourUtc: number,
  sellHourUtc: number,
  start: number,
  endExclusive: number,
) {
  const hoursUntilSell = (sellHourUtc - buyHourUtc + DAY_HOURS) % DAY_HOURS || DAY_HOURS;
  const matches: Array<{ buyGp: number; sellGp: number; netGp: number }> = [];

  for (const buy of index.buyPointsByHour[buyHourUtc] ?? []) {
    const buyGp = buy.avgHighPrice;
    if (buy.timestamp < start || buy.timestamp >= endExclusive || !isPrice(buyGp)) continue;
    const sell = index.byTimestamp.get(buy.timestamp + hoursUntilSell * HOUR_SECONDS);
    if (!sell || sell.timestamp >= endExclusive || !isPrice(sell.avgLowPrice)) continue;

    const sellGp = sell.avgLowPrice;
    matches.push({
      buyGp,
      sellGp,
      netGp: sellGp - buyGp - geTax(sellGp),
    });
  }

  return matches;
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const lower = sorted[middle - 1];
  const upper = sorted[middle];
  return sorted.length % 2 === 0 && lower != null && upper != null
    ? (lower + upper) / 2
    : (upper ?? 0);
}

function quantile(values: number[], fraction: number) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  return sorted[Math.floor((sorted.length - 1) * fraction)] ?? 0;
}

function averageNegative(values: number[]) {
  const losses = values.filter((value) => value < 0);
  return losses.length > 0
    ? losses.reduce((total, value) => total + value, 0) / losses.length
    : null;
}

type CalendarPairObservation = {
  dayStart: number;
  sellTimestamp: number;
  weekday: number;
  month: number;
  netGp: number;
};

function analyzeCalendarEffects(
  history: HourlyMarketPoint[],
  buyHourUtc: number,
  sellHourUtc: number,
  nowMs: number,
) {
  const byTimestamp = new Map(history.map((point) => [point.timestamp, point]));
  const hoursAfterBuy = (sellHourUtc - buyHourUtc + DAY_HOURS) % DAY_HOURS;
  const observations: CalendarPairObservation[] = [];
  for (const buy of history) {
    if (utcHour(buy.timestamp) !== buyHourUtc || !isPrice(buy.avgLowPrice)) continue;
    const sell = byTimestamp.get(buy.timestamp + hoursAfterBuy * HOUR_SECONDS);
    if (!sell || !isPrice(sell.avgHighPrice)) continue;
    const dayStart =
      Math.floor(buy.timestamp / (DAY_HOURS * HOUR_SECONDS)) * DAY_HOURS * HOUR_SECONDS;
    const date = new Date(dayStart * 1000);
    observations.push({
      dayStart,
      sellTimestamp: sell.timestamp,
      weekday: date.getUTCDay(),
      month: date.getUTCMonth(),
      netGp: sell.avgHighPrice - buy.avgLowPrice - geTax(sell.avgHighPrice),
    });
  }

  const todayStart =
    Math.floor(nowMs / (DAY_HOURS * HOUR_SECONDS * 1000)) * DAY_HOURS * HOUR_SECONDS;
  const weekdayValidationStart = todayStart - 28 * DAY_HOURS * HOUR_SECONDS;
  const weekdayTrainingStart = weekdayValidationStart - 84 * DAY_HOURS * HOUR_SECONDS;
  const weekday = evaluateCalendarBuckets(
    observations,
    7,
    (observation) => observation.weekday,
    weekdayTrainingStart,
    weekdayValidationStart,
    todayStart,
    8,
    3,
  );

  const yearSeconds = 365 * DAY_HOURS * HOUR_SECONDS;
  const monthValidationStart = todayStart - yearSeconds;
  const monthTrainingStart = monthValidationStart - yearSeconds;
  const month = evaluateCalendarBuckets(
    observations,
    12,
    (observation) => observation.month,
    monthTrainingStart,
    monthValidationStart,
    todayStart,
    8,
    8,
  );

  return { weekday, month };
}

function evaluateCalendarBuckets(
  observations: CalendarPairObservation[],
  bucketCount: number,
  getBucket: (observation: CalendarPairObservation) => number,
  trainingStart: number,
  validationStart: number,
  validationEnd: number,
  minTrainingSamples: number,
  minValidationSamples: number,
): CalendarBucketEvidence[] {
  const trainingByBucket = Array.from({ length: bucketCount }, () => [] as number[]);
  const validationByBucket = Array.from({ length: bucketCount }, () => [] as number[]);
  const allTraining: number[] = [];
  const allValidation: number[] = [];
  for (const observation of observations) {
    if (
      observation.dayStart >= trainingStart &&
      observation.dayStart < validationStart &&
      observation.sellTimestamp < validationStart
    ) {
      allTraining.push(observation.netGp);
      trainingByBucket[getBucket(observation)]!.push(observation.netGp);
    } else if (
      observation.dayStart >= validationStart &&
      observation.dayStart < validationEnd &&
      observation.sellTimestamp < validationEnd
    ) {
      allValidation.push(observation.netGp);
      validationByBucket[getBucket(observation)]!.push(observation.netGp);
    }
  }

  return trainingByBucket.map((trainingValues, bucket) => {
    const validationValues = validationByBucket[bucket]!;
    if (
      trainingValues.length < minTrainingSamples ||
      validationValues.length < minValidationSamples ||
      allTraining.length < minTrainingSamples ||
      allValidation.length < minValidationSamples
    ) {
      return {
        bucket,
        status: "insufficient" as const,
        trainingSamples: trainingValues.length,
        validationSamples: validationValues.length,
        trainingDeltaGp: null,
        validationDeltaGp: null,
      };
    }
    const trainingDeltaGp = median(trainingValues) - median(allTraining);
    const validationDeltaGp = median(validationValues) - median(allValidation);
    const status =
      trainingDeltaGp > 0 && validationDeltaGp > 0
        ? "supported-positive"
        : trainingDeltaGp < 0 && validationDeltaGp < 0
          ? "supported-negative"
          : "unconfirmed";
    return {
      bucket,
      status,
      trainingSamples: trainingValues.length,
      validationSamples: validationValues.length,
      trainingDeltaGp,
      validationDeltaGp,
    };
  });
}

function calendarDirection(evidence: CalendarBucketEvidence | null) {
  return evidence?.status === "supported-positive"
    ? 1
    : evidence?.status === "supported-negative"
      ? -1
      : 0;
}

function hourlyAverages(points: HourlyMarketPoint[]) {
  const totals = Array.from({ length: DAY_HOURS }, () => ({
    buyObservations: 0,
    buyTotal: 0,
    sellObservations: 0,
    sellTotal: 0,
  }));
  for (const point of points) {
    const hour = totals[utcHour(point.timestamp)]!;
    if (isPrice(point.avgHighPrice)) {
      hour.buyObservations++;
      hour.buyTotal += point.avgHighPrice;
    }
    if (isPrice(point.avgLowPrice)) {
      hour.sellObservations++;
      hour.sellTotal += point.avgLowPrice;
    }
  }

  return Array.from({ length: DAY_HOURS }, (_, hourUtc) => {
    const hour = totals[hourUtc]!;

    return {
      hourUtc,
      buyObservations: hour.buyObservations,
      meanBuyGp: hour.buyObservations ? hour.buyTotal / hour.buyObservations : null,
      sellObservations: hour.sellObservations,
      meanSellGp: hour.sellObservations ? hour.sellTotal / hour.sellObservations : null,
    };
  });
}

export function analyzeTimeArbitrage(
  points: HourlyMarketPoint[],
  nowMs = Date.now(),
): TimeArbitrageAnalysis {
  const history = normalizedPoints(points, nowMs);
  const first = history[0];
  const last = history.at(-1);
  const requiredHours = 2 * WINDOW_HOURS;
  const availableHours =
    first && last
      ? Math.floor((last.timestamp - first.timestamp) / HOUR_SECONDS) + 1
      : history.length;

  if (
    !first ||
    !last ||
    availableHours < requiredHours ||
    last.timestamp - first.timestamp < (requiredHours - 1) * HOUR_SECONDS
  ) {
    return {
      status: "insufficient-history",
      observations: history.length,
      availableHours,
      requiredHours,
    };
  }

  const testStart = last.timestamp - (WINDOW_HOURS - 1) * HOUR_SECONDS;
  const trainingStart = testStart - WINDOW_HOURS * HOUR_SECONDS;
  const trainingEndExclusive = testStart;
  const testEndExclusive = last.timestamp + HOUR_SECONDS;
  const training = history.filter(
    (point) => point.timestamp >= trainingStart && point.timestamp < trainingEndExclusive,
  );
  const test = history.filter(
    (point) => point.timestamp >= testStart && point.timestamp < testEndExclusive,
  );
  const analysisBase: AnalysisBase = {
    observations: history.length,
    historyStart: new Date(first.timestamp * 1000).toISOString(),
    trainingStart: new Date(trainingStart * 1000).toISOString(),
    testStart: new Date(testStart * 1000).toISOString(),
    testEnd: new Date(last.timestamp * 1000).toISOString(),
  };

  if (training.length < MIN_TRAINING_OBSERVATIONS || test.length < MIN_TEST_OBSERVATIONS) {
    return {
      status: "insufficient-history",
      observations: history.length,
      availableHours,
      requiredHours,
    };
  }

  const candidates: Candidate[] = [];
  const trainingIndex = indexHourlyPoints(training);
  for (let buyHourUtc = 0; buyHourUtc < DAY_HOURS; buyHourUtc++) {
    for (let sellHourUtc = 0; sellHourUtc < DAY_HOURS; sellHourUtc++) {
      if (buyHourUtc === sellHourUtc) continue;
      const matches = matchedWindows(
        trainingIndex,
        buyHourUtc,
        sellHourUtc,
        trainingStart,
        trainingEndExclusive,
      );
      if (matches.length < MIN_TRAINING_PAIRS) continue;
      candidates.push({ buyHourUtc, sellHourUtc, training: summarize(matches) });
    }
  }

  candidates.sort(
    (a, b) =>
      b.training.meanNetGp - a.training.meanNetGp ||
      b.training.samples - a.training.samples ||
      a.buyHourUtc - b.buyHourUtc ||
      a.sellHourUtc - b.sellHourUtc,
  );
  const candidate = candidates[0];
  if (!candidate) return { ...analysisBase, status: "insufficient-training-pairs" };
  if (candidate.training.meanNetGp <= 0)
    return { ...analysisBase, status: "no-positive-pattern", bestTraining: candidate };

  const testIndex = indexHourlyPoints(test);
  const testMatches = matchedWindows(
    testIndex,
    candidate.buyHourUtc,
    candidate.sellHourUtc,
    testStart,
    testEndExclusive,
  );
  if (testMatches.length < MIN_TEST_PAIRS) {
    return {
      ...analysisBase,
      status: "insufficient-test-pairs",
      candidate,
      testSamples: testMatches.length,
    };
  }

  const testStats = summarize(testMatches);
  return {
    ...analysisBase,
    status: "ready",
    candidate,
    test: {
      ...testStats,
      medianNetGp: median(testMatches.map((match) => match.netGp)),
      positiveSamples: testMatches.filter((match) => match.netGp > 0).length,
      lossOverFivePercent: testMatches.filter((match) => match.netGp / match.buyGp < -0.05).length,
    },
    hourlyTraining: hourlyAverages(training),
  };
}
