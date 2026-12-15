import { useQuery, useQueryClient, useSuspenseQuery, queryOptions } from "@tanstack/react-query";
import { createFileRoute, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useState } from "react";
import { Clock3, Search, TrendingUp } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { ListFilters, type FilterField, type FilterPreset } from "@/components/ListFilters";
import { fmt, iconUrl, marketQuery, slugify } from "@/lib/osrs";
import { getTimeseries, getTimeseriesBatch, type TimeseriesBatchEntry } from "@/lib/osrs.functions";
import { TIMESERIES_BATCH_CONCURRENCY, TIMESERIES_BATCH_SIZE } from "@/lib/time-series-batch";
import { emptyFilters, matchesMembership, matchesRanges, rangeBound } from "@/lib/list-filters";
import {
  allocateUpcomingBankroll,
  analyzeUpcomingArbitrage,
  analyzeTimeArbitrage,
  calculateUpcomingTradePlan,
  evaluateLatestInstantPriceCheck,
  formatLocalArbitrageTime,
  formatLocalTimeContext,
  formatTimeArbitrageRange,
  getLocalTimeContext,
  mapLatestInstantTransactions,
  prefilterUpcomingCandidates,
  rankUpcomingSuggestions,
  upcomingTradeWindow,
  upcomingUtcHourTimestamp,
  type UpcomingAnalysis,
  type UpcomingSuggestion,
  type TimeArbitrageAnalysis,
} from "@/lib/time-arbitrage";
import {
  createCachedUpcomingProfile,
  parseUpcomingProfileCache,
  serializeUpcomingProfileCache,
  TIME_ARBITRAGE_CACHE_KEY,
  TIME_ARBITRAGE_CACHE_TTL,
  type UpcomingProfileCache,
} from "@/lib/time-arbitrage-cache";
import type { MarketItem } from "@/lib/osrs.functions";

const UPCOMING_FILTER_FIELDS: FilterField[] = [
  { key: "cash", label: "Cash Stack", unit: "gp" },
  { key: "profit", label: "Minimum Net Profit / item", unit: "gp" },
  { key: "roi", label: "Minimum ROI", unit: "%" },
  { key: "volume", label: "Minimum Daily Volume", unit: "items" },
  { key: "holdingHours", label: "Maximum Holding Duration", unit: "hours" },
  { key: "windowHours", label: "Time Until Buy Window", unit: "hours" },
];
const UPCOMING_FILTER_PRESETS: FilterPreset[] = [
  {
    key: "cash",
    label: "Cash Stack",
    side: "max",
    options: [
      ["Any", ""],
      ["1M", "1000000"],
      ["5M", "5000000"],
      ["20M", "20000000"],
      ["100M", "100000000"],
    ],
  },
  {
    key: "profit",
    label: "Min Profit / item",
    side: "min",
    options: [
      ["Any", ""],
      ["10k", "10000"],
      ["50k", "50000"],
      ["100k", "100000"],
    ],
  },
  {
    key: "roi",
    label: "Min ROI",
    side: "min",
    options: [
      ["Any", ""],
      ["1%", "1"],
      ["3%", "3"],
      ["5%", "5"],
      ["10%", "10"],
    ],
  },
  {
    key: "volume",
    label: "Min Daily Volume",
    side: "min",
    options: [
      ["Any", ""],
      ["5k", "5000"],
      ["20k", "20000"],
      ["100k", "100000"],
    ],
  },
  {
    key: "holdingHours",
    label: "Max Hold",
    side: "max",
    options: [
      ["Any", ""],
      ["4h", "4"],
      ["8h", "8"],
      ["12h", "12"],
      ["24h", "24"],
    ],
  },
  {
    key: "windowHours",
    label: "Buy Window In",
    side: "max",
    options: [
      ["Any", ""],
      ["3h", "3"],
      ["6h", "6"],
      ["12h", "12"],
      ["24h", "24"],
    ],
  },
];

type OpportunityStrategy = "all" | "upcoming" | "now" | "strong";
type OpportunitySort = "soonest" | "profit" | "roi" | "volume" | "validation";

const historyQuery = (id: number) =>
  queryOptions({
    queryKey: ["time-arbitrage", id],
    queryFn: () => getTimeseries({ data: { id, step: "1h" } }),
    staleTime: TIME_ARBITRAGE_CACHE_TTL,
  });

type UpcomingScanEntry = {
  id: number;
  analysis?: UpcomingAnalysis;
  error?: string;
};

type UpcomingScanResult = {
  entries: UpcomingScanEntry[];
  cacheUpdates: UpcomingProfileCache;
};

type UpcomingScanProgress = {
  key: string;
  entries: UpcomingScanEntry[];
};

const historyBatchQuery = (ids: number[]) =>
  queryOptions({
    queryKey: ["time-arbitrage-batch", ids],
    queryFn: () => getTimeseriesBatch({ data: { ids, step: "1h" } }),
    staleTime: 0,
    retry: false,
  });

async function loadUpcomingProfiles(
  items: Array<Pick<MarketItem, "id" | "limit">>,
  queryClient: ReturnType<typeof useQueryClient>,
  nowMs: number,
  cachedProfiles: UpcomingProfileCache,
  onEntry?: (entry: UpcomingScanEntry) => void,
): Promise<UpcomingScanResult> {
  const results: UpcomingScanEntry[] = new Array(items.length);
  const cacheUpdates: UpcomingProfileCache = {};
  const pendingIndices: number[] = [];
  items.forEach((item, index) => {
    const cached = cachedProfiles[String(item.id)];
    if (cached && cached.expiresAt > nowMs)
      results[index] = { id: item.id, analysis: cached.analysis };
    else pendingIndices.push(index);
  });
  for (let start = 0; start < pendingIndices.length; start += TIMESERIES_BATCH_SIZE) {
    const batchIndices = pendingIndices.slice(start, start + TIMESERIES_BATCH_SIZE);
    const batchItems = batchIndices.map((index) => items[index]!);
    try {
      const batch = await queryClient.fetchQuery(
        historyBatchQuery(batchItems.map((item) => item.id)),
      );
      const resultsById = new Map<number, TimeseriesBatchEntry>(
        batch.map((entry) => [entry.id, entry]),
      );
      for (const index of batchIndices) {
        const item = items[index]!;
        const response = resultsById.get(item.id);
        if (!response || "error" in response) {
          results[index] = {
            id: item.id,
            error: response?.error ?? "No hourly history returned for this item",
          };
          onEntry?.(results[index]!);
          continue;
        }
        queryClient.setQueryData(historyQuery(item.id).queryKey, response.points);
        const analysis = analyzeUpcomingArbitrage(response.points, item.limit, nowMs);
        const cachedProfile =
          analysis.status === "excluded" && analysis.reason === "stale-history"
            ? null
            : createCachedUpcomingProfile(analysis, nowMs);
        results[index] = { id: item.id, analysis };
        if (cachedProfile) cacheUpdates[String(item.id)] = cachedProfile;
        onEntry?.(results[index]!);
      }
    } catch (error) {
      for (const index of batchIndices) {
        const item = items[index]!;
        results[index] = {
          id: item.id,
          error: error instanceof Error ? error.message : "Price history request failed",
        };
        onEntry?.(results[index]!);
      }
    }
  }
  return { entries: results, cacheUpdates };
}

export const Route = createFileRoute("/time-arbitrage")({
  head: () => ({
    meta: [
      { title: "OSRS Time-Arbitrage Screener — Flipstone" },
      {
        name: "description",
        content:
          "Screen historical OSRS Grand Exchange buy and sell windows against latest instant-buy and instant-sell transaction snapshots and separate seven-day validation.",
      },
      { property: "og:title", content: "OSRS Time-Arbitrage Screener" },
      {
        property: "og:description",
        content:
          "Historical hourly patterns, latest transaction snapshots, and separate seven-day validation.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(marketQuery),
  component: TimeArbitragePage,
  errorComponent: TimeArbitrageError,
});

function TimeArbitrageError({ error }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="p-10 text-center">
      Couldn't load market data:{" "}
      {error instanceof Error ? error.message : "Price source unavailable"}{" "}
      <Button variant="ghost" onClick={() => router.invalidate()}>
        Retry
      </Button>
    </div>
  );
}

function TimeArbitragePage() {
  const { data } = useSuspenseQuery(marketQuery);
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<MarketItem | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [plannedQuantities, setPlannedQuantities] = useState<Record<number, number>>({});
  const [strategy, setStrategy] = useState<OpportunityStrategy>("upcoming");
  const [sortBy, setSortBy] = useState<OpportunitySort>("soonest");
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [timeZone, setTimeZone] = useState("UTC");
  const [locale, setLocale] = useState("en-GB");
  const [profileCache, setProfileCache] = useState<UpcomingProfileCache>({});
  const [profileCacheReady, setProfileCacheReady] = useState(false);
  const [cacheError, setCacheError] = useState("");
  const [scanProgress, setScanProgress] = useState<UpcomingScanProgress | null>(null);
  const [filters, setFilters] = useState(() => {
    const initial = emptyFilters();
    return initial;
  });

  useEffect(() => {
    const updateTime = () => setNowMs(Date.now());
    updateTime();
    const interval = window.setInterval(updateTime, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const resolved = Intl.DateTimeFormat().resolvedOptions();
    setTimeZone(resolved.timeZone || "UTC");
    setLocale(resolved.locale || "en-GB");
  }, []);

  useEffect(() => {
    try {
      setProfileCache(parseUpcomingProfileCache(localStorage.getItem(TIME_ARBITRAGE_CACHE_KEY)));
    } catch {
      setCacheError("Browser storage is unavailable; hourly profiles will not persist.");
    }
    setProfileCacheReady(true);
  }, []);

  useEffect(() => {
    if (!profileCacheReady || cacheError) return;
    try {
      localStorage.setItem(TIME_ARBITRAGE_CACHE_KEY, serializeUpcomingProfileCache(profileCache));
    } catch {
      setCacheError("Browser storage is unavailable; hourly profiles will not persist.");
    }
  }, [profileCache, profileCacheReady, cacheError]);

  const localContext = useMemo(
    () => (nowMs == null ? null : getLocalTimeContext(nowMs, timeZone)),
    [nowMs, timeZone],
  );
  const cashRange = filters.ranges["cash"];
  const cashMax = cashRange?.max ?? "";
  const cashMin = cashRange?.min ?? "";
  const parsedCash = rangeBound(cashMax) ?? rangeBound(cashMin);
  const cashInvalid =
    (cashMax.trim() !== "" && rangeBound(cashMax) == null) ||
    (cashMin.trim() !== "" && rangeBound(cashMin) == null) ||
    (parsedCash != null && parsedCash < 0);
  const cash = cashInvalid || parsedCash == null ? null : Math.floor(parsedCash);
  const searchResults = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (term.length < 2) return [];
    return data.items.filter((item) => item.name.toLowerCase().includes(term)).slice(0, 8);
  }, [data.items, query]);
  const candidates = useMemo(() => prefilterUpcomingCandidates(data.items), [data.items]);
  const candidateIds = useMemo(
    () => candidates.map((item) => item.id).sort((a, b) => a - b),
    [candidates],
  );
  const scanProgressKey = JSON.stringify(candidateIds);
  const cachedPreview = useMemo<UpcomingScanResult>(
    () => ({
      entries: candidates.flatMap((item) => {
        const cached = profileCache[String(item.id)];
        return cached && cached.expiresAt > (nowMs ?? Date.now())
          ? [{ id: item.id, analysis: cached.analysis }]
          : [];
      }),
      cacheUpdates: {},
    }),
    [candidates, profileCache, nowMs],
  );
  const upcomingScan = useQuery({
    queryKey: ["time-arbitrage-upcoming", candidateIds],
    queryFn: () =>
      loadUpcomingProfiles(candidates, queryClient, nowMs ?? Date.now(), profileCache, (entry) => {
        setScanProgress((current) => {
          const entries =
            current?.key === scanProgressKey
              ? current.entries.filter((existing) => existing.id !== entry.id)
              : [];
          return { key: scanProgressKey, entries: [...entries, entry] };
        });
      }),
    enabled: profileCacheReady && localContext != null && candidates.length > 0,
    staleTime: TIME_ARBITRAGE_CACHE_TTL,
    ...(profileCacheReady ? { placeholderData: cachedPreview } : {}),
  });
  useEffect(() => {
    const updates = upcomingScan.data?.cacheUpdates;
    if (updates && Object.keys(updates).length > 0)
      setProfileCache((current) => ({ ...current, ...updates }));
  }, [upcomingScan.data]);
  const scanEntries = useMemo(() => {
    const entriesById = new Map(
      (upcomingScan.data?.entries ?? []).map((entry) => [entry.id, entry]),
    );
    if (scanProgress?.key === scanProgressKey)
      for (const entry of scanProgress.entries) entriesById.set(entry.id, entry);
    return candidateIds.flatMap((id) => {
      const entry = entriesById.get(id);
      return entry ? [entry] : [];
    });
  }, [upcomingScan.data, scanProgress, scanProgressKey, candidateIds]);
  const itemById = useMemo(() => new Map(data.items.map((item) => [item.id, item])), [data.items]);
  const rankedSuggestions = useMemo(() => {
    if (scanEntries.length === 0 || nowMs == null) return [];
    return rankUpcomingSuggestions(
      scanEntries.flatMap((entry) => {
        const item = itemById.get(entry.id);
        if (!item || !entry.analysis) return [];
        return [
          {
            id: item.id,
            name: item.name,
            icon: item.icon,
            members: item.members,
            dailyVolume: item.highVol + item.lowVol,
            limit: item.limit,
            analysis: entry.analysis,
            recentVolume: item.recentVolume ?? null,
            recentHigh: item.recentHigh ?? null,
            recentLow: item.recentLow ?? null,
            highTime: item.highTime,
            lowTime: item.lowTime,
            ...mapLatestInstantTransactions(item),
          },
        ];
      }),
      nowMs,
      cash,
    );
  }, [scanEntries, nowMs, itemById, cash]);
  const visibleSuggestions = useMemo(() => {
    if (cashInvalid) return [];
    const opportunityRanges = Object.fromEntries(
      Object.entries(filters.ranges).filter(([key]) => key !== "cash"),
    );
    const filtered = rankedSuggestions.filter((entry) => {
      const holdingHours = (entry.profile.sellHourUtc - entry.profile.buyHourUtc + 24) % 24;
      const strategyMatches =
        strategy === "all" ||
        (strategy === "upcoming" && entry.hoursUntilBuy > 0) ||
        (strategy === "now" && entry.hoursUntilBuy === 0) ||
        (strategy === "strong" && entry.profile.positiveDays >= 6);
      return (
        strategyMatches &&
        matchesMembership(entry.members, filters.membership) &&
        matchesRanges(
          {
            profit: entry.profile.netProfitGp,
            roi: entry.profile.roiPercent,
            volume: entry.dailyVolume,
            holdingHours,
            windowHours: entry.hoursUntilBuy,
          },
          opportunityRanges,
        )
      );
    });
    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortBy === "profit") {
        const quantityFor = (entry: UpcomingSuggestion) =>
          calculateUpcomingTradePlan(
            entry.profile,
            entry.limit,
            cash,
            plannedQuantities[entry.id] ?? entry.estimatedQuantity,
          ).estimatedNetProfitGp;
        return quantityFor(b) - quantityFor(a);
      }
      if (sortBy === "roi") return b.profile.roiPercent - a.profile.roiPercent;
      if (sortBy === "volume") return b.dailyVolume - a.dailyVolume;
      if (sortBy === "validation")
        return (
          b.profile.positiveDays - a.profile.positiveDays ||
          b.profile.validationMeanNetGp - a.profile.validationMeanNetGp
        );
      return a.hoursUntilBuy - b.hoursUntilBuy;
    });
    return sorted;
  }, [rankedSuggestions, cashInvalid, filters, strategy, sortBy, plannedQuantities, cash]);
  const scanSummary = useMemo(() => {
    const counts = {
      validated: scanEntries.filter((entry) => entry.analysis?.status === "ready").length,
      insufficientHistory: scanEntries.filter(
        (entry) =>
          entry.analysis?.status === "excluded" && entry.analysis.reason === "insufficient-history",
      ).length,
      failedValidation: scanEntries.filter(
        (entry) =>
          entry.analysis?.status === "excluded" &&
          entry.analysis.reason === "no-profitable-validation",
      ).length,
      stale: scanEntries.filter(
        (entry) =>
          entry.analysis?.status === "excluded" && entry.analysis.reason === "stale-history",
      ).length,
      failedTraining: scanEntries.filter(
        (entry) =>
          entry.analysis?.status === "excluded" &&
          entry.analysis.reason === "no-profitable-training-pattern",
      ).length,
      unavailable: scanEntries.filter(
        (entry) =>
          entry.error != null ||
          (entry.analysis?.status === "excluded" && entry.analysis.reason === "no-hourly-pattern"),
      ).length,
    };
    return { ...counts, completed: scanEntries.length };
  }, [scanEntries]);
  const cachedCandidateCount = candidates.filter((item) => {
    const cached = profileCache[String(item.id)];
    return cached != null && cached.expiresAt > (nowMs ?? Date.now());
  }).length;
  const progressPercent =
    candidates.length === 0
      ? 0
      : Math.min(100, Math.round((scanSummary.completed / candidates.length) * 100));
  const bankrollPlan = useMemo(
    () => (cash == null ? null : allocateUpcomingBankroll(visibleSuggestions, cash)),
    [visibleSuggestions, cash],
  );
  const series = useQuery({ ...historyQuery(selected?.id ?? 1), enabled: selected != null });
  const analysis = useMemo(
    () => (selected && series.data ? analyzeTimeArbitrage(series.data) : null),
    [selected, series.data],
  );

  return (
    <main className="mx-auto w-full max-w-[1920px] px-4 py-8">
      <header className="mb-6">
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase text-gold">
          <Clock3 className="h-4 w-4" />
          Historical patterns · latest transaction snapshots
        </div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Time-Arbitrage Screener</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          Find historically cheaper buying windows and stronger selling windows, then compare that
          plan with the latest instant-buy and instant-sell transaction prices. These are snapshots
          of recent transactions, not standing executable prices. Historical targets are estimates,
          not executable prices; the seven-day validation period is kept separate from training.
        </p>
      </header>

      <section
        aria-labelledby="upcoming-suggestions-title"
        className="mb-5 rounded-lg border border-border bg-card p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock3 className="h-4 w-4 text-gold" aria-hidden="true" />
            <h2 id="upcoming-suggestions-title" className="font-semibold">
              Historical opportunities
            </h2>
          </div>
          {nowMs != null && (
            <span className="text-xs text-muted-foreground">
              Local time: {formatLocalArbitrageTime(nowMs, timeZone, locale, true)} ({timeZone})
            </span>
          )}
        </div>
        {localContext ? (
          <p role="status" className="mt-2 text-sm text-muted-foreground">
            Your local context: {formatLocalTimeContext(localContext, locale)} (
            {localContext.timeZone}).
          </p>
        ) : (
          <p role="status" className="mt-2 text-sm text-muted-foreground">
            Detecting your browser’s local time…
          </p>
        )}
        <p className="mt-2 max-w-4xl text-xs leading-relaxed text-muted-foreground">
          Only items with at least 5,000 units of known observed volume/day, a 24h average price of
          at least 500 gp, and a known 4h limit are scanned. Training medians use avgLowPrice for
          the target buy and avgHighPrice for the target sell, at least two UTC hours apart. Planned
          quantity is capped by cash, the known 4h limit, and observed buy-hour volume. Net profit
          includes the 2% GE tax (floored per item, exempt below 50 gp, capped at 5M). Seven-day
          validation requires at least 5 profitable days and positive total net.
        </p>
        <p className="mt-2 max-w-4xl text-xs leading-relaxed text-muted-foreground">
          The training period uses history before the latest seven complete UTC days. Each hourly
          target requires at least eight observations. Sparse or stale history is excluded with a
          reason, not treated as zero-priced or unprofitable.
        </p>
        <p className="mt-2 max-w-4xl text-xs leading-relaxed text-muted-foreground">
          Recent five-minute activity, the latest observed trade time, and validation-hour volume
          are evidence only; none is a fill probability. Downside uses the worst and lower-quartile
          validation outcomes. Weekday signals need 84 training days plus 28 separate holdout days;
          month-of-year signals need a year for training and a separate year for validation. Only
          matching directions in both periods affect rank.
        </p>
        {cacheError && (
          <p role="status" className="mt-2 text-xs text-gold">
            {cacheError}
          </p>
        )}
        {cashInvalid && (
          <p role="alert" className="mt-2 text-xs text-down">
            Enter a non-negative cash stack.
          </p>
        )}

        <div className="border-y border-border py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-20 shrink-0 text-xs font-semibold text-muted-foreground">
              Strategy
            </span>
            {(
              [
                ["All", "all"],
                ["Upcoming Buy Windows", "upcoming"],
                ["Buy Window Now", "now"],
                ["Historically Strong Patterns", "strong"],
              ] as const
            ).map(([label, choice]) => (
              <Button
                key={choice}
                size="sm"
                variant={strategy === choice ? "secondary" : "ghost"}
                aria-pressed={strategy === choice}
                onClick={() => setStrategy(choice)}
                className={`h-10 rounded-full px-3 text-xs ${strategy === choice ? "text-gold" : "text-muted-foreground"}`}
              >
                {label}
              </Button>
            ))}
            <span className="text-xs text-muted-foreground">
              Strong patterns have at least 6 positive days in the separate 7-day validation.
            </span>
          </div>
        </div>
        <ListFilters
          value={filters}
          onChange={setFilters}
          fields={UPCOMING_FILTER_FIELDS}
          presets={UPCOMING_FILTER_PRESETS}
          count={visibleSuggestions.length}
          showProfitable={false}
        />
        <div className="flex flex-wrap items-center gap-3 border-b border-border py-3">
          <label
            htmlFor="time-arbitrage-sort"
            className="w-20 text-xs font-semibold text-muted-foreground"
          >
            Sorting
          </label>
          <select
            id="time-arbitrage-sort"
            aria-label="Sort opportunities"
            value={sortBy}
            onChange={(event) => setSortBy(event.target.value as OpportunitySort)}
            className="h-10 max-w-full rounded-md border border-input bg-card px-3 text-sm text-foreground"
          >
            <option value="soonest">Soonest Buy Window</option>
            <option value="profit">Highest Estimated Total Profit</option>
            <option value="roi">Highest ROI</option>
            <option value="volume">Highest Volume</option>
            <option value="validation">Strongest Historical Validation</option>
          </select>
          <span className="text-xs text-muted-foreground">
            {visibleSuggestions.length.toLocaleString()} matching patterns
          </span>
        </div>

        <p className="mt-3 text-xs text-muted-foreground">
          {candidates.length.toLocaleString()} eligible items ·{" "}
          {cachedCandidateCount.toLocaleString()} cached analyses (1h TTL) · history requests are
          sent in batches of {TIMESERIES_BATCH_SIZE} with at most {TIMESERIES_BATCH_CONCURRENCY}{" "}
          Wiki calls in parallel
        </p>
        {localContext && candidates.length === 0 && (
          <p role="status" className="mt-4 text-sm text-muted-foreground">
            No items meet the current price, volume, and buy-limit thresholds.
          </p>
        )}
        {upcomingScan.isFetching && (
          <div role="status" className="mt-4 space-y-2 text-sm text-muted-foreground">
            <p>
              {scanSummary.completed} of {candidates.length} histories checked
              {visibleSuggestions.length === 0
                ? "; no checked items currently match these filters."
                : `; ${visibleSuggestions.length} currently match these filters.`}
            </p>
            <div
              role="progressbar"
              aria-label="Hourly history scan progress"
              aria-valuemin={0}
              aria-valuemax={candidates.length}
              aria-valuenow={scanSummary.completed}
              className="h-2 overflow-hidden rounded bg-muted"
            >
              <div
                className="h-full bg-gold transition-[width]"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        )}
        {upcomingScan.isError && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-down/40 bg-down/10 p-3 text-sm"
          >
            Upcoming suggestions could not be loaded.{" "}
            <Button
              variant="ghost"
              size="sm"
              className="text-gold underline"
              onClick={() => upcomingScan.refetch()}
            >
              Retry
            </Button>
          </div>
        )}
        {scanSummary.unavailable > 0 && (
          <p role="status" className="mt-3 text-xs text-muted-foreground">
            Hourly history was unavailable for {scanSummary.unavailable} item(s); those requests
            remain uncached.{" "}
            <Button
              variant="ghost"
              size="sm"
              className="h-auto p-0 text-gold underline"
              onClick={() => upcomingScan.refetch()}
            >
              Retry unavailable histories
            </Button>
          </p>
        )}
        {scanSummary.stale > 0 && (
          <p role="status" className="mt-3 text-xs text-gold">
            {scanSummary.stale} item(s) had stale hourly history and were excluded. Stale results
            are not cached, so you can retry to check for refreshed observations.{" "}
            <Button
              variant="ghost"
              size="sm"
              className="h-auto p-0 text-gold underline"
              onClick={() => upcomingScan.refetch()}
            >
              Retry stale histories
            </Button>
          </p>
        )}
        {scanEntries.length > 0 && visibleSuggestions.length > 0 && (
          <div
            role="region"
            aria-label="Time-arbitrage opportunities table"
            tabIndex={0}
            className="mt-4 w-full max-w-full overflow-x-auto rounded-md border border-border"
          >
            <table className="w-full min-w-[2250px] border-separate border-spacing-0 text-sm">
              <caption className="sr-only">
                Historical time-arbitrage opportunities and latest transaction snapshots
              </caption>
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  {[
                    "Item",
                    "Latest Instant-Buy",
                    "Latest Instant-Sell",
                    "Historical Target Buy",
                    "Historical Target Sell",
                    "Next Buy / Sell Window",
                    "Until Buy",
                    "Planned Hold",
                    "Est. Net / item",
                    "ROI",
                    "Known 4h Limit",
                    "Observed Daily Volume",
                    "Affordable Qty",
                    "Est. Total Net",
                    "7d Validation",
                    "History Freshness",
                  ].map((heading) => (
                    <th
                      key={heading}
                      scope="col"
                      className={`px-3 py-3 text-left font-medium ${heading === "Item" ? "sticky left-0 z-10 w-32 min-w-32 max-w-32 bg-muted sm:w-56 sm:min-w-56 sm:max-w-none" : heading === "History Freshness" ? "w-40 min-w-40 max-w-40 whitespace-normal [overflow-wrap:anywhere] sm:w-auto sm:min-w-0 sm:max-w-none sm:whitespace-nowrap" : ""}`}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleSuggestions.map((entry) => {
                  const window = upcomingTradeWindow(
                    entry.profile.buyHourUtc,
                    entry.profile.sellHourUtc,
                    nowMs ?? Date.now(),
                  );
                  const quantity = plannedQuantities[entry.id] ?? entry.estimatedQuantity;
                  const tradePlan = calculateUpcomingTradePlan(
                    entry.profile,
                    entry.limit,
                    cash,
                    quantity,
                  );
                  return (
                    <Fragment key={entry.id}>
                      <tr
                        key={entry.id}
                        className="border-t border-border/60 odd:bg-muted/20 hover:bg-accent/50"
                      >
                        <td className="sticky left-0 z-[1] w-32 min-w-32 max-w-32 bg-card px-3 py-3 sm:w-56 sm:min-w-56 sm:max-w-none">
                          <div className="flex min-w-0 items-center gap-2">
                            <img
                              src={iconUrl(entry.icon)}
                              alt=""
                              className="h-7 w-7 shrink-0 object-contain"
                            />
                            <a
                              href={`/item/${slugify(entry.name)}`}
                              className="min-w-0 font-medium text-gold hover:underline [overflow-wrap:anywhere]"
                            >
                              {entry.name}
                            </a>
                          </div>
                          <div className="ml-0 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground sm:ml-9 sm:flex-nowrap">
                            <span>{entry.members ? "Members" : "F2P"}</span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-expanded={expandedId === entry.id}
                              aria-controls={`trade-plan-${entry.id}`}
                              onClick={() =>
                                setExpandedId((current) => (current === entry.id ? null : entry.id))
                              }
                              className="h-auto p-0 text-[10px] text-gold underline"
                            >
                              {expandedId === entry.id ? "Hide plan" : "Trade plan"}
                            </Button>
                          </div>
                        </td>
                        <LatestTransactionCell
                          price={entry.latestInstantBuyGp}
                          timestamp={entry.latestInstantBuyTime}
                          nowMs={nowMs}
                          timeZone={timeZone}
                          locale={locale}
                          label="Latest instant-buy transaction price"
                        />
                        <LatestTransactionCell
                          price={entry.latestInstantSellGp}
                          timestamp={entry.latestInstantSellTime}
                          nowMs={nowMs}
                          timeZone={timeZone}
                          locale={locale}
                          label="Latest instant-sell transaction price"
                        />
                        <td className="whitespace-nowrap px-3 py-3 font-mono">
                          {fmt(entry.profile.targetBuyGp)} gp
                          <span className="mt-1 block text-xs text-muted-foreground">
                            Historical target
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono">
                          {fmt(entry.profile.targetSellGp)} gp
                          <span className="mt-1 block text-xs text-muted-foreground">
                            Historical target
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span className="block">
                            {window.hoursUntilBuy === 0
                              ? "Buy window now"
                              : `Buy ${formatLocalArbitrageTime(window.buyAtMs, timeZone, locale)}`}
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            Sell {formatLocalArbitrageTime(window.sellAtMs, timeZone, locale)} ·{" "}
                            {timeZone}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          {window.hoursUntilBuy === 0 ? "Now" : `${window.hoursUntilBuy}h`}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          {window.holdingHours}h planned
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-up">
                          {fmt(entry.profile.netProfitGp)} gp
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono">
                          {entry.profile.roiPercent.toFixed(1)}%
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono">
                          {entry.limit.toLocaleString()} items
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono">
                          {entry.dailyVolume.toLocaleString()} items
                          <span className="mt-1 block text-xs text-muted-foreground">
                            24h observed
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono">
                          {tradePlan.quantity.toLocaleString()} items
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-up">
                          {fmt(tradePlan.estimatedNetProfitGp)} gp
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          {entry.profile.positiveDays}/7 positive days
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {entry.profile.validationSamples} matched ·{" "}
                            {fmt(entry.profile.validationMeanNetGp)} gp/window
                          </span>
                        </td>
                        <td className="w-40 min-w-40 max-w-40 whitespace-normal px-3 py-3 text-xs [overflow-wrap:anywhere] sm:w-auto sm:min-w-0 sm:max-w-none sm:whitespace-nowrap">
                          {formatTradeAge(Date.parse(entry.profile.historyUpdatedAt) / 1000, nowMs)}
                          <span className="mt-1 block text-muted-foreground">
                            {formatLocalArbitrageTime(
                              Date.parse(entry.profile.historyUpdatedAt),
                              timeZone,
                              locale,
                              true,
                            )}{" "}
                            ({timeZone})
                          </span>
                        </td>
                      </tr>
                      {expandedId === entry.id && (
                        <tr key={`${entry.id}-plan`}>
                          <td
                            id={`trade-plan-${entry.id}`}
                            colSpan={16}
                            className="bg-background p-3 sm:p-5"
                          >
                            <TradePlan
                              entry={entry}
                              cashGp={cash}
                              nowMs={nowMs}
                              timeZone={timeZone}
                              locale={locale}
                              requestedQuantity={quantity}
                              onQuantityChange={(next) =>
                                setPlannedQuantities((current) => ({
                                  ...current,
                                  [entry.id]: next,
                                }))
                              }
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {cash != null && bankrollPlan && (
          <div
            role="region"
            aria-label="Illustrative bankroll allocation"
            className="mt-4 rounded-md border border-border bg-background/50 p-4"
          >
            <h3 className="font-semibold">Illustrative bankroll plan</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Evenly splits the selected stack across up to four top-ranked visible opportunities.
              Per-item quantity remains capped by the historical volume estimate and GE 4h limit.
            </p>
            {bankrollPlan.allocations.length > 0 ? (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {bankrollPlan.allocations.map((allocation) => (
                  <div key={allocation.id} className="rounded border border-border/70 p-3 text-sm">
                    <span className="font-medium">{allocation.name}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {allocation.quantity.toLocaleString()} items · {fmt(allocation.cashUsedGp)} gp
                      reserved
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      P25 historical net scenario: {fmt(allocation.conservativeNetGp)} gp
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                No visible opportunity fits within an equal share of this stack.
              </p>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              Unallocated: {fmt(bankrollPlan.unallocatedGp)} gp. This is a planning aid only; it
              does not reserve offers or predict fills/earnings.
            </p>
          </div>
        )}
        {!upcomingScan.isFetching && upcomingScan.data && visibleSuggestions.length === 0 && (
          <p role="status" className="mt-4 text-sm text-muted-foreground">
            {scanSummary.validated > 0
              ? `${scanSummary.validated} item(s) passed historical validation, but none match the current strategy and filters. Try All under Strategy or Reset all to broaden the results.`
              : `No items passed historical validation in this scan. ${scanSummary.insufficientHistory} had insufficient hourly history, ${scanSummary.failedTraining} had no positive training pattern, ${scanSummary.failedValidation} failed the 5-of-7 profitable-day and positive-net test, ${scanSummary.stale} had stale history, and ${scanSummary.unavailable} had no supported hourly pattern or unavailable history. Missing history is not treated as an unprofitable signal.`}
          </p>
        )}
        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
          Historical scenarios only: hourly averages are not executable quotes, observed volume is
          not guaranteed liquidity, and estimates do not guarantee fills or earnings. Expand a Trade
          plan for hourly observations and the separate validation results; use item search below
          for the additional two-period hourly analyzer.
        </p>
      </section>

      <section className="mb-5 rounded-lg border border-border bg-card p-4">
        <label htmlFor="arbitrage-item-search" className="mb-2 block text-sm font-medium">
          Choose an item to analyze
        </label>
        <div className="relative max-w-xl">
          <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <input
            id="arbitrage-item-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search item names…"
            autoComplete="off"
            className="h-10 w-full rounded-md border border-input bg-background pl-10 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
          />
          {searchResults.length > 0 && (
            <div
              role="listbox"
              aria-label="Matching items"
              className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-border bg-popover shadow-lg"
            >
              {searchResults.map((item) => (
                <button
                  type="button"
                  role="option"
                  aria-selected={selected?.id === item.id}
                  key={item.id}
                  onClick={() => {
                    setSelected(item);
                    setQuery("");
                  }}
                  className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent"
                >
                  <img src={iconUrl(item.icon)} alt="" className="h-6 w-6 object-contain" />
                  <span>{item.name}</span>
                  <span className="ml-auto text-xs text-muted-foreground">ID {item.id}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {selected && (
          <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
            <img src={iconUrl(selected.icon)} alt="" className="h-6 w-6 object-contain" />
            <span className="font-medium text-foreground">{selected.name}</span>
            <span>· item {selected.id}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSelected(null);
                setQuery("");
              }}
            >
              Change
            </Button>
          </div>
        )}
      </section>

      {!selected && (
        <div
          role="status"
          className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground"
        >
          Search for an item to inspect its available hourly price history. No opportunity is
          assumed until its data is analyzed.
        </div>
      )}
      {selected && series.isLoading && (
        <div
          role="status"
          className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground"
        >
          Loading hourly history for {selected.name}…
        </div>
      )}
      {selected && series.isError && (
        <div role="alert" className="rounded-lg border border-down/40 bg-down/10 p-4 text-sm">
          Hourly history could not be loaded.{" "}
          <Button variant="ghost" onClick={() => series.refetch()} className="text-gold underline">
            Retry
          </Button>
        </div>
      )}
      {selected && analysis && (
        <AnalysisPanel
          item={selected}
          analysis={analysis}
          nowMs={nowMs ?? Date.now()}
          timeZone={timeZone}
          locale={locale}
        />
      )}
    </main>
  );
}

function LatestTransactionCell({
  price,
  timestamp,
  nowMs,
  timeZone,
  locale,
  label,
}: {
  price: number | null;
  timestamp: number | null;
  nowMs: number | null;
  timeZone: string;
  locale: string;
  label: string;
}) {
  const validTimestamp =
    timestamp != null && Number.isFinite(timestamp) && timestamp > 0 ? timestamp : null;
  return (
    <td className="whitespace-nowrap px-3 py-3 font-mono">
      {price != null && Number.isFinite(price) && price > 0 ? `${fmt(price)} gp` : "unknown"}
      <span className="mt-1 block font-sans text-xs text-muted-foreground">
        {validTimestamp == null
          ? "Transaction time unknown"
          : `${formatLocalArbitrageTime(validTimestamp * 1000, timeZone, locale, true)} · ${formatTradeAge(validTimestamp, nowMs)} (${timeZone})`}
      </span>
      <span className="sr-only">{label}</span>
    </td>
  );
}

function TradePlan({
  entry,
  cashGp,
  nowMs,
  timeZone,
  locale,
  requestedQuantity,
  onQuantityChange,
}: {
  entry: UpcomingSuggestion;
  cashGp: number | null;
  nowMs: number | null;
  timeZone: string;
  locale: string;
  requestedQuantity: number;
  onQuantityChange: (quantity: number) => void;
}) {
  const { profile } = entry;
  const plan = calculateUpcomingTradePlan(profile, entry.limit, cashGp, requestedQuantity);
  const knownValidationVolumes = profile.validationBuyHourVolumes.filter(
    (volume): volume is number => volume != null && Number.isFinite(volume),
  );
  const validationVolumeCoverage =
    plan.quantity > 0
      ? knownValidationVolumes.filter((volume) => volume >= plan.quantity).length
      : 0;
  const latestPriceCheck = evaluateLatestInstantPriceCheck(
    entry,
    profile.targetBuyGp,
    profile.targetSellGp,
  );
  const transactionTimestamps = [entry.latestInstantBuyTime, entry.latestInstantSellTime].filter(
    (timestamp): timestamp is number =>
      timestamp != null && Number.isFinite(timestamp) && timestamp > 0,
  );
  const transactionsStale =
    nowMs != null &&
    transactionTimestamps.length > 0 &&
    transactionTimestamps.some((timestamp) => nowMs - timestamp * 1000 > 60 * 60 * 1000);
  const trainingRange = formatTimeArbitrageRange(
    profile.trainingStart,
    profile.trainingEnd,
    timeZone,
    locale,
  );
  const validationRange = formatTimeArbitrageRange(
    profile.validationStart,
    profile.validationEnd,
    timeZone,
    locale,
  );
  const chartData = profile.hourlyTraining.map((hour) => ({
    hour: `${String(hour.hourUtc).padStart(2, "0")}:00`,
    "Buy target": hour.buyMedianGp,
    "Sell target": hour.sellMedianGp,
  }));
  const window = upcomingTradeWindow(profile.buyHourUtc, profile.sellHourUtc, nowMs ?? Date.now());

  return (
    <section className="space-y-4" aria-label={`${entry.name} expanded trade plan`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="font-semibold">{entry.name} · historical trade plan</h3>
          <p className="text-xs text-muted-foreground">
            Window schedule is not an expected fill or completion time. Targets and observed volume
            are historical evidence only.
          </p>
        </div>
        <span className="text-xs text-muted-foreground">
          Latest history observation:{" "}
          {formatLocalArbitrageTime(Date.parse(profile.historyUpdatedAt), timeZone, locale, true)} (
          {timeZone})
        </span>
      </div>

      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <div className="min-w-0 rounded-md border border-border p-3">
          <h4 className="text-sm font-semibold">Training-period hourly pattern</h4>
          <p className="mt-1 text-xs text-muted-foreground">
            Median hourly prices from {trainingRange}. Each series shows its available observation
            count; missing buckets remain blank.
          </p>
          <div className="mt-3 h-64 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis
                  dataKey="hour"
                  interval={5}
                  tick={{ fontSize: 11 }}
                  stroke="hsl(var(--muted-foreground))"
                />
                <YAxis
                  width={72}
                  tickFormatter={(value: number) => fmt(value, true)}
                  tick={{ fontSize: 11 }}
                  stroke="hsl(var(--muted-foreground))"
                />
                <Tooltip formatter={(value) => `${fmt(Number(value))} gp`} />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="Buy target"
                  stroke="var(--chart-1)"
                  strokeWidth={2}
                  dot={false}
                  connectNulls={false}
                />
                <Line
                  type="monotone"
                  dataKey="Sell target"
                  stroke="var(--chart-2)"
                  strokeWidth={2}
                  dot={false}
                  connectNulls={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="max-h-44 overflow-auto rounded border border-border/70">
            <table className="w-full min-w-[400px] text-xs">
              <thead className="sticky top-0 bg-card text-muted-foreground">
                <tr>
                  <th className="p-2 text-left">UTC hour</th>
                  <th className="p-2 text-right">Buy median / obs.</th>
                  <th className="p-2 text-right">Sell median / obs.</th>
                </tr>
              </thead>
              <tbody>
                {profile.hourlyTraining.map((hour) => (
                  <tr key={hour.hourUtc} className="border-t border-border/50">
                    <td className="p-2 font-mono">{hourLabel(hour.hourUtc)}</td>
                    <td className="p-2 text-right font-mono">
                      {fmt(hour.buyMedianGp)} · {hour.buyObservations}
                    </td>
                    <td className="p-2 text-right font-mono">
                      {fmt(hour.sellMedianGp)} · {hour.sellObservations}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {profile.trainingObservations.toLocaleString()} training observations ·{" "}
            {profile.validationSamples} matched validation windows. Training and validation are
            disjoint; validation did not select the schedule.
          </p>
        </div>

        <div className="space-y-4 rounded-md border border-border p-3">
          <div>
            <h4 className="text-sm font-semibold">Planned quantity and estimates</h4>
            <label className="mt-3 block max-w-xs text-xs text-muted-foreground">
              Chosen quantity (max {plan.maxQuantity.toLocaleString()})
              <input
                type="number"
                min={0}
                max={plan.maxQuantity}
                step={1}
                aria-label="Chosen quantity"
                value={plan.quantity}
                onChange={(event) => onQuantityChange(Number(event.currentTarget.value) || 0)}
                className="mt-1 h-10 w-full rounded-md border border-input bg-card px-3 font-mono text-sm text-foreground"
              />
            </label>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
              <PlanMetric label="Historical buy target" value={`${fmt(profile.targetBuyGp)} gp`} />
              <PlanMetric
                label="Historical sell target"
                value={`${fmt(profile.targetSellGp)} gp`}
              />
              <PlanMetric label="Capital required" value={`${fmt(plan.capitalRequiredGp)} gp`} />
              <PlanMetric
                label="GE tax"
                value={`${fmt(plan.totalGeTaxGp)} gp`}
                note={`${fmt(plan.taxPerItemGp)} gp/item, rounded per item`}
              />
              <PlanMetric label="Est. net / item" value={`${fmt(plan.netProfitPerItemGp)} gp`} />
              <PlanMetric label="Est. total net" value={`${fmt(plan.estimatedNetProfitGp)} gp`} />
              <PlanMetric
                label="Planned holding duration"
                value={`${window.holdingHours} hours`}
                note="Buy-window to sell-window interval; not completion time"
              />
              <PlanMetric
                label="Observed buy-hour volume"
                value={`${fmt(profile.averageBuyHourVolume)} items/hour`}
                note="Historical volume, not guaranteed fills"
              />
              <PlanMetric label="Known 4h limit" value={`${entry.limit.toLocaleString()} items`} />
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">
              Quantity is bounded by cash, the known 4h limit, and the historical buy-hour volume
              estimate. Volume does not guarantee fills.
            </p>
          </div>

          <div className="rounded border border-border/70 bg-background/50 p-3">
            <h4 className="text-sm font-semibold">Latest transaction price check</h4>
            {latestPriceCheck.netAfterTaxGp == null ? (
              <p role="status" className="mt-1 text-sm text-muted-foreground">
                Unknown: one or both latest transaction prices are unavailable, so the historical
                plan cannot be compared with recent instant-buy/sell transactions.
              </p>
            ) : (
              <p
                role="status"
                className={`mt-1 text-sm ${latestPriceCheck.meetsHistoricalTargets && latestPriceCheck.netAfterTaxGp > 0 ? "text-up" : "text-gold"}`}
              >
                {latestPriceCheck.meetsHistoricalTargets && latestPriceCheck.netAfterTaxGp > 0
                  ? "The latest instant-buy and instant-sell transaction prices meet or improve on the historical targets."
                  : "The latest instant-buy/sell transaction prices do not meet both historical target prices."}{" "}
                Latest transaction spread after GE tax: {fmt(latestPriceCheck.netAfterTaxGp)}{" "}
                gp/item.
              </p>
            )}
            {transactionsStale && (
              <p className="mt-1 text-xs text-gold">
                At least one transaction timestamp is over one hour old; treat this snapshot
                comparison as stale.
              </p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              These are latest transaction snapshots, not standing executable prices or evidence
              that offers will fill. Recent 5m volume:{" "}
              {entry.recentVolume == null
                ? "unknown"
                : `${entry.recentVolume.toLocaleString()} items`}
              . Latest trade: {formatTradeAge(entry.lastTradeTimestamp, nowMs)}. This does not
              estimate completion time.
            </p>
          </div>

          <div className="rounded border border-border/70 bg-background/50 p-3">
            <h4 className="text-sm font-semibold">Historical validation (separate period)</h4>
            <p className="mt-1 text-xs text-muted-foreground">
              {validationRange}. The schedule was selected only from the earlier training period (
              {trainingRange}).
            </p>
            <p className="mt-2 text-sm">
              {profile.positiveDays}/7 positive days · {profile.validationSamples} matched windows ·{" "}
              {fmt(profile.validationMeanNetGp)} gp mean net per matched window after tax.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Lower-quartile outcome {fmt(profile.validationLowerQuartileNetGp)} gp/item · worst
              observed day {fmt(profile.worstValidationNetGp)} gp/item · matched-window count is
              sample size, not a fill probability.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Validation buy-hour volume met this chosen quantity in {validationVolumeCoverage}/
              {knownValidationVolumes.length} observed hours; this is volume evidence, not fill
              odds.
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Weekday: {calendarEvidenceLabel(entry.calendarEffects.weekday, "weekday")} · Month:{" "}
              {calendarEvidenceLabel(entry.calendarEffects.month, "month")}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function PlanMetric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="min-w-0 rounded border border-border/60 p-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words font-mono font-semibold">{value}</dd>
      {note && <dd className="mt-1 text-[11px] text-muted-foreground">{note}</dd>}
    </div>
  );
}

function AnalysisPanel({
  item,
  analysis,
  nowMs,
  timeZone,
  locale,
}: {
  item: MarketItem;
  analysis: NonNullable<ReturnType<typeof analyzeTimeArbitrage>>;
  nowMs: number;
  timeZone: string;
  locale: string;
}) {
  if (analysis.status === "insufficient-history") {
    return (
      <div role="status" className="rounded-lg border border-gold/30 bg-gold/5 p-5">
        <h2 className="font-semibold">Not enough hourly history yet</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {item.name} has {analysis.observations.toLocaleString()} eligible hourly observations
          across at most {analysis.availableHours.toLocaleString()} hours. This analysis requires at
          least {analysis.requiredHours} hours to keep its seven-day training and seven-day test
          periods separate.
        </p>
      </div>
    );
  }

  const dates = formatTimeArbitrageRange(
    analysis.trainingStart,
    analysis.testStart,
    timeZone,
    locale,
  );
  const testDates = formatTimeArbitrageRange(
    analysis.testStart,
    analysis.testEnd,
    timeZone,
    locale,
  );

  if (analysis.status === "insufficient-training-pairs") {
    return (
      <div role="status" className="rounded-lg border border-gold/30 bg-gold/5 p-5">
        <h2 className="font-semibold">No reliable training pair</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          At least four matching buy-then-sell hourly windows are required for an hour pair in the
          training period. This item’s available quotes did not provide that coverage.
        </p>
      </div>
    );
  }

  if (analysis.status === "no-positive-pattern") {
    const schedule = formatLocalSchedulePair(
      analysis.bestTraining.buyHourUtc,
      analysis.bestTraining.sellHourUtc,
      nowMs,
      timeZone,
      locale,
    );
    return (
      <div role="status" className="rounded-lg border border-border bg-card p-5">
        <h2 className="font-semibold">No positive training pattern found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The strongest supported pair was {schedule.buy} to {schedule.sell}; it averaged{" "}
          {fmt(analysis.bestTraining.training.meanNetGp)} gp per matched window after tax in the
          training period. No pair was sent forward for evaluation.
        </p>
      </div>
    );
  }

  const { candidate } = analysis;
  if (analysis.status === "insufficient-test-pairs") {
    const schedule = formatLocalSchedulePair(
      candidate.buyHourUtc,
      candidate.sellHourUtc,
      nowMs,
      timeZone,
      locale,
    );
    return (
      <div role="status" className="rounded-lg border border-gold/30 bg-gold/5 p-5">
        <h2 className="font-semibold">Too few later matches to evaluate</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The training period selected {schedule.buy} to {schedule.sell}, but the later period
          contains only {analysis.testSamples} matching windows; at least three are required. No
          holdout average is reported.
        </p>
      </div>
    );
  }

  const schedule = formatLocalSchedulePair(
    candidate.buyHourUtc,
    candidate.sellHourUtc,
    nowMs,
    timeZone,
    locale,
  );
  return (
    <div className="space-y-5">
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-1 flex items-center gap-2 text-sm font-semibold">
          <TrendingUp className="h-4 w-4 text-gold" />
          Historical schedule (local times)
        </div>
        <p className="mb-4 text-xs text-muted-foreground">
          The selected daily UTC schedule is displayed here in {timeZone}: buy at {schedule.buy} and
          sell at {schedule.sell}. Local clock times can shift with daylight saving.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Metric
            label={`Buy time (${timeZone})`}
            value={schedule.buy}
            note={`Mean hourly buy price ${fmt(candidate.training.meanBuyGp)} gp`}
          />
          <Metric
            label={`Sell time (${timeZone})`}
            value={schedule.sell}
            note={`Mean hourly sell price ${fmt(candidate.training.meanSellGp)} gp`}
          />
          <Metric
            label="Training mean net"
            value={`${fmt(candidate.training.meanNetGp)} gp`}
            note={`${candidate.training.samples} matched windows · after GE tax`}
          />
          <Metric
            label="Holdout win rate"
            value={`${((analysis.test.positiveSamples / analysis.test.samples) * 100).toFixed(0)}%`}
            note={`${analysis.test.positiveSamples} of ${analysis.test.samples} observed trades positive`}
          />
          <Metric
            label="Holdout average net / trade"
            value={`${fmt(analysis.test.meanNetGp)} gp`}
            note={`${analysis.test.meanNetReturnPercent.toFixed(1)}% average return after tax`}
          />
          <Metric
            label="Holdout losses over 5%"
            value={`${((analysis.test.lossOverFivePercent / analysis.test.samples) * 100).toFixed(0)}%`}
            note={`${analysis.test.lossOverFivePercent} of ${analysis.test.samples} observed trades`}
          />
          <Metric
            label="Later median net"
            value={`${fmt(analysis.test.medianNetGp)} gp`}
            note="Per matched trade after GE tax"
          />
          <Metric
            label="Out-of-sample period"
            value={testDates}
            note={`UTC observations; displayed in ${timeZone}`}
          />
        </div>
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          Calibration: {dates}. The pair maximizes average after-tax net gp across matched
          buy-then-sell windows in that earlier week. The subsequent week is held out from
          selection.
        </p>
      </section>

      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <h2 className="mb-1 font-semibold">Training-period prices by UTC hour</h2>
        <p className="mb-3 text-xs text-muted-foreground">
          Mean hourly buy and sell prices, computed only from the calibration period. Empty values
          mean no quoted observation. UTC buckets remain the analysis basis; local equivalents
          reflect today’s offset and can differ across daylight-saving changes.
        </p>
        <div className="max-h-[28rem] overflow-auto rounded-md border border-border">
          <table className="w-full min-w-[440px] text-sm">
            <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
              <tr>
                <th className="p-2 text-left font-medium">UTC bucket</th>
                <th className="p-2 text-left font-medium">Local equivalent today</th>
                <th className="p-2 text-right font-medium">Mean buy price</th>
                <th className="p-2 text-right font-medium">Buy obs.</th>
                <th className="p-2 text-right font-medium">Mean sell price</th>
                <th className="p-2 text-right font-medium">Sell obs.</th>
              </tr>
            </thead>
            <tbody>
              {analysis.hourlyTraining.map((hour) => (
                <tr
                  key={hour.hourUtc}
                  className={
                    hour.hourUtc === candidate.buyHourUtc || hour.hourUtc === candidate.sellHourUtc
                      ? "bg-gold/10"
                      : "border-t border-border/60"
                  }
                >
                  <td className="p-2 font-mono">{hourLabel(hour.hourUtc)}</td>
                  <td className="p-2 font-mono">
                    {formatLocalScheduleHour(hour.hourUtc, nowMs, timeZone, locale)}
                  </td>
                  <td className="p-2 text-right font-mono">{fmt(hour.meanBuyGp)}</td>
                  <td className="p-2 text-right font-mono text-muted-foreground">
                    {hour.buyObservations}
                  </td>
                  <td className="p-2 text-right font-mono">{fmt(hour.meanSellGp)}</td>
                  <td className="p-2 text-right font-mono text-muted-foreground">
                    {hour.sellObservations}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <aside className="rounded-lg border border-gold/30 bg-gold/5 p-4 text-xs leading-relaxed text-muted-foreground">
        Historical scenario, not a fill or earnings forecast. Each point is a one-hour average from
        the RuneScape Wiki price series; an hourly bucket is not an executable quote, and this
        calculation assumes one item per matched window with no slippage or liquidity guarantee. Net
        gp subtracts the current GE sales-tax rule (2%, floored per item, exempt below 50 gp, capped
        at 5M gp). Only the later-week matched observations are reported as the holdout result.
      </aside>
    </div>
  );
}

function Metric({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="min-w-0 rounded-md border border-border/70 bg-background/50 p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 break-words font-mono text-lg font-semibold">{value}</div>
      <div className="mt-1 text-xs text-muted-foreground">{note}</div>
    </div>
  );
}

function hourLabel(hour: number) {
  return `${String(hour).padStart(2, "0")}:00`;
}

function formatLocalScheduleHour(hourUtc: number, nowMs: number, timeZone: string, locale: string) {
  return formatLocalArbitrageTime(upcomingUtcHourTimestamp(hourUtc, nowMs), timeZone, locale);
}

function formatLocalSchedulePair(
  buyHourUtc: number,
  sellHourUtc: number,
  nowMs: number,
  timeZone: string,
  locale: string,
) {
  const buyAt = upcomingUtcHourTimestamp(buyHourUtc, nowMs);
  const hoursAfterBuy = (sellHourUtc - buyHourUtc + 24) % 24;
  return {
    buy: formatLocalArbitrageTime(buyAt, timeZone, locale),
    sell: formatLocalArbitrageTime(buyAt + hoursAfterBuy * 60 * 60 * 1000, timeZone, locale),
  };
}

function formatTradeAge(timestamp: number | null, nowMs: number | null) {
  if (timestamp == null || nowMs == null) return "unknown";
  const ageMinutes = Math.max(0, Math.floor((nowMs - timestamp * 1000) / 60_000));
  if (ageMinutes < 60) return `${ageMinutes}m ago`;
  const ageHours = Math.floor(ageMinutes / 60);
  if (ageHours < 48) return `${ageHours}h ago`;
  return `${Math.floor(ageHours / 24)}d ago`;
}

function calendarEvidenceLabel(
  evidence: {
    bucket: number;
    status: string;
    trainingSamples: number;
    validationSamples: number;
  } | null,
  period: "weekday" | "month",
) {
  if (!evidence) return "unknown";
  const bucketLabel =
    period === "weekday"
      ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][evidence.bucket]
      : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][
          evidence.bucket
        ];
  if (evidence.status === "supported-positive") return `${bucketLabel}: higher in both periods`;
  if (evidence.status === "supported-negative") return `${bucketLabel}: lower in both periods`;
  if (evidence.status === "unconfirmed") return `${bucketLabel}: not confirmed by holdout`;
  return `${bucketLabel}: insufficient (${evidence.trainingSamples} train / ${evidence.validationSamples} holdout)`;
}
