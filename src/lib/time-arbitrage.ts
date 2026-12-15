import { geTax } from "./osrs";

export type HourlyMarketPoint = {
  timestamp: number;
  avgHighPrice: number | null;
  avgLowPrice: number | null;
  highPriceVolume: number;
  lowPriceVolume: number;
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
  validationDays: 7;
};

export type UpcomingAnalysis =
  | {
      status: "excluded";
      reason:
        "insufficient-history" | "stale-history" | "no-hourly-pattern" | "no-profitable-validation";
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
};

type UpcomingMarketItem = {
  id: number;
  name: string;
  icon: string;
  members: boolean;
  limit: number | null;
  highVol: number;
  lowVol: number;
  avgHigh: number | null;
  avgLow: number | null;
};

export function prefilterUpcomingCandidates(items: UpcomingMarketItem[]) {
  return items.filter((item) => {
    const dailyVolume = item.highVol + item.lowVol;
    const price =
      item.avgHigh != null && item.avgLow != null
        ? (item.avgHigh + item.avgLow) / 2
        : (item.avgHigh ?? item.avgLow);
    return (
      Number.isFinite(dailyVolume) &&
      dailyVolume >= 5_000 &&
      price != null &&
      Number.isFinite(price) &&
      price >= 500 &&
      item.limit != null &&
      item.limit > 0
    );
  });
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
  }));
  for (const point of training) {
    const stats = hourly[utcHour(point.timestamp)]!;
    if (isPrice(point.avgLowPrice)) stats.buyPrices.push(point.avgLowPrice);
    if (isPrice(point.avgHighPrice)) stats.sellPrices.push(point.avgHighPrice);
    const volume = point.highPriceVolume + point.lowPriceVolume;
    if (Number.isFinite(volume) && volume > 0) stats.volume += volume;
  }

  const medians = hourly.map((stats) => ({
    buy: stats.buyPrices.length >= 8 ? median(stats.buyPrices) : null,
    sell: stats.sellPrices.length >= 8 ? median(stats.sellPrices) : null,
    averageVolume: stats.volume / 23,
  }));
  const validationByTimestamp = new Map(
    history
      .filter((point) => point.timestamp >= validationStart)
      .map((point) => [point.timestamp, point]),
  );
  let best: UpcomingProfile | null = null;

  for (let buyHourUtc = 0; buyHourUtc < DAY_HOURS; buyHourUtc++) {
    const buyMedian = medians[buyHourUtc]!.buy;
    const averageBuyHourVolume = medians[buyHourUtc]!.averageVolume;
    if (buyMedian == null || averageBuyHourVolume <= 0) continue;
    for (let sellHourUtc = 0; sellHourUtc < DAY_HOURS; sellHourUtc++) {
      const hoursAfterBuy = (sellHourUtc - buyHourUtc + DAY_HOURS) % DAY_HOURS;
      const sellMedian = medians[sellHourUtc]!.sell;
      if (hoursAfterBuy < 2 || sellMedian == null) continue;
      const targetBuyGp = Math.round(buyMedian);
      const targetSellGp = Math.round(sellMedian);
      if (targetBuyGp <= 0) continue;
      const netProfitGp = targetSellGp - targetBuyGp - geTax(targetSellGp);
      if (netProfitGp <= 0) continue;
      const cycleQuantity = Math.min(limit, Math.floor(averageBuyHourVolume));
      if (cycleQuantity <= 0) continue;

      let validationNetProfitGp = 0;
      let positiveDays = 0;
      for (let day = 0; day < 7; day++) {
        const buyTimestamp =
          validationStart + day * DAY_HOURS * HOUR_SECONDS + buyHourUtc * HOUR_SECONDS;
        const buy = validationByTimestamp.get(buyTimestamp);
        const sell = validationByTimestamp.get(buyTimestamp + hoursAfterBuy * HOUR_SECONDS);
        if (!buy || !sell || !isPrice(buy.avgLowPrice) || !isPrice(sell.avgHighPrice)) continue;
        const dayNet = sell.avgHighPrice - buy.avgLowPrice - geTax(sell.avgHighPrice);
        const volume = Math.floor(buy.highPriceVolume + buy.lowPriceVolume);
        const dayQuantity = Math.min(limit, Math.max(0, volume));
        if (dayNet > 0 && dayQuantity > 0) positiveDays++;
        validationNetProfitGp += dayNet * dayQuantity;
      }
      if (positiveDays < 5 || validationNetProfitGp <= 0) continue;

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
        validationNetProfitGp,
        positiveDays,
        validationDays: 7 as const,
      };
      if (
        !best ||
        candidate.cycleProfitGp > best.cycleProfitGp ||
        (candidate.cycleProfitGp === best.cycleProfitGp &&
          (candidate.roiPercent > best.roiPercent ||
            (candidate.roiPercent === best.roiPercent &&
              (candidate.buyHourUtc < best.buyHourUtc ||
                (candidate.buyHourUtc === best.buyHourUtc &&
                  candidate.sellHourUtc < best.sellHourUtc)))))
      )
        best = candidate;
    }
  }

  return best
    ? { status: "ready", profile: best }
    : { status: "excluded", reason: "no-profitable-validation" };
}

export function upcomingTimingSignal(buyHourUtc: number, sellHourUtc: number, nowMs: number) {
  const currentHour = new Date(nowMs).getUTCHours();
  const hoursUntilBuy = (buyHourUtc - currentHour + DAY_HOURS) % DAY_HOURS;
  if (hoursUntilBuy === 0) return { hoursUntilBuy, signal: "buy-now" as const, label: "BUY NOW" };
  if (hoursUntilBuy <= 4)
    return { hoursUntilBuy, signal: "buy-in" as const, label: `BUY IN ${hoursUntilBuy}h` };
  if (currentHour === sellHourUtc)
    return { hoursUntilBuy, signal: "sell-window" as const, label: "SELL WINDOW" };
  return {
    hoursUntilBuy,
    signal: "upcoming" as const,
    label: `UPCOMING (${String(buyHourUtc).padStart(2, "0")}:00 UTC)`,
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
    const winRate = profile.positiveDays / profile.validationDays;
    const roiScore = Math.min(1, Math.max(0, profile.roiPercent / 100));
    const profitScore = Math.min(1, Math.log10(profile.netProfitGp * estimatedQuantity + 1) / 9);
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
        score: winRate * 0.6 + roiScore * 0.2 + profitScore * 0.2,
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

export function formatTimeArbitrageRange(start: string, end: string) {
  const formatDate = (value: string) =>
    new Date(value).toLocaleString("en-GB", {
      timeZone: "UTC",
      dateStyle: "medium",
      timeStyle: "short",
    });

  return `${formatDate(start)} – ${formatDate(end)} UTC`;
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
