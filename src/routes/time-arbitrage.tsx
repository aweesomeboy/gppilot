import { useQuery, useQueryClient, useSuspenseQuery, queryOptions } from "@tanstack/react-query";
import { createFileRoute, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Clock3, Search, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ListFilters, type FilterField, type FilterPreset } from "@/components/ListFilters";
import { fmt, iconUrl, marketQuery } from "@/lib/osrs";
import { getTimeseries, getTimeseriesBatch, type TimeseriesBatchEntry } from "@/lib/osrs.functions";
import { TIMESERIES_BATCH_CONCURRENCY, TIMESERIES_BATCH_SIZE } from "@/lib/time-series-batch";
import { emptyFilters, matchesMembership, matchesRanges, rangeBound } from "@/lib/list-filters";
import {
  allocateUpcomingBankroll,
  analyzeUpcomingArbitrage,
  analyzeTimeArbitrage,
  formatLocalArbitrageTime,
  formatLocalTimeContext,
  formatTimeArbitrageRange,
  formatUpcomingTimingLabel,
  getLocalTimeContext,
  prefilterUpcomingCandidates,
  rankUpcomingSuggestions,
  upcomingUtcHourTimestamp,
  type UpcomingAnalysis,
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
  { key: "winRate", label: "Min Win Rate", unit: "/7" },
  { key: "windowHours", label: "Window Timing", unit: "hours" },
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
    key: "winRate",
    label: "Min Win Rate",
    side: "min",
    options: [
      ["5/7", "5"],
      ["6/7", "6"],
      ["7/7", "7"],
    ],
  },
  {
    key: "windowHours",
    label: "Window Timing",
    side: "max",
    options: [
      ["Next 3 Hours", "3"],
      ["Next 6 Hours", "6"],
      ["All 24h", "24"],
    ],
  },
];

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
        const cachedProfile = createCachedUpcomingProfile(analysis, nowMs);
        results[index] = { id: item.id, analysis };
        cacheUpdates[String(item.id)] = cachedProfile;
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
      { title: "OSRS Upcoming Time-Arbitrage Suggestions — Flipstone" },
      {
        name: "description",
        content:
          "Browse upcoming OSRS Grand Exchange buy windows backed by median hourly prices and seven-day validation.",
      },
      { property: "og:title", content: "OSRS Upcoming Time-Arbitrage Suggestions" },
      {
        property: "og:description",
        content: "Historically measured hourly buy windows with seven-day validation.",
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
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [timeZone, setTimeZone] = useState("UTC");
  const [locale, setLocale] = useState("en-GB");
  const [profileCache, setProfileCache] = useState<UpcomingProfileCache>({});
  const [profileCacheReady, setProfileCacheReady] = useState(false);
  const [cacheError, setCacheError] = useState("");
  const [scanProgress, setScanProgress] = useState<UpcomingScanProgress | null>(null);
  const [filters, setFilters] = useState(() => {
    const initial = emptyFilters();
    initial.ranges = {
      winRate: { min: "5", max: "" },
      windowHours: { min: "", max: "3" },
    };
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
    return rankedSuggestions.filter(
      (entry) =>
        matchesMembership(entry.members, filters.membership) &&
        matchesRanges(
          { winRate: entry.profile.positiveDays, windowHours: entry.hoursUntilBuy },
          opportunityRanges,
        ),
    );
  }, [rankedSuggestions, cashInvalid, filters]);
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
    <main className="mx-auto max-w-6xl px-4 py-8">
      <header className="mb-6">
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase text-gold">
          <Clock3 className="h-4 w-4" />
          Upcoming suggestions
        </div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">
          Upcoming Time-Arbitrage Suggestions
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          Find items whose historically measured buy window is approaching. Suggestions use median
          hourly prices from available history older than seven days, then validate the unchanged
          schedule against the seven most recent complete UTC days before showing it.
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
              Upcoming Time-Arbitrage Opportunities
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
          Only items with at least 5,000 units of observed volume/day, a 24h average price of at
          least 500 gp, and a known 4h limit are scanned. Training medians use avgLowPrice for the
          target buy and avgHighPrice for the target sell, at least two UTC hours apart. Cycle
          quantity is capped by both the 4h limit and average hourly volume at the buy hour. Net
          profit includes the 2% GE tax (floored per item, exempt below 50 gp, capped at 5M).
          Seven-day validation requires at least 5 profitable days and positive total net.
        </p>
        <p className="mt-2 max-w-4xl text-xs leading-relaxed text-muted-foreground">
          The sampled Wiki 1h endpoint returned up to 365 hourly observations (about 15 days).
          Reserving the latest seven days for validation can leave only about eight days for
          training; each UTC-hour median also requires at least eight observations. Sparse history
          is reported as insufficient data, not as evidence of a loss or a profitable pattern.
        </p>
        <p className="mt-2 max-w-4xl text-xs leading-relaxed text-muted-foreground">
          Execution evidence shows recent five-minute trading activity, latest observed trade time,
          and how often validation-hour volume matched the planned size; none is a fill probability.
          Downside uses the worst and lower-quartile validation outcomes. Weekday signals need 84
          training days plus 28 separate holdout days; month-of-year signals need a year for
          training and a separate year for validation. Only matching directions in both periods
          affect rank.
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

        <ListFilters
          value={filters}
          onChange={setFilters}
          fields={UPCOMING_FILTER_FIELDS}
          presets={UPCOMING_FILTER_PRESETS}
          count={visibleSuggestions.length}
          showProfitable={false}
        />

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
        {scanEntries.length > 0 && visibleSuggestions.length > 0 && (
          <div
            role="region"
            aria-label="Upcoming arbitrage suggestions table"
            tabIndex={0}
            className="mt-4 overflow-x-auto rounded-md border border-border"
          >
            <table className="w-full min-w-[1440px] border-separate border-spacing-0 text-sm">
              <caption className="sr-only">Upcoming Time-Arbitrage Opportunities</caption>
              <thead className="sticky top-0 bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  {[
                    "Item",
                    "Timing Signal",
                    "Target Buy",
                    "Target Sell",
                    "Net Profit",
                    "ROI",
                    "Est. Cycle Profit",
                    "7d Win Rate",
                    "Execution Evidence",
                    "Downside (7d)",
                    "Calendar Evidence",
                  ].map((heading) => (
                    <th key={heading} scope="col" className="px-3 py-3 text-left font-medium">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleSuggestions.map((entry) => {
                  const timingClass =
                    entry.signal === "buy-now"
                      ? "bg-up/15 text-up"
                      : entry.signal === "buy-in"
                        ? "bg-gold/15 text-gold"
                        : entry.signal === "sell-window"
                          ? "bg-down/15 text-down"
                          : "bg-muted text-muted-foreground";
                  const buyAt = upcomingUtcHourTimestamp(
                    entry.profile.buyHourUtc,
                    nowMs ?? Date.now(),
                  );
                  const sellAt =
                    buyAt +
                    ((entry.profile.sellHourUtc - entry.profile.buyHourUtc + 24) % 24) *
                      60 *
                      60 *
                      1000;
                  return (
                    <tr
                      key={entry.id}
                      tabIndex={0}
                      aria-label={`Load ${entry.name} in the hourly analyzer`}
                      onClick={() => {
                        const item = itemById.get(entry.id);
                        if (item) {
                          setSelected(item);
                          setQuery("");
                        }
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          const item = itemById.get(entry.id);
                          if (item) {
                            setSelected(item);
                            setQuery("");
                          }
                        }
                      }}
                      className="cursor-pointer border-t border-border/60 odd:bg-muted/20 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <img
                            src={iconUrl(entry.icon)}
                            alt=""
                            className="h-7 w-7 object-contain"
                          />
                          <span className="font-medium text-gold">{entry.name}</span>
                        </div>
                        <span className="ml-9 text-[10px] text-muted-foreground">
                          {entry.members ? "Members" : "F2P"} · {entry.dailyVolume.toLocaleString()}{" "}
                          items/day
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`whitespace-nowrap rounded px-2 py-1 text-xs font-semibold ${timingClass}`}
                        >
                          {formatUpcomingTimingLabel(
                            entry.profile.buyHourUtc,
                            entry.profile.sellHourUtc,
                            nowMs ?? Date.now(),
                            timeZone,
                            locale,
                          )}
                        </span>
                        <span className="mt-1 block whitespace-nowrap text-xs text-muted-foreground">
                          Buy {formatLocalArbitrageTime(buyAt, timeZone, locale)} · Sell{" "}
                          {formatLocalArbitrageTime(sellAt, timeZone, locale)} ({timeZone})
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono">
                        {fmt(entry.profile.targetBuyGp)} gp
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono">
                        {fmt(entry.profile.targetSellGp)} gp
                        <span className="mt-1 block text-xs text-muted-foreground">
                          Exit {formatLocalArbitrageTime(sellAt, timeZone, locale)} ({timeZone})
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-up">
                        {fmt(entry.profile.netProfitGp)} gp
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono">
                        {entry.profile.roiPercent.toFixed(1)}%
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono">
                        {fmt(entry.cycleProfitGp)} gp
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {entry.estimatedQuantity.toLocaleString()} items
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono">
                        {entry.profile.positiveDays}/7
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {((entry.profile.positiveDays / 7) * 100).toFixed(0)}%
                        </span>
                      </td>
                      <td className="px-3 py-3 text-xs">
                        <span className="block">
                          5m volume (items):{" "}
                          {entry.recentVolume == null
                            ? "unknown"
                            : entry.recentVolume.toLocaleString()}
                        </span>
                        <span className="mt-1 block text-muted-foreground">
                          Last trade: {formatTradeAge(entry.lastTradeTimestamp, nowMs)}
                        </span>
                        <span className="mt-1 block text-muted-foreground">
                          Buy-hour volume met planned size: {entry.volumeCoverageDays}/
                          {entry.volumeCoverageSamples || "?"} days
                        </span>
                        <span className="mt-1 block text-muted-foreground">
                          5m net spread: {fmt(entry.recentImmediateNetGp)} gp
                        </span>
                      </td>
                      <td className="px-3 py-3 text-xs">
                        <span className="block font-mono">
                          P25 validation cycle:{" "}
                          {fmt(
                            entry.profile.validationLowerQuartileNetGp * entry.estimatedQuantity,
                          )}{" "}
                          gp
                        </span>
                        <span className="mt-1 block text-muted-foreground">
                          Worst day: {fmt(entry.profile.worstValidationNetGp)} gp/item
                        </span>
                        <span className="mt-1 block text-muted-foreground">
                          Avg losing day: {fmt(entry.profile.averageLosingDayNetGp)} gp/item
                        </span>
                        <span className="mt-1 block text-muted-foreground">
                          Matched days: {entry.profile.validationSamples}/7
                        </span>
                      </td>
                      <td className="px-3 py-3 text-xs">
                        <span className="block">
                          Weekday: {calendarEvidenceLabel(entry.calendarEffects.weekday, "weekday")}
                        </span>
                        <span className="mt-1 block">
                          Month: {calendarEvidenceLabel(entry.calendarEffects.month, "month")}
                        </span>
                      </td>
                    </tr>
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
              ? `${scanSummary.validated} item(s) passed statistical validation, but none match the current cash, membership, win-rate, and timing filters. Try the All 24h timing preset to explore validated windows outside the next few hours.`
              : `No items passed statistical validation in this scan. ${scanSummary.insufficientHistory} had insufficient hourly history, ${scanSummary.failedValidation} failed the 5-of-7 profitable-day and positive-net test, ${scanSummary.stale} had stale history, and ${scanSummary.unavailable} histories were unavailable. Missing history is not treated as an unprofitable signal.`}
          </p>
        )}
        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
          Historical scenarios only: hourly averages are not executable quotes, observed volume is
          not guaranteed liquidity, and recommendations do not guarantee fills or earnings. Click a
          row to load its hourly history below.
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
