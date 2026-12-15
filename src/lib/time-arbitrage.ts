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

function matchedWindows(
  points: HourlyMarketPoint[],
  buyHourUtc: number,
  sellHourUtc: number,
  start: number,
  endExclusive: number,
) {
  const byTime = new Map(points.map((point) => [point.timestamp, point]));
  const hoursUntilSell = (sellHourUtc - buyHourUtc + DAY_HOURS) % DAY_HOURS || DAY_HOURS;
  const matches: Array<{ buyGp: number; sellGp: number; netGp: number }> = [];

  for (const buy of points) {
    if (
      buy.timestamp < start ||
      buy.timestamp >= endExclusive ||
      utcHour(buy.timestamp) !== buyHourUtc ||
      !isPrice(buy.avgHighPrice)
    )
      continue;
    const sell = byTime.get(buy.timestamp + hoursUntilSell * HOUR_SECONDS);
    if (!sell || sell.timestamp >= endExclusive || !isPrice(sell.avgLowPrice)) continue;

    const sellGp = sell.avgLowPrice;
    matches.push({
      buyGp: buy.avgHighPrice,
      sellGp,
      netGp: sellGp - buy.avgHighPrice - geTax(sellGp),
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
  return Array.from({ length: DAY_HOURS }, (_, hourUtc) => {
    const buyPrices = points.filter(
      (point) => utcHour(point.timestamp) === hourUtc && isPrice(point.avgHighPrice),
    );
    const sellPrices = points.filter(
      (point) => utcHour(point.timestamp) === hourUtc && isPrice(point.avgLowPrice),
    );

    return {
      hourUtc,
      buyObservations: buyPrices.length,
      meanBuyGp: buyPrices.length
        ? buyPrices.reduce((sum, point) => sum + point.avgHighPrice!, 0) / buyPrices.length
        : null,
      sellObservations: sellPrices.length,
      meanSellGp: sellPrices.length
        ? sellPrices.reduce((sum, point) => sum + point.avgLowPrice!, 0) / sellPrices.length
        : null,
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
  for (let buyHourUtc = 0; buyHourUtc < DAY_HOURS; buyHourUtc++) {
    for (let sellHourUtc = 0; sellHourUtc < DAY_HOURS; sellHourUtc++) {
      if (buyHourUtc === sellHourUtc) continue;
      const matches = matchedWindows(
        training,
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

  const testMatches = matchedWindows(
    test,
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
