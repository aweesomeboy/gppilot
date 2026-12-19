import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlipstoneShell } from "@/components/flipstone/FlipstoneShell";
import {
  getArbitrageUniverse,
  getArbitrageHistories,
  getArbitrageLongHistory,
} from "@/lib/arbitrage/sources";
import { parseMinimumFilter } from "@/lib/arbitrage/filters";
import {
  enrichPattern,
  findPattern,
  liveQuote,
  median,
  minutesUntilBuy,
  opportunityQualityScore,
  percentileRank,
  replayTradeScenarios,
  summarizeLongRangeRegime,
  summarizePatternRobustness,
  TOP_N,
  type ArbitragePattern,
  type GloopPoint,
  type LongRangeHistory,
  type LongRangeLookback,
  type WikiCandle,
} from "@/lib/arbitrage/pattern";
import { countdown, gp, hours, pct, qty, quoteTime, windowLabel } from "@/lib/arbitrage/format";
import { getOsrsGameUpdates } from "@/lib/osrs-news.functions";
import type { OsrsGameUpdate } from "@/lib/osrs-news";
import {
  DEFAULT_TRADING_PROFILE,
  ALERT_COOLDOWN_KEY,
  TRADE_PLAN_KEY,
  createManualTradePlan,
  isStrategyHoldAllowed,
  parseAlertCooldowns,
  parseManualTradePlans,
  parseTradingProfile,
  sizePosition,
  TRADING_PROFILE_KEY,
  type ManualTradePlan,
  type TradingProfile,
} from "@/lib/arbitrage/strategy";

type HistoryResult =
  | {
      id: number;
      history: { data: { timestamp: number; price: number }[]; timestep: number };
      quoteHistory: { data: WikiCandle[]; timestep: number };
      volume24: number;
      failures: Array<{ source: "Weird Gloop" | "OSRS Wiki"; message: string }>;
      gloopCachedAt: number | null;
      wikiCachedAt: number | null;
    }
  | {
      id: number;
      error: true;
      failures: Array<{ source: "Weird Gloop" | "OSRS Wiki"; message: string }>;
      gloopCachedAt: number | null;
      wikiCachedAt: number | null;
    };
type Row = {
  item: { id: number; name: string; members?: boolean; limit?: number | null };
  quote: {
    high: number | null;
    highTime: number | null;
    low: number | null;
    lowTime: number | null;
  };
  volume1h: number;
  history?: { data: { timestamp: number; price: number }[]; timestep: number };
  quoteHistory?: { data: WikiCandle[]; timestep: number };
  volume24: number;
};
type ComputedRow = Row & {
  pattern: ReturnType<typeof enrichPattern> & { pattern: ArbitragePattern | null };
};
type MatchRow = ComputedRow & {
  live: ReturnType<typeof liveQuote>;
  minutes: number | null;
};
type RankedMatch = MatchRow & { balancedScore: number; qualityScore: number };
type SortableRow = ComputedRow & {
  live?: ReturnType<typeof liveQuote>;
  minutes?: number | null;
  balancedScore?: number;
  qualityScore?: number;
};
type Filters = {
  q: string;
  members: "all" | "members" | "f2p";
  netLimit: number;
  roi: string;
  volume: string;
  sort: string;
};
type NumericProfileField = Exclude<keyof TradingProfile, "mode">;

export const Route = createFileRoute("/time-arbitrage")({
  head: () => ({
    meta: [
      { title: "OSRS Time Arbitrage — Flipstone" },
      {
        name: "description",
        content: "Real 90-day OSRS time arbitrage patterns checked against Wiki candles.",
      },
    ],
  }),
  component: TimeArbitrageRoute,
});

function TimeArbitrageRoute() {
  return (
    <FlipstoneShell>
      <TimeArbitrageView />
    </FlipstoneShell>
  );
}

function PriceBoxes({
  row,
  pattern,
  nowMs,
  timeZone,
  compact = false,
}: {
  row: Row;
  pattern: ArbitragePattern | null;
  nowMs: number;
  timeZone: string;
  compact?: boolean;
}) {
  const live = liveQuote(row, pattern, nowMs);
  const minutes = minutesUntilBuy(pattern?.entryHour ?? null, nowMs);
  const low = row.quote.low;
  const age =
    live.quoteAgeMinutes == null ? "age unknown" : `${Math.floor(live.quoteAgeMinutes)}m old`;
  return (
    <div className="live-prices">
      <div className="live-price buy">
        <small>BUY WINDOW · historical avg low</small>
        <strong>{gp(pattern?.buyGp)}</strong>
        {pattern && (
          <>
            <div className="live-note">{windowLabel(pattern.entryHour, 6, nowMs, timeZone)}</div>
            <div className="live-countdown">{countdown(pattern.entryHour, nowMs)}</div>
          </>
        )}
        <div className={`live-confirmation ${live.priceAligned ? "good" : "watch"}`}>
          {live.priceStatus} · {age}
        </div>
        <div className="live-note">
          {compact ? "Current buy-side" : "Current low-side quote"} {gp(low)} · band ceiling{" "}
          {gp(pattern?.buyZoneMaxGp)}
        </div>
      </div>
      <div className="live-price sell">
        <small>SELL TARGET · historical avg high</small>
        <strong>{gp(pattern?.sellGp)}</strong>
        {pattern && (
          <div className="live-note">{windowLabel(pattern.exitHour, 6, nowMs, timeZone)}</div>
        )}
      </div>
    </div>
  );
}

function Chart({ row, updates = [] }: { row: Row | undefined; updates?: OsrsGameUpdate[] }) {
  const data = row?.history?.data ?? [];
  const sampled = data.filter((_, i) => i % Math.max(1, Math.ceil(data.length / 48)) === 0);
  if (data.length && sampled[sampled.length - 1]?.timestamp !== data[data.length - 1]?.timestamp)
    sampled.push(data[data.length - 1]!);
  const prices = sampled.map((p) => p.price).filter((p) => p > 0);
  const firstTimestamp = sampled[0]?.timestamp ?? 0;
  const lastTimestamp = sampled[sampled.length - 1]?.timestamp ?? 0;
  const xForTimestamp = (timestamp: number) =>
    18 + ((timestamp - firstTimestamp) / (lastTimestamp - firstTimestamp || 1)) * 554;
  const min = prices.length ? Math.min(...prices) : 0,
    max = prices.length ? Math.max(...prices) : 1,
    n = sampled.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const p = sampled[i]!;
    const x = xForTimestamp(p.timestamp);
    const y = 95 - ((p.price - min) / (max - min || 1)) * 74;
    d += `${i ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)} `;
  }
  return (
    <article className="live-card live-chart">
      <div className="live-kicker">90-day Weird Gloop price evidence</div>
      <div className="live-chart-title">
        {row ? `${row.item.name} · 90-day observed prices` : "Observed market prices"}
      </div>
      {n ? (
        <svg
          viewBox="0 0 590 120"
          role="img"
          aria-label="Real Weird Gloop 90-day historical price series"
        >
          <line x1="18" y1="96" x2="572" y2="96" stroke="#DDE7E1" />
          <path
            d={d}
            fill="none"
            stroke="#16855D"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {sampled.map((p) => {
            const x = xForTimestamp(p.timestamp),
              y = 95 - ((p.price - min) / (max - min || 1)) * 74;
            return (
              <circle key={p.timestamp} cx={x} cy={y} r="3" fill="#16855D">
                <title>{gp(p.price)}</title>
              </circle>
            );
          })}
          {updates.map((update) => {
            const timestamp = Date.parse(`${update.date}T00:00:00Z`) / 1000;
            if (
              !Number.isFinite(timestamp) ||
              timestamp < firstTimestamp ||
              timestamp > lastTimestamp ||
              lastTimestamp === firstTimestamp
            )
              return null;
            const x = xForTimestamp(timestamp);
            return (
              <g key={update.url}>
                <line x1={x} x2={x} y1="14" y2="96" stroke="#B58A36" strokeDasharray="3 3" />
                <circle cx={x} cy="14" r="3" fill="#B58A36">
                  <title>{`${update.date}: ${update.title}`}</title>
                </circle>
              </g>
            );
          })}
          <text x="18" y="115" fill="#66756E" fontSize="9">
            Older
          </text>
          <text x="572" y="115" fill="#66756E" fontSize="9" textAnchor="end">
            Latest
          </text>
        </svg>
      ) : (
        <div className="live-empty">
          <strong>
            {row ? "Loading observed price history…" : "No usable historical candles."}
          </strong>
        </div>
      )}
      <div className="live-legend">
        Weird Gloop observed prices grouped into real 6h UTC windows; amber markers are official
        game updates, not causal explanations.
      </div>
      {updates.length > 0 && (
        <div className="live-event-list">
          {updates.slice(0, 4).map((update) => (
            <a key={update.url} href={update.url} target="_blank" rel="noreferrer">
              <time>{update.date}</time> · {update.title}
            </a>
          ))}
        </div>
      )}
    </article>
  );
}

function observationInterval(seconds: number) {
  const days = seconds / 86400;
  if (Number.isInteger(days) && days >= 1) return `${days}d`;
  const hours = seconds / 3600;
  return `${Number(hours.toFixed(2))}h`;
}

function LongRangeContext({ row }: { row: Row | undefined }) {
  const [lookback, setLookback] = useState<LongRangeLookback>("6m");
  const [history, setHistory] = useState<LongRangeHistory | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const itemId = row?.item.id;
  const selectedHistory =
    history && history.id === itemId && history.lookback === lookback ? history : null;
  const summary = selectedHistory ? summarizeLongRangeRegime(selectedHistory) : null;

  useEffect(() => {
    requestId.current++;
    setHistory(null);
    setError("");
    setLoading(false);
  }, [itemId]);

  const loadHistory = async () => {
    if (itemId == null) return;
    const request = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const result = await getArbitrageLongHistory({ data: { id: itemId, lookback } });
      if (request === requestId.current) setHistory(result);
    } catch (failure) {
      if (request === requestId.current)
        setError(
          failure instanceof Error
            ? failure.message
            : `Could not load ${lookback} history for ${row?.item.name ?? "this item"}.`,
        );
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  };

  return (
    <article className="live-card live-longrange">
      <div className="live-title">
        <div>
          <h3>Long-range market context</h3>
          <p>
            Optional Wiki history for the selected market. It describes broad price regimes only and
            does not change opportunity ranking.
          </p>
        </div>
        <div className="live-actions">
          <label className="live-longrange-select" htmlFor="long-range-lookback">
            Range
            <select
              id="long-range-lookback"
              className="live-control"
              value={lookback}
              onChange={(event) => {
                if (event.target.value === "6m" || event.target.value === "1y")
                  setLookback(event.target.value);
              }}
            >
              <option value="6m">6 months</option>
              <option value="1y">1 year</option>
            </select>
          </label>
          <button
            className="live-button"
            type="button"
            disabled={itemId == null || loading}
            onClick={() => void loadHistory()}
          >
            {loading ? "Loading…" : `Load ${lookback}`}
          </button>
        </div>
      </div>
      {itemId == null && (
        <p className="live-meta">Select a scanned market to load its longer-range history.</p>
      )}
      {loading && (
        <p className="live-meta" role="status">
          Loading {lookback} Wiki price history for {row?.item.name}…
        </p>
      )}
      {error && (
        <p className="live-error" role="alert">
          {error}
        </p>
      )}
      {selectedHistory && summary && (
        <>
          <div className="live-longrange-grid">
            <div className="live-stat">
              <div className="live-label">First 30d vs latest 30d median</div>
              <div className="live-value">{pct(summary.periodChangePct)}</div>
              <div className="live-hint">Broad change over the selected lookback</div>
            </div>
            <div className="live-stat">
              <div className="live-label">Recent 30d vs preceding 30d</div>
              <div className="live-value">{pct(summary.recentChangePct)}</div>
              <div className="live-hint">
                Recent regime shift; unavailable when samples are sparse
              </div>
            </div>
            <div className="live-stat">
              <div className="live-label">Recent 30d median</div>
              <div className="live-value">{gp(summary.recentPeriodMedian)}</div>
              <div className="live-hint">
                {summary.observationCount.toLocaleString("en-US")} observations ·{" "}
                {Math.round(summary.coverageDays)}d coverage ·{" "}
                {observationInterval(summary.timestep)} per observation
              </div>
            </div>
          </div>
          <p className="live-meta">
            Prices are averages of observed Wiki high/low candles. Resolution is the API’s returned
            {` ${observationInterval(summary.timestep)}`} interval; missing periods stay unknown.
            This is historical context, not a forecast or fill estimate.
          </p>
        </>
      )}
    </article>
  );
}

function TimeArbitrageView() {
  const [filters, setFilters] = useState<Filters>({
    q: "",
    members: "all",
    netLimit: 0,
    roi: "0",
    volume: "1000",
    sort: "strategy",
  });
  const [status, setStatus] = useState<"loading" | "history" | "ready" | "error">("loading");
  const [progress, setProgress] = useState(
    "Connecting to Weird Gloop 90-day history and live OSRS quotes…",
  );
  const [failed, setFailed] = useState(0),
    [rows, setRows] = useState<Row[]>([]);
  const [candidates, setCandidates] = useState<Row[]>([]),
    [mapped, setMapped] = useState(0),
    [asOf, setAsOf] = useState(0);
  const [errorText, setErrorText] = useState(""),
    [nowMs, setNowMs] = useState(() => Date.now()),
    [refreshKey, setRefreshKey] = useState(0);
  const [maxItems, setMaxItems] = useState(TOP_N);
  const [timeZone, setTimeZone] = useState("UTC");
  const [profile, setProfile] = useState<TradingProfile>(DEFAULT_TRADING_PROFILE);
  const [profileDraft, setProfileDraft] = useState<Partial<Record<NumericProfileField, string>>>(
    {},
  );
  const [profileReady, setProfileReady] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [tradePlans, setTradePlans] = useState<ManualTradePlan[]>([]);
  const [planError, setPlanError] = useState("");
  const [alertCooldownMs, setAlertCooldownMs] = useState(30 * 60 * 1000);
  const [alertCooldowns, setAlertCooldowns] = useState<Map<string, number>>(new Map());
  const [historyFailures, setHistoryFailures] = useState<
    Array<{ source: "Weird Gloop" | "OSRS Wiki"; message: string }>
  >([]);
  const [historyCacheTimes, setHistoryCacheTimes] = useState<{
    gloop: number | null;
    wiki: number | null;
  }>({ gloop: null, wiki: null });
  const gameNews = useQuery({
    queryKey: ["official-osrs-game-updates"],
    queryFn: () => getOsrsGameUpdates(),
    staleTime: 15 * 60 * 1000,
  });
  const [alertsOn, setAlertsOn] = useState(false),
    [alertStatus, setAlertStatus] = useState("Alerts off");

  useEffect(() => {
    setTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      const savedProfile = parseTradingProfile(localStorage.getItem(TRADING_PROFILE_KEY));
      if (savedProfile == null)
        setProfileError("Saved trading profile is invalid; update the fields to replace it.");
      else {
        setProfile(savedProfile);
        setProfileDraft({});
      }
    } catch (error) {
      setProfileError(
        error instanceof Error
          ? `Browser storage unavailable: ${error.message}`
          : "Browser storage unavailable.",
      );
    } finally {
      setProfileReady(true);
    }
  }, []);

  useEffect(() => {
    try {
      const plans = parseManualTradePlans(localStorage.getItem(TRADE_PLAN_KEY));
      if (plans == null) setPlanError("Saved manual trade plans are invalid.");
      else setTradePlans(plans.filter((plan) => plan.expiresAt > Date.now()));
      setAlertCooldowns(parseAlertCooldowns(localStorage.getItem(ALERT_COOLDOWN_KEY)));
    } catch (error) {
      setPlanError(
        error instanceof Error
          ? `Browser storage unavailable: ${error.message}`
          : "Browser storage unavailable.",
      );
    }
  }, []);

  useEffect(() => {
    if (!profileReady || profileError) return;
    try {
      const parsed = parseTradingProfile(JSON.stringify(profile));
      if (parsed == null) {
        setProfileError("Trading profile values must stay within the displayed bounds.");
        return;
      }
      localStorage.setItem(TRADING_PROFILE_KEY, JSON.stringify(parsed));
    } catch (error) {
      setProfileError(
        error instanceof Error
          ? `Could not save profile: ${error.message}`
          : "Could not save profile.",
      );
    }
  }, [profile, profileReady, profileError]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setStatus("loading");
      setProgress("Connecting to Weird Gloop 90-day history and live OSRS quotes…");
      setRows([]);
      setCandidates([]);
      setFailed(0);
      setErrorText("");
      setHistoryFailures([]);
      setHistoryCacheTimes({ gloop: null, wiki: null });
      try {
        const universe = await getArbitrageUniverse();
        if (cancelled) return;
        setMapped(universe.mapped);
        setAsOf(universe.asOf);
        const initial: Row[] = universe.candidates
          .slice(0, maxItems)
          .map((c) => ({ ...c, volume24: 0 })) as Row[];
        setCandidates(initial);
        setStatus("history");
        setProgress("Loading 90-day Weird Gloop history and 30-day buy/sell candles…");
        let loaded = 0,
          failures = 0;
        for (let i = 0; i < initial.length; i += 8) {
          const batch = initial.slice(i, i + 8);
          const results = (await getArbitrageHistories({
            data: { ids: batch.map((r) => r.item.id) },
          })) as HistoryResult[];
          if (cancelled) return;
          const additions: Row[] = [];
          const batchFailures: Array<{ source: "Weird Gloop" | "OSRS Wiki"; message: string }> = [];
          let gloopCachedAt: number | null = null;
          let wikiCachedAt: number | null = null;
          for (const result of results) {
            const row = batch.find((r) => r.item.id === result.id)!;
            batchFailures.push(...result.failures);
            gloopCachedAt = result.gloopCachedAt ?? gloopCachedAt;
            wikiCachedAt = result.wikiCachedAt ?? wikiCachedAt;
            if ("error" in result) failures++;
            else {
              additions.push({
                ...row,
                history: result.history,
                quoteHistory: result.quoteHistory,
                volume24: result.volume24,
              });
            }
            loaded++;
          }
          setHistoryFailures((prev) => [...prev, ...batchFailures]);
          setHistoryCacheTimes((prev) => ({
            gloop: gloopCachedAt ?? prev.gloop,
            wiki: wikiCachedAt ?? prev.wiki,
          }));
          setRows((prev) => [...prev, ...additions]);
          setFailed(failures);
          setProgress(`Checking real 90-day patterns · ${loaded} / ${initial.length} markets`);
        }
        if (cancelled) return;
        setStatus("ready");
        setProgress(`90-day pattern scan complete · ${loaded - failures} paired histories loaded`);
      } catch (error) {
        if (cancelled) return;
        setStatus("error");
        const message =
          error instanceof Error ? error.message : "The public price feeds could not be reached.";
        setErrorText(message);
        setHistoryFailures([{ source: "OSRS Wiki", message }]);
        setProgress("No substitute data is shown.");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [refreshKey, maxItems]);

  const computed = useMemo<ComputedRow[]>(
    () =>
      rows.map((row) => {
        const pattern =
          row.history && row.quoteHistory
            ? findPattern(row.history, row.quoteHistory, 360, row.item.name)
            : null;
        return { ...row, pattern: { pattern, ...enrichPattern(row, pattern) } };
      }),
    [rows],
  );

  const roiFilter = parseMinimumFilter(filters.roi, "Minimum net ROI");
  const volumeFilter = parseMinimumFilter(filters.volume, "Minimum 24h volume", true);
  const visible = useMemo(() => {
    if (roiFilter.error || volumeFilter.error || volumeFilter.value == null) return [];
    return computed.filter((row) => {
      if (filters.members === "members" && !row.item.members) return false;
      if (filters.members === "f2p" && row.item.members !== false) return false;
      if (!row.item.name.toLowerCase().includes(filters.q.trim().toLowerCase())) return false;
      return row.volume24 >= volumeFilter.value;
    });
  }, [
    computed,
    filters.members,
    filters.q,
    roiFilter.error,
    volumeFilter.error,
    volumeFilter.value,
  ]);
  const matches = useMemo<MatchRow[]>(
    () =>
      visible
        .filter((row) => {
          const pattern = row.pattern.pattern;
          if (!pattern || roiFilter.value == null) return false;
          return (
            pattern.netRoi >= roiFilter.value &&
            (filters.netLimit === 0 ||
              (row.pattern.netProfitLimitGp != null &&
                row.pattern.netProfitLimitGp >= filters.netLimit))
          );
        })
        .map((row) => {
          const pattern = row.pattern.pattern!;
          return {
            ...row,
            live: liveQuote(row, pattern, nowMs),
            minutes: minutesUntilBuy(pattern.entryHour, nowMs),
          };
        }),
    [visible, roiFilter.value, filters.netLimit, nowMs],
  );

  const rankedMatches = useMemo<RankedMatch[]>(() => {
    const nets = matches
      .map((m) => m.pattern.pattern?.netRoi ?? null)
      .filter((x): x is number => x != null);
    const profits = matches
      .map((m) => m.pattern.netProfitLimitGp)
      .filter((x): x is number => x != null);
    const times = matches.map((m) => m.minutes).filter((x): x is number => x != null);
    const activities = matches
      .map((m) => m.pattern.volumeLimitRatio)
      .filter((x): x is number => x != null);
    const samples = matches.map((m) => m.pattern.pattern!.trainingCycles);
    return matches.map((m) => {
      const p = m.pattern.pattern!;
      const qualityScore = opportunityQualityScore({
        priceAligned: m.live.priceAligned,
        confidenceScore: p.confidenceScore,
        netRoiRank: percentileRank(p.netRoi, nets),
        netLimitProfitRank: percentileRank(m.pattern.netProfitLimitGp ?? NaN, profits),
        activityRank: percentileRank(m.pattern.volumeLimitRatio ?? NaN, activities),
        sampleRank: percentileRank(p.trainingCycles, samples),
      });
      let balancedScore = 0;
      if (matches.length) {
        balancedScore = Math.round(
          ((percentileRank(m.minutes ?? 0, times, true) +
            percentileRank(p.netRoi, nets) +
            percentileRank(m.pattern.netProfitLimitGp ?? 0, profits)) /
            3) *
            100,
        );
      }
      return { ...m, balancedScore, qualityScore };
    });
  }, [matches]);

  const qualityByItem = useMemo(
    () => new Map(rankedMatches.map((item) => [item.item.id, item.qualityScore])),
    [rankedMatches],
  );
  const sortMetric = useCallback(
    (a: SortableRow, b: SortableRow) => {
      const pa = a.pattern.pattern,
        pb = b.pattern.pattern;
      let ma: number | null = null,
        mb: number | null = null;
      if (filters.sort === "quality") {
        ma = a.qualityScore ?? qualityByItem.get(a.item.id) ?? null;
        mb = b.qualityScore ?? qualityByItem.get(b.item.id) ?? null;
      } else if (filters.sort === "soonest") {
        ma = a.minutes ?? null;
        mb = b.minutes ?? null;
      } else if (filters.sort === "balanced") {
        ma = a.balancedScore ?? null;
        mb = b.balancedScore ?? null;
      } else if (filters.sort === "profit") {
        ma = pa?.netProfitGp ?? null;
        mb = pb?.netProfitGp ?? null;
      } else if (filters.sort === "netLimit") {
        ma = a.pattern.netProfitLimitGp ?? null;
        mb = b.pattern.netProfitLimitGp ?? null;
      } else if (filters.sort === "netroi") {
        ma = pa?.netRoi ?? null;
        mb = pb?.netRoi ?? null;
      } else if (filters.sort === "confidence") {
        ma = pa?.confidenceScore ?? null;
        mb = pb?.confidenceScore ?? null;
      } else if (filters.sort === "gross") {
        ma = pa?.profitGp ?? null;
        mb = pb?.profitGp ?? null;
      } else if (filters.sort === "repeat") {
        ma = pa?.repeat ?? null;
        mb = pb?.repeat ?? null;
      } else if (filters.sort === "volume") {
        ma = a.volume24;
        mb = b.volume24;
      } else if (filters.sort === "strategy") {
        const strategyScore = (row: SortableRow) => {
          const pattern = row.pattern.pattern;
          if (!pattern) return null;
          const plan = sizePosition(
            profile,
            pattern.buyGp,
            row.pattern.buyLimit ?? null,
            pattern.netProfitGp,
            pattern.holdHours,
            row.volume24,
          );
          if (profile.bankrollGp <= 0)
            return row.qualityScore ?? qualityByItem.get(row.item.id) ?? null;
          if (!plan) return null;
          if (profile.mode === "quick") return plan.modeledNetGpPerSlotHour;
          if (profile.mode === "swing") return pattern.netRoi / pattern.holdHours;
          return plan.modeledNetGp;
        };
        ma = strategyScore(a);
        mb = strategyScore(b);
      }
      if (ma == null && mb == null) return b.volume1h - a.volume1h;
      if (ma == null) return 1;
      if (mb == null) return -1;
      const diff = filters.sort === "soonest" ? ma - mb : mb - ma;
      if (diff) return diff;
      const profit = (pa?.netProfitGp ?? -Infinity) - (pb?.netProfitGp ?? -Infinity);
      if (profit) return profit;
      return b.volume1h - a.volume1h;
    },
    [filters.sort, profile, qualityByItem],
  );
  const sortedVisible = useMemo(() => [...visible].sort(sortMetric), [visible, sortMetric]);
  const sortedMatches = useMemo(() => {
    const withinMode = rankedMatches.filter((match) => {
      const hold = match.pattern.pattern!.holdHours;
      return isStrategyHoldAllowed(profile.mode, profile.maxHoldHours, hold);
    });
    return [...withinMode].sort(sortMetric);
  }, [rankedMatches, profile, sortMetric]);
  const featured = sortedMatches[0],
    chartRow = featured ?? sortedVisible.find((r) => r.history);
  const entryWatch = sortedMatches
    .filter((m) => m.live.priceAligned && m.minutes != null && m.minutes <= 30)
    .slice(0, 3);
  const medianNetRoi = median(sortedMatches.map((m) => m.pattern.pattern!.netRoi));
  const inBand = sortedMatches.filter((m) => m.live.priceAligned).length;

  useEffect(() => {
    if (
      !alertsOn ||
      status !== "ready" ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    )
      return;
    for (const m of sortedMatches) {
      if (!m.live.priceAligned || m.minutes == null || m.minutes > 30) continue;
      const open = m.minutes === 0 ? "open" : "approaching";
      const p = m.pattern.pattern!;
      const key = `${m.item.id}:${new Date(nowMs).toISOString().slice(0, 10)}:${p.entryHour}:${open}`;
      const cooldownUntil = alertCooldowns.get(key) ?? 0;
      if (cooldownUntil > nowMs) continue;
      const nextCooldowns = new Map(alertCooldowns);
      nextCooldowns.set(key, nowMs + alertCooldownMs);
      setAlertCooldowns(nextCooldowns);
      try {
        localStorage.setItem(ALERT_COOLDOWN_KEY, JSON.stringify(Object.fromEntries(nextCooldowns)));
      } catch {
        // Cooldown remains in memory if browser storage is unavailable.
      }
      new Notification(open === "open" ? "OSRS buy window open" : "OSRS buy window approaching", {
        body: `${m.item.name} · ${gp(m.quote.low)} low-side quote is within the historical buy band.`,
      });
    }
  }, [alertsOn, status, nowMs, sortedMatches, alertCooldownMs, alertCooldowns]);

  async function toggleAlerts() {
    if (alertsOn) {
      setAlertsOn(false);
      setAlertStatus("Alerts paused");
      return;
    }
    if (typeof Notification === "undefined") {
      setAlertStatus("Browser alerts unavailable");
      return;
    }
    if (Notification.permission === "denied") {
      setAlertStatus("Notifications blocked in browser settings");
      return;
    }
    const permission =
      Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission === "granted") {
      setAlertsOn(true);
      setAlertStatus("Tab alerts on · background push unavailable; this tab must stay open");
    } else setAlertStatus("Alerts not permitted");
  }

  const refresh = () => {
    setStatus("loading");
    setRefreshKey((k) => k + 1);
  };

  const featurePattern = featured?.pattern.pattern ?? null;
  const featureRobustness = featurePattern
    ? summarizePatternRobustness(featurePattern.holdoutCycles, featured!.item.name)
    : null;
  const featureScenarios =
    featurePattern && featured
      ? replayTradeScenarios(
          featurePattern.buyGp,
          featurePattern.sellGp,
          featured.item.name,
          sizePosition(
            profile,
            featurePattern.buyGp,
            featured.pattern.buyLimit,
            featurePattern.netProfitGp,
            featurePattern.holdHours,
            featured.volume24,
          )?.quantity ?? 1,
        )
      : [];
  const gameUpdates = gameNews.data?.updates ?? [];

  const setProfileField = <K extends keyof TradingProfile>(field: K, value: TradingProfile[K]) => {
    setProfileError("");
    setProfile((current) => ({ ...current, [field]: value }));
  };

  const updateNumericProfileField = (field: NumericProfileField, raw: string) => {
    setProfileDraft((current) => ({ ...current, [field]: raw }));
    if (raw.trim() === "") return;
    const parsed = parseTradingProfile(JSON.stringify({ ...profile, [field]: Number(raw) }));
    if (parsed) {
      setProfile(parsed);
      setProfileError("");
    }
  };

  const commitNumericProfileField = (field: NumericProfileField) => {
    const raw = profileDraft[field];
    if (raw == null) return;
    const parsed = parseTradingProfile(JSON.stringify({ ...profile, [field]: Number(raw) }));
    if (!parsed) {
      setProfileDraft((current) => ({ ...current, [field]: String(profile[field]) }));
      setProfileError("Trading profile values must stay within the displayed bounds.");
      return;
    }
    setProfile(parsed);
    setProfileDraft((current) => {
      const next = { ...current };
      delete next[field];
      return next;
    });
    setProfileError("");
  };

  const resetProfileStorage = () => {
    try {
      localStorage.removeItem(TRADING_PROFILE_KEY);
      setProfile(DEFAULT_TRADING_PROFILE);
      setProfileDraft({});
      setProfileError("");
    } catch (error) {
      setProfileError(
        error instanceof Error
          ? `Could not reset profile: ${error.message}`
          : "Could not reset profile.",
      );
    }
  };

  const saveFeaturedPlan = () => {
    if (!featured) return;
    const pattern = featured.pattern.pattern;
    if (!pattern) return;
    const robustness = summarizePatternRobustness(pattern.holdoutCycles, featured.item.name);
    const position = sizePosition(
      profile,
      pattern.buyGp,
      featured.pattern.buyLimit,
      pattern.netProfitGp,
      pattern.holdHours,
      featured.volume24,
    );
    const quantity = position?.quantity ?? Math.min(featured.pattern.buyLimit ?? 1, 1);
    try {
      const plan = createManualTradePlan(
        {
          itemId: featured.item.id,
          itemName: featured.item.name,
          expiresAt: Date.now() + Math.max(6, pattern.holdHours) * 3600000,
          entryLowGp: Math.max(1, Math.floor(pattern.buyGp * 0.98)),
          entryHighGp: Math.max(
            1,
            pattern.buyZoneMaxGp ? Math.ceil(pattern.buyZoneMaxGp) : Math.ceil(pattern.buyGp),
          ),
          sellTargetGp: Math.max(1, Math.round(pattern.sellGp)),
          invalidationGp: Math.max(1, Math.floor(pattern.buyGp * 0.95)),
          quantity,
          evidence: {
            netRoi: pattern.netRoi,
            confidenceScore: pattern.confidenceScore,
            holdoutCount: pattern.count,
            worstNetRoi: robustness.worstNetRoi,
          },
        },
        Date.now(),
      );
      const next = [...tradePlans.filter((saved) => saved.itemId !== plan.itemId), plan];
      localStorage.setItem(TRADE_PLAN_KEY, JSON.stringify(next));
      setTradePlans(next);
      setPlanError("");
    } catch (error) {
      setPlanError(
        error instanceof Error ? error.message : "Could not save the manual trade plan.",
      );
    }
  };

  return (
    <div className="live live-terminal">
      <header className="live-head live-page-heading">
        <div className="live-page-heading-copy">
          <div className="live-eyebrow">MARKET STRATEGY WORKSPACE</div>
          <h1>Time arbitrage</h1>
          <div className="live-sub">
            Patterns learned from 90 days of Weird Gloop history; buy/sell references checked
            against real OSRS Wiki candles.
          </div>
        </div>
        <div className="live-badge">
          <i
            className={`live-dot ${status === "loading" || status === "history" ? "wait" : status === "error" ? "err" : ""}`}
          />
          GLOOP 90D · WIKI QUOTES
        </div>
      </header>
      <div className="live-filters live-filter-panel">
        <div className="live-field">
          <label htmlFor="q">Search scanned items</label>
          <input
            id="q"
            className="live-control"
            placeholder="Item name"
            value={filters.q}
            onChange={(e) => setFilters((current) => ({ ...current, q: e.target.value }))}
          />
        </div>
        <div className="live-field">
          <label htmlFor="members">Membership</label>
          <select
            id="members"
            className="live-control"
            value={filters.members}
            onChange={(e) => {
              const value = e.target.value;
              if (value === "all" || value === "members" || value === "f2p")
                setFilters((current) => ({ ...current, members: value }));
            }}
          >
            <option value="all">All items</option>
            <option value="members">Members</option>
            <option value="f2p">Free-to-play</option>
          </select>
        </div>
        <div className="live-field">
          <label htmlFor="net-limit">Minimum per limit net</label>
          <select
            id="net-limit"
            className="live-control"
            value={filters.netLimit}
            onChange={(e) =>
              setFilters((current) => ({ ...current, netLimit: Number(e.target.value) }))
            }
          >
            <option value="0">Any</option>
            <option value="100000">100k+ gp</option>
            <option value="500000">500k+ gp</option>
            <option value="1000000">1m+ gp</option>
            <option value="5000000">5m+ gp</option>
            <option value="10000000">10m+ gp</option>
          </select>
        </div>
        <div className="live-field">
          <label htmlFor="roi">Minimum net ROI</label>
          <input
            id="roi"
            type="number"
            min="0"
            step="0.5"
            className="live-control"
            value={filters.roi}
            aria-invalid={roiFilter.error != null}
            aria-describedby={roiFilter.error ? "roi-filter-error" : undefined}
            onChange={(e) => setFilters((current) => ({ ...current, roi: e.target.value }))}
          />
          {roiFilter.error && (
            <span className="live-field-error" id="roi-filter-error" role="alert">
              {roiFilter.error}
            </span>
          )}
        </div>
        <div className="live-field">
          <label htmlFor="volume">Minimum 24h Weird Gloop volume</label>
          <input
            id="volume"
            type="number"
            min="0"
            step="1"
            className="live-control"
            value={filters.volume}
            aria-invalid={volumeFilter.error != null}
            aria-describedby={volumeFilter.error ? "volume-filter-error" : undefined}
            onChange={(e) => setFilters((current) => ({ ...current, volume: e.target.value }))}
          />
          {volumeFilter.error && (
            <span className="live-field-error" id="volume-filter-error" role="alert">
              {volumeFilter.error}
            </span>
          )}
        </div>
        <div className="live-field">
          <label htmlFor="sort">Sort items</label>
          <select
            id="sort"
            className="live-control"
            value={filters.sort}
            onChange={(e) => setFilters((current) => ({ ...current, sort: e.target.value }))}
          >
            <option value="quality">Best-supported opportunity</option>
            <option value="strategy">Budget-aware strategy score</option>
            <option value="soonest">Soonest buy window</option>
            <option value="balanced">Balanced: window + ROI + profit/limit</option>
            <option value="profit">Highest net GP / item</option>
            <option value="netLimit">Highest net GP / limit</option>
            <option value="netroi">Highest net ROI</option>
            <option value="confidence">Historical confidence</option>
            <option value="gross">Highest gross GP / item</option>
            <option value="repeat">Repeat rate</option>
            <option value="volume">24h history volume</option>
          </select>
        </div>
        <div className="live-field">
          <label htmlFor="max-items">Maximum items to scan</label>
          <select
            id="max-items"
            className="live-control"
            value={maxItems}
            onChange={(e) => setMaxItems(Number(e.target.value))}
          >
            <option value="10">Top 10</option>
            <option value="20">Top 20</option>
            <option value="40">Top 40</option>
            <option value="80">Top 80</option>
            <option value="120">Top 120</option>
            <option value="160">Top 160</option>
            <option value={TOP_N}>Top {TOP_N}</option>
          </select>
        </div>
        <div className="live-foot">
          <div>
            {candidates.length
              ? `Top ${candidates.length} by actual last-hour volume · ${mapped.toLocaleString("en-US")} mapped items · 90-day Weird Gloop patterns + 6h Wiki buy/sell validation`
              : "Fetching real price data…"}
            {` · ${profile.mode} mode · max ${profile.maxHoldHours}h`}
            {filters.sort === "balanced"
              ? " · Equal percentile weight: soonest window, net ROI, net GP / limit"
              : ""}
          </div>
          <div className="live-actions">
            <span className="live-alert-status">{alertStatus}</span>
            <label className="live-field" style={{ minWidth: 180 }}>
              Alert cooldown
              <select
                className="live-control"
                value={alertCooldownMs}
                onChange={(event) => setAlertCooldownMs(Number(event.target.value))}
              >
                <option value={30 * 60 * 1000}>30 minutes</option>
                <option value={60 * 60 * 1000}>1 hour</option>
                <option value={6 * 3600000}>6 hours</option>
                <option value={24 * 3600000}>24 hours</option>
              </select>
            </label>
            <button className="live-button" onClick={() => void toggleAlerts()}>
              {alertsOn ? "Pause entry alerts" : "Enable entry alerts"}
            </button>
            <button
              className="live-button"
              disabled={status === "loading" || status === "history"}
              onClick={refresh}
            >
              Refresh data
            </button>
          </div>
        </div>
      </div>
      <section className="live-card live-strategy">
        <div className="live-title">
          <div>
            <h3>Trading envelope and strategy mode</h3>
            <p>
              Budget estimates are local to this browser. Size is capped by bankroll, position
              budget, GE limit, and observed volume share; no fill is assumed.
            </p>
          </div>
          <span className="live-kicker">Browser-only settings</span>
        </div>
        <div className="live-strategy-fields">
          <label className="live-field">
            Bankroll (gp)
            <input
              className="live-control"
              type="number"
              min="0"
              step="1"
              value={profileDraft.bankrollGp ?? profile.bankrollGp}
              onChange={(event) => updateNumericProfileField("bankrollGp", event.target.value)}
              onBlur={() => commitNumericProfileField("bankrollGp")}
            />
          </label>
          <label className="live-field">
            Maximum position (% bankroll)
            <input
              className="live-control"
              type="number"
              min="1"
              max="100"
              step="1"
              value={profileDraft.maxPositionPct ?? profile.maxPositionPct}
              onChange={(event) => updateNumericProfileField("maxPositionPct", event.target.value)}
              onBlur={() => commitNumericProfileField("maxPositionPct")}
            />
          </label>
          <label className="live-field">
            Concurrent GE slots
            <input
              className="live-control"
              type="number"
              min="1"
              max="8"
              step="1"
              value={profileDraft.slots ?? profile.slots}
              onChange={(event) => updateNumericProfileField("slots", event.target.value)}
              onBlur={() => commitNumericProfileField("slots")}
            />
          </label>
          <label className="live-field">
            Maximum hold (hours)
            <input
              className="live-control"
              type="number"
              min="1"
              max="72"
              step="1"
              value={profileDraft.maxHoldHours ?? profile.maxHoldHours}
              onChange={(event) => updateNumericProfileField("maxHoldHours", event.target.value)}
              onBlur={() => commitNumericProfileField("maxHoldHours")}
            />
          </label>
          <label className="live-field">
            Observed-volume cap (%)
            <input
              className="live-control"
              type="number"
              min="0.1"
              max="100"
              step="0.1"
              value={profileDraft.volumeSharePct ?? profile.volumeSharePct}
              onChange={(event) => updateNumericProfileField("volumeSharePct", event.target.value)}
              onBlur={() => commitNumericProfileField("volumeSharePct")}
            />
          </label>
          <label className="live-field">
            Strategy mode
            <select
              className="live-control"
              value={profile.mode}
              onChange={(event) =>
                setProfileField("mode", event.target.value as TradingProfile["mode"])
              }
            >
              <option value="quick">Quick · up to 12h</option>
              <option value="limit">Limit cycle · 12–24h</option>
              <option value="swing">Swing · over 24h</option>
            </select>
          </label>
        </div>
        <div className="live-actions">
          <button className="live-button" type="button" onClick={resetProfileStorage}>
            Reset saved envelope
          </button>
          <span className="live-meta">
            Strategy sort ranks affordable net GP per slot-hour (quick), modeled net per position
            (limit cycle), or net ROI per hold-hour (swing); zero bankroll falls back to evidence
            quality.
          </span>
        </div>
        {profileError && (
          <p role="alert" className="live-error">
            {profileError}
          </p>
        )}
      </section>
      <section className="live-card live-plan-panel">
        <div className="live-title">
          <div>
            <h3>Saved manual trade plans</h3>
            <p>
              Browser reminders only; no GE offers are placed. Plans expire and should be checked
              against fresh quotes before you act.
            </p>
          </div>
          <span className="live-kicker">{tradePlans.length} saved</span>
        </div>
        {planError && (
          <p role="alert" className="live-error">
            {planError}
          </p>
        )}
        {tradePlans.length ? (
          <div className="live-pills">
            {tradePlans
              .filter((plan) => plan.expiresAt > nowMs)
              .map((plan) => (
                <span className="live-pill" key={plan.id}>
                  {plan.itemName}: buy {gp(plan.entryLowGp)}–{gp(plan.entryHighGp)} · sell{" "}
                  {gp(plan.sellTargetGp)} · invalidates at {gp(plan.invalidationGp)} · qty{" "}
                  {qty(plan.quantity)} · expires {quoteTime(plan.expiresAt / 1000, timeZone)} ·{" "}
                  evidence {pct(plan.evidence.netRoi)} net ROI / {plan.evidence.confidenceScore}%
                  confidence / {plan.evidence.holdoutCount} cycles
                </span>
              ))}
          </div>
        ) : (
          <p className="live-meta">
            No saved plans. Save the featured signal to create one locally.
          </p>
        )}
      </section>
      {status === "error" && (
        <div className="live-error">
          <strong>Real market data could not be loaded.</strong> {errorText} No placeholder values
          are substituted.
        </div>
      )}
      <div className="live-state live-scan-state">
        <div>
          {progress}
          {failed > 0 ? ` · ${failed} history requests unavailable` : ""}
        </div>
        <div>{asOf ? `Latest observed quote ${quoteTime(asOf, timeZone)}` : ""}</div>
      </div>
      <div className="live-card live-health-panel">
        <div className="live-title">
          <div>
            <h3>Data health</h3>
            <p>
              {status === "ready"
                ? `${rows.length} / ${candidates.length} paired histories loaded`
                : status === "history"
                  ? "History requests are still running"
                  : status === "loading"
                    ? "Connecting to market and history sources"
                    : "The public feed request failed"}
            </p>
          </div>
          <span className="live-kicker">
            {historyFailures.length
              ? `${historyFailures.length} source${historyFailures.length === 1 ? "" : "s"} need retry`
              : "Sources responding"}
          </span>
        </div>
        {historyFailures.length ? (
          <div className="live-pills">
            {historyFailures.map((failure, index) => (
              <span className="live-pill risk" key={`${failure.source}-${index}`}>
                {failure.source} failed: {failure.message}
              </span>
            ))}
          </div>
        ) : (
          <p className="live-meta">
            No source-specific failures were reported for the latest load.
          </p>
        )}
        <p className="live-meta">
          {historyCacheTimes.gloop
            ? `Weird Gloop last successful/served cache update ${quoteTime(historyCacheTimes.gloop / 1000, timeZone)}. `
            : "Weird Gloop last successful update unknown. "}
          {historyCacheTimes.wiki
            ? `Wiki last successful/served cache update ${quoteTime(historyCacheTimes.wiki / 1000, timeZone)}. `
            : "Wiki last successful update unknown. "}
          {historyFailures.length
            ? "Displayed retained cache values may be stale; retry is available with Refresh data."
            : "Latest live observations are not guaranteed to be fresh; quote ages are shown per item."}
        </p>
      </div>
      {entryWatch.length > 0 && (
        <div className="live-alerts" role="status">
          <strong>Entry watch ·</strong>
          {entryWatch.map((m, i) => (
            <span className="live-alert-item" key={m.item.id}>
              {i ? " · " : ""}
              {m.item.name}: {m.minutes === 0 ? "window open" : `window in ${m.minutes}m`} ·{" "}
              {gp(m.quote.low)}
            </span>
          ))}
        </div>
      )}
      <section className="live-stats live-kpi-grid">
        <div className="live-stat live-kpi">
          <div className="live-label">Patterns meeting filters</div>
          <div className="live-value">{status === "ready" ? sortedMatches.length : "—"}</div>
          <div className="live-hint">90-day patterns · side-aware holdout</div>
        </div>
        <div className="live-stat live-kpi">
          <div className="live-label">Median holdout net ROI</div>
          <div className="live-value">{status === "ready" ? pct(medianNetRoi) : "—"}</div>
          <div className="live-hint">Later-period reference trades · estimated GE tax deducted</div>
        </div>
        <div className="live-stat live-kpi">
          <div className="live-label">Buy quotes in historical band</div>
          <div className="live-value">{status === "ready" ? inBand : "—"}</div>
          <div className="live-hint">
            Fresh low-side quote · at or below holdout 75th percentile
          </div>
        </div>
        <div className="live-stat live-kpi">
          <div className="live-label">History series loaded</div>
          <div className="live-value">
            {rows.length} / {candidates.length}
          </div>
          <div className="live-hint">Top actual-volume markets</div>
        </div>
      </section>
      <section className="live-feature live-dashboard">
        <article className="live-card live-featured-card">
          {featured ? (
            <>
              <div className="live-kicker">
                {status === "ready" ? "FEATURED OPPORTUNITY" : "LIVE SCAN · BEST MATCH SO FAR"}
              </div>
              <h2>{featured.item.name}</h2>
              <p className="live-copy">
                The 90-day price pattern is learned first, then checked against later real buy/sell
                candles. Past matches are not a forecast.
              </p>
              <PriceBoxes
                row={featured}
                pattern={featurePattern}
                nowMs={nowMs}
                timeZone={timeZone}
              />
              <div className="live-feature-metrics">
                <div className="live-feature-metric">
                  <span>NET RETURN</span>
                  <strong
                    className={
                      featurePattern && featurePattern.netRoi >= 0 ? "positive" : "negative"
                    }
                  >
                    {pct(featurePattern?.netRoi)}
                  </strong>
                  <small>gross {pct(featurePattern?.roi)}</small>
                </div>
                <div className="live-feature-metric">
                  <span>NET PER ITEM</span>
                  <strong>{gp(featurePattern?.netProfitGp)}</strong>
                  <small>after estimated GE tax</small>
                </div>
                <div className="live-feature-metric">
                  <span>NET PER LIMIT</span>
                  <strong>{gp(featured.pattern.netProfitLimitGp)}</strong>
                  <small>
                    {featured.pattern.buyLimit
                      ? `${qty(featured.pattern.buyLimit)} items / 4h`
                      : "GE limit unavailable"}
                  </small>
                </div>
                <div className="live-feature-metric">
                  <span>QUALITY SCORE</span>
                  <strong>
                    {featured.qualityScore}
                    <em>/100</em>
                  </strong>
                  <small>ranking heuristic, not a forecast</small>
                </div>
              </div>
              <div className="live-signal-facts">
                <span>
                  Confidence floor <strong>{featurePattern?.confidenceScore ?? "—"}%</strong>
                </span>
                <span>
                  Risk <strong>{featurePattern?.riskScore ?? "—"}/100</strong>
                </span>
                <span>
                  {featured.pattern.volumeLimitRatio == null
                    ? "Liquidity proxy unavailable"
                    : `${featured.pattern.volumeLimitRatio < 1 ? "Thin" : "Active"} liquidity · ${featured.pattern.volumeLimitRatio.toFixed(1)}× one limit / 24h`}
                </span>
                <span>{featurePattern?.trainingCycles ?? "—"} training matches</span>
                <span>
                  {Math.round((featurePattern?.repeat ?? 0) * 100)}% net-positive ·{" "}
                  {featurePattern?.wins ?? 0}/{featurePattern?.count ?? 0}
                </span>
                <span>{hours(featurePattern?.holdHours ?? null)} pattern window</span>
                {filters.sort === "balanced" && (
                  <span>
                    Combined score <strong>{featured.balancedScore}/100</strong>
                  </span>
                )}
              </div>
              {featureRobustness && (
                <div className="live-evidence-panel">
                  <div className="live-section-heading">
                    <div>
                      <strong>Historical robustness</strong>
                      <span>
                        Walk-forward holdout evidence · not a guarantee of future performance
                      </span>
                    </div>
                    <span className="live-evidence-count">
                      {featureRobustness.sampleCount} samples
                    </span>
                  </div>
                  <div className="live-evidence-grid">
                    <div>
                      <span>Profitable folds</span>
                      <strong>
                        {featureRobustness.profitableFoldPct == null
                          ? "Unknown"
                          : `${featureRobustness.profitableFoldPct.toFixed(0)}%`}
                      </strong>
                    </div>
                    <div>
                      <span>Worst fold</span>
                      <strong>{pct(featureRobustness.worstFold?.worstNetRoi)}</strong>
                      <small>{featureRobustness.worstFold?.key ?? "No fold data"}</small>
                    </div>
                    <div>
                      <span>Max drawdown</span>
                      <strong>{pct(featureRobustness.maxDrawdownPct)}</strong>
                    </div>
                    <div>
                      <span>Idle capital</span>
                      <strong>{pct(featureRobustness.idleCapitalPct)}</strong>
                    </div>
                  </div>
                  <div className="live-sensitivity">
                    <span>HOLD-WINDOW SENSITIVITY</span>
                    {featureRobustness.sensitivity.map((s) => (
                      <div className="live-sensitivity-row" key={s.holdHours}>
                        <span>{s.holdHours}h</span>
                        <div className="live-sensitivity-track">
                          <i
                            style={{
                              width: `${s.sampleCount ? Math.max(5, Math.min(100, (s.sampleCount / Math.max(1, featureRobustness.sampleCount)) * 100)) : 0}%`,
                            }}
                          />
                        </div>
                        <strong>{s.sampleCount ? pct(s.medianNetRoi) : "—"}</strong>
                        <small>{s.sampleCount} cycles</small>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {featureScenarios.length > 0 && (
                <div className="live-scenario-panel">
                  <div className="live-section-heading">
                    <div>
                      <strong>Execution scenarios</strong>
                      <span>
                        Modeled assumptions only · observed volume is not guaranteed liquidity
                      </span>
                    </div>
                  </div>
                  <div className="live-scenario-grid">
                    {featureScenarios.map((scenario) => (
                      <article
                        className={`live-scenario-card ${scenario.name.toLowerCase()}`}
                        key={scenario.name}
                      >
                        <div className="live-scenario-heading">
                          <strong>{scenario.name}</strong>
                          <span>{scenario.partialFillPct}% fill assumption</span>
                        </div>
                        <strong className="live-scenario-profit">{gp(scenario.netGp)}</strong>
                        <span className="live-scenario-roi">
                          {pct(scenario.netRoi)} modeled net
                        </span>
                        <div className="live-scenario-details">
                          <span>{scenario.timeToFillHours}h to fill</span>
                          <span>
                            {scenario.entrySlippagePct}% entry · {scenario.exitSlippagePct}% exit
                            slip
                          </span>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              )}
              <div className="live-featured-actions">
                <button
                  className="live-button live-primary-button"
                  type="button"
                  onClick={saveFeaturedPlan}
                >
                  Save manual trade plan
                </button>
                <span className="live-meta">
                  <strong>Manual only.</strong> You place and manage every offer.
                </span>
              </div>
              <p className="live-copy">
                Latest low-side buy reference {gp(featured.quote.low)} · high-side sell reference{" "}
                {gp(featured.quote.high)}. A quote is only treated as current for 30 minutes.
              </p>
            </>
          ) : (
            <div className="live-empty">
              <strong>
                {status === "ready"
                  ? rows.length === 0 || historyFailures.length > 0
                    ? "Historical price data is unavailable."
                    : "No qualifying pattern matches these filters."
                  : "Waiting for the real history scan."}
              </strong>
              <p>
                {status === "ready"
                  ? rows.length === 0 || historyFailures.length > 0
                    ? "One or more history sources failed or returned no usable paired candles. This is not a no-pattern result."
                    : "No real market signal passed the holdout and chosen filters. This is different from history unavailable."
                  : "Patterns appear only after actual historical series have been fetched and checked."}
              </p>
            </div>
          )}
          <div className="live-pills">
            <span className="live-pill">
              {status === "ready"
                ? "90-day Weird Gloop history · 6h pattern windows"
                : "90-day historical lookback"}
            </span>
            <span className="live-pill">Local times · {timeZone}</span>
          </div>
        </article>
        <Chart row={chartRow} updates={gameUpdates} />
        {gameNews.isError && (
          <div className="live-meta" role="status">
            Official update annotations are unavailable; price-series calculations remain
            independent of game-news data.
          </div>
        )}
      </section>
      <LongRangeContext row={chartRow} />
      <section>
        <div className="live-title">
          <div>
            <h3>Patterns with buy and sell prices</h3>
            <p>
              {filters.sort === "quality"
                ? "Quality score: in-band live quote (35%), confidence floor (25%), net ROI and GP / limit (30%), historical activity and sample size (10%); heuristic, not forecast"
                : filters.sort === "strategy"
                  ? profile.bankrollGp > 0
                    ? `Budget-aware ${profile.mode} ranking; position size uses bankroll, GE limit, and ${profile.volumeSharePct}% of observed 24h volume`
                    : `Enter a bankroll to rank by affordable ${profile.mode} returns; current order follows evidence quality`
                  : filters.sort === "soonest"
                    ? "Sorted by next local buy window"
                    : filters.sort === "balanced"
                      ? "Equal-weight score: next window + net ROI + net GP / limit"
                      : "Sorted by selected net-market metric"}{" "}
              · green = buy · amber = sell · net ROI after estimated tax.
            </p>
          </div>
          <span className="live-kicker">{sortedMatches.length} matches</span>
        </div>
        {sortedMatches.length ? (
          <div className="live-patterns">
            {sortedMatches.map((m) => {
              const p = m.pattern.pattern!;
              const ratio = m.pattern.volumeLimitRatio;
              return (
                <article className="live-pattern" key={m.item.id}>
                  <div className="live-phead">
                    <span>{m.item.name}</span>
                    <span style={{ color: p.netRoi > 0 ? "#16855D" : "#9B3C36" }}>
                      {pct(p.netRoi)} net
                    </span>
                  </div>
                  <PriceBoxes row={m} pattern={p} nowMs={nowMs} timeZone={timeZone} compact />
                  <div className="live-meta">
                    {gp(p.netProfitGp)} net/item · gross {gp(p.profitGp)} ·{" "}
                    {m.pattern.buyLimit
                      ? `${qty(m.pattern.buyLimit)} limit / 4h`
                      : "GE limit unavailable"}{" "}
                    ·{" "}
                    {m.pattern.netProfitLimitGp == null
                      ? "GE limit unavailable"
                      : `${gp(m.pattern.netProfitLimitGp)} net/limit`}{" "}
                    · Quality {m.qualityScore}/100 ·{" "}
                    {filters.sort === "balanced" ? `combined score ${m.balancedScore}/100 · ` : ""}
                    confidence floor {p.confidenceScore}% · risk {p.riskScore}/100 ·{" "}
                    {ratio == null
                      ? "volume proxy unavailable"
                      : `${ratio.toFixed(1)}× one limit in 24h`}{" "}
                    · {p.count} holdout cycles · {hours(p.holdHours)} window
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="live-empty">
            <strong>
              {status === "ready"
                ? "No qualifying net-positive historical patterns."
                : "Pattern results will appear after history loads."}
            </strong>
            <p>
              A zero-result scan means no item passed the chosen net ROI, per-limit net, volume, and
              membership filters.
            </p>
          </div>
        )}
      </section>
      <section>
        <div className="live-title">
          <div>
            <h3>Scanned market prices</h3>
            <p>
              Latest Wiki quotes plus actual Weird Gloop 24-hour volume; net estimates deduct GE
              tax.
            </p>
          </div>
          <span className="live-kicker">{sortedVisible.length} markets</span>
        </div>
        <div className="live-table-wrap">
          <table className="live-table">
            <thead>
              <tr>
                {[
                  "Item / local windows",
                  "Market",
                  "Current high-side quote",
                  "Current low-side buy reference",
                  "Net GP / item",
                  "GE limit / 4h",
                  "Net GP / limit",
                  "Affordable size / modeled net",
                  "24h volume / one limit",
                  "Net ROI",
                  "Gross ROI",
                  "Confidence / risk / quality",
                  "Repeat",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sortedVisible.slice(0, maxItems).map((row) => {
                const p = row.pattern.pattern;
                const live = liveQuote(row, p, nowMs);
                const mins = minutesUntilBuy(p?.entryHour ?? null, nowMs);
                const ratio = row.pattern.volumeLimitRatio;
                const plan =
                  p == null
                    ? null
                    : sizePosition(
                        profile,
                        p.buyGp,
                        row.pattern.buyLimit ?? null,
                        p.netProfitGp,
                        p.holdHours,
                        row.volume24,
                      );
                return (
                  <tr key={row.item.id}>
                    <td>
                      {row.item.name}
                      {p && (
                        <div className="live-item-times">
                          <span className="live-time-buy">
                            BUY {countdown(p.entryHour, nowMs)} ·{" "}
                            {windowLabel(p.entryHour, 6, nowMs, timeZone)}
                          </span>
                          <span className="live-time-sell">
                            SELL {windowLabel(p.exitHour, 6, nowMs, timeZone)}
                          </span>
                          <span
                            className={`live-confirmation ${live.priceAligned ? "good" : "watch"}`}
                          >
                            {live.priceStatus}
                          </span>
                        </div>
                      )}
                    </td>
                    <td>{row.item.members ? "Members" : "F2P"}</td>
                    <td>{gp(row.quote.high)}</td>
                    <td>
                      {gp(row.quote.low)}
                      <span className="live-table-small">
                        {live.quoteAgeMinutes == null
                          ? "age unknown"
                          : `${Math.floor(live.quoteAgeMinutes)}m old`}{" "}
                        · buy-band ceiling {gp(p?.buyZoneMaxGp)}
                      </span>
                    </td>
                    <td>
                      {p ? (
                        <>
                          {" "}
                          {gp(p.netProfitGp)}
                          <span className="live-table-small">gross {gp(p.profitGp)}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{qty(row.pattern.buyLimit)}</td>
                    <td>{gp(row.pattern.netProfitLimitGp)}</td>
                    <td>
                      {plan == null
                        ? "Unknown"
                        : `${qty(plan.quantity)} · ${gp(plan.modeledNetGp)}`}
                      <span className="live-table-small">
                        {plan == null ? "Enter sufficient bankroll" : `${gp(plan.costGp)} capital`}
                      </span>
                    </td>
                    <td>
                      {ratio == null ? "—" : `${ratio.toFixed(1)}×`}
                      <span className="live-table-small">
                        {Math.round(row.volume24).toLocaleString("en-US")} traded
                      </span>
                    </td>
                    <td style={{ color: p ? (p.netRoi > 0 ? "#16855D" : "#9B3C36") : undefined }}>
                      {p ? pct(p.netRoi) : "—"}
                    </td>
                    <td>{p ? pct(p.roi) : "—"}</td>
                    <td>
                      {p ? (
                        <>
                          {p.confidenceScore}% · {p.riskScore}/100
                          <span className="live-table-small">
                            Quality {qualityByItem.get(row.item.id) ?? "—"}/100
                          </span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{p ? `${Math.round(p.repeat * 100)}% · ${p.count}` : "—"}</td>
                  </tr>
                );
              })}
              {!sortedVisible.length && (
                <tr>
                  <td colSpan={13}>
                    {status === "ready"
                      ? "No scanned markets match these filters."
                      : "Real market rows will appear when the source responds."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      <div className="live-method">
        <div>
          <strong>Method.</strong> Scan up to the selected maximum of the mapped items with the most
          actual last-hour volume. Weird Gloop’s real 90-day price/volume observations are grouped
          into UTC 6h windows; the first 70% selects a recurring entry window and a 6–72h pattern
          horizon. The later period is tested against the overlapping OSRS Wiki 30-day 6h history.
          Historical confidence is the 95% Wilson lower bound of net-positive holdout trades; risk
          is 100 minus that score. The optional quality score weights an in-band current quote at
          35%, confidence at 25%, net ROI and net GP/limit at 15% each, and historical activity and
          sample size at 5% each. Percentile components compare the current matches, so this
          relative ranking can change with filters and is not a profit forecast.
        </div>
        <div>
          <strong>Trade and liquidity caveats.</strong> Historical buy references use Wiki average
          low prices; sell targets use average high prices. A current low-side quote is only marked
          confirmed when its recorded trade time is within 30 minutes and it is at or below the
          holdout buy-price 75th percentile. The 24h volume / one GE limit ratio is a historical
          activity proxy, not live order-book depth. Net GP deducts the official 2% GE tax, rounded
          down per item and capped at 5,000,000 gp; the current Wiki-exempt item list is excluded.
          Net per-limit is a historical estimate, not a fill guarantee. Replay cards show
          optimistic, base, and stress partial-fill, time-to-fill, and slippage cases separately;
          none assumes order-book depth or guaranteed earnings. Manual plans are reminders only.
          Browser alerts require permission and this tab to remain open; background push is not
          available without push infrastructure and may vary by browser policy. Sources:{" "}
          <a
            target="_blank"
            rel="noreferrer"
            href="https://api.weirdgloop.org/exchange/history/osrs/last90d"
          >
            Weird Gloop history
          </a>
          ,{" "}
          <a
            target="_blank"
            rel="noreferrer"
            href="https://oldschool.runescape.wiki/w/RuneScape:Real-time_Prices"
          >
            OSRS Wiki price API
          </a>
          , and{" "}
          <a
            target="_blank"
            rel="noreferrer"
            href="https://oldschool.runescape.wiki/w/Grand_Exchange_tax"
          >
            GE tax rules
          </a>
          .
        </div>
      </div>
    </div>
  );
}
