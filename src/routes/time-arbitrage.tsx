import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { FlipstoneShell } from "@/components/flipstone/FlipstoneShell";
import { getArbitrageUniverse, getArbitrageHistories } from "@/lib/arbitrage/sources";
import {
  enrichPattern,
  findPattern,
  liveQuote,
  median,
  minutesUntilBuy,
  opportunityQualityScore,
  percentileRank,
  TOP_N,
  walkForwardCycles,
  type ArbitragePattern,
  type GloopPoint,
  type WikiCandle,
} from "@/lib/arbitrage/pattern";
import { countdown, gp, hours, pct, qty, quoteTime, windowLabel } from "@/lib/arbitrage/format";
import { getOsrsGameUpdates } from "@/lib/osrs-news.functions";
import type { OsrsGameUpdate } from "@/lib/osrs-news";
import {
  addPaperFill,
  createPaperTrade,
  DEFAULT_TRADING_PROFILE,
  isStrategyHoldAllowed,
  parsePaperTrades,
  parseTradingProfile,
  paperTradeTotals,
  sizePosition,
  simulatePortfolioBacktest,
  TRADING_PROFILE_KEY,
  PAPER_JOURNAL_KEY,
  updatePaperOffer,
  type PaperFill,
  type PaperTrade,
  type StrategyCycle,
  type TradingProfile,
} from "@/lib/arbitrage/strategy";

type HistoryResult =
  | {
      id: number;
      history: { data: { timestamp: number; price: number }[]; timestep: number };
      quoteHistory: { data: WikiCandle[]; timestep: number };
      volume24: number;
    }
  | { id: number; error: true };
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
  volume: number;
  sort: string;
};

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

function PaperTradeCard({
  trade,
  onChange,
  onRemove,
}: {
  trade: PaperTrade;
  onChange: (trade: PaperTrade) => void;
  onRemove: () => void;
}) {
  const [error, setError] = useState("");
  const totals = paperTradeTotals(trade);
  const submitFill = (event: FormEvent<HTMLFormElement>, side: PaperFill["side"]) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      onChange(
        addPaperFill(trade, {
          side,
          price: Number(form.get("price")),
          quantity: Number(form.get("quantity")),
          at: Date.now(),
        }),
      );
      setError("");
      event.currentTarget.reset();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not record paper fill.");
    }
  };
  const placeOffer = (event: FormEvent<HTMLFormElement>, side: PaperFill["side"]) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      onChange(
        updatePaperOffer(
          trade,
          side,
          Number(form.get("price")),
          Number(form.get("quantity")),
          Date.now(),
        ),
      );
      setError("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update paper offer.");
    }
  };
  const age = (placedAt: number | null) =>
    placedAt == null
      ? "not placed"
      : `${Math.max(0, Math.floor((Date.now() - placedAt) / 60_000))}m queue age`;

  return (
    <article className="live-paper-trade">
      <div className="live-phead">
        <span>{trade.itemName}</span>
        <button className="live-button" type="button" onClick={onRemove}>
          Remove
        </button>
      </div>
      <div className="live-meta">
        Signal captured {quoteTime(trade.capturedAt / 1000, "Europe/Ljubljana")} · {trade.mode} ·{" "}
        {pct(trade.signal.netRoi)} estimated net ROI · observed history is not a fill guarantee
      </div>
      <div className="live-paper-grid">
        {(["buy", "sell"] as const).map((side) => {
          const offer = side === "buy" ? trade.buyOffer : trade.sellOffer;
          const filled = totals[side === "buy" ? "buyQuantity" : "sellQuantity"];
          return (
            <div className="live-paper-side" key={side}>
              <strong>{side === "buy" ? "Buy offer" : "Sell offer"}</strong>
              <div>
                {gp(offer.price)} · {qty(offer.quantity)} planned · {filled} filled
              </div>
              <small>{age(offer.placedAt)}</small>
              <form
                key={`offer-${side}-${offer.price}-${offer.quantity}-${offer.placedAt ?? "none"}`}
                onSubmit={(event) => placeOffer(event, side)}
              >
                <input
                  aria-label={`${trade.itemName} ${side} offer price`}
                  name="price"
                  type="number"
                  min="1"
                  step="1"
                  defaultValue={offer.price}
                  required
                />
                <input
                  aria-label={`${trade.itemName} ${side} offer quantity`}
                  name="quantity"
                  type="number"
                  min={filled || 1}
                  max={side === "sell" ? totals.buyQuantity : undefined}
                  step="1"
                  defaultValue={offer.quantity}
                  required
                />
                <button
                  className="live-button"
                  type="submit"
                  disabled={side === "sell" && totals.buyQuantity === 0}
                >
                  Place / replace
                </button>
              </form>
              <form
                key={`fill-${side}-${offer.price}`}
                onSubmit={(event) => submitFill(event, side)}
              >
                <input
                  aria-label={`${trade.itemName} ${side} fill price`}
                  name="price"
                  type="number"
                  min="1"
                  step="1"
                  defaultValue={offer.price}
                  required
                />
                <input
                  aria-label={`${trade.itemName} ${side} fill quantity`}
                  name="quantity"
                  type="number"
                  min="1"
                  max={
                    side === "sell"
                      ? Math.max(0, totals.buyQuantity - totals.sellQuantity)
                      : undefined
                  }
                  step="1"
                  defaultValue="1"
                  required
                />
                <button
                  className="live-button"
                  type="submit"
                  disabled={side === "sell" && totals.buyQuantity === totals.sellQuantity}
                >
                  Record manual fill
                </button>
              </form>
            </div>
          );
        })}
      </div>
      <div className="live-meta">
        Recorded net: {totals.realizedNetGp == null ? "unknown" : `${gp(totals.realizedNetGp)} gp`}{" "}
        · open quantity {totals.openQuantity} · buy-limit reset{" "}
        {totals.buyLimitResetAt == null
          ? "unknown until first buy fill"
          : quoteTime(totals.buyLimitResetAt / 1000, "Europe/Ljubljana")}
      </div>
      {trade.fills.length > 0 && (
        <div className="live-meta">
          {trade.fills.length} manually recorded fill(s); each sell fill deducts estimated GE tax.
        </div>
      )}
      {error && <p className="live-error">{error}</p>}
    </article>
  );
}

function TimeArbitrageView() {
  const [filters, setFilters] = useState<Filters>({
    q: "",
    members: "all",
    netLimit: 0,
    roi: "0",
    volume: 1000,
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
  const [profileReady, setProfileReady] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [paperTrades, setPaperTrades] = useState<PaperTrade[]>([]);
  const [paperReady, setPaperReady] = useState(false);
  const [paperError, setPaperError] = useState("");
  const [backtest, setBacktest] = useState<ReturnType<typeof simulatePortfolioBacktest>>(null);
  const [backtestInfo, setBacktestInfo] = useState("");
  const [backtestRunning, setBacktestRunning] = useState(false);
  const gameNews = useQuery({
    queryKey: ["official-osrs-game-updates"],
    queryFn: () => getOsrsGameUpdates(),
    staleTime: 15 * 60 * 1000,
  });
  const [alertsOn, setAlertsOn] = useState(false),
    [alertStatus, setAlertStatus] = useState("Alerts off");
  const alerted = useRef(new Set<string>());

  useEffect(() => {
    setTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      const savedProfile = parseTradingProfile(localStorage.getItem(TRADING_PROFILE_KEY));
      const savedTrades = parsePaperTrades(localStorage.getItem(PAPER_JOURNAL_KEY));
      if (savedProfile == null)
        setProfileError("Saved trading profile is invalid; update the fields to replace it.");
      else setProfile(savedProfile);
      if (savedTrades == null)
        setPaperError(
          "Saved paper journal is invalid; remove invalid local data before continuing.",
        );
      else setPaperTrades(savedTrades);
    } catch (error) {
      setProfileError(
        error instanceof Error
          ? `Browser storage unavailable: ${error.message}`
          : "Browser storage unavailable.",
      );
      setPaperError("Browser storage unavailable; paper entries cannot be saved.");
    } finally {
      setProfileReady(true);
      setPaperReady(true);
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
    if (!paperReady || paperError) return;
    try {
      localStorage.setItem(PAPER_JOURNAL_KEY, JSON.stringify(paperTrades));
    } catch (error) {
      setPaperError(
        error instanceof Error
          ? `Could not save paper journal: ${error.message}`
          : "Could not save paper journal.",
      );
    }
  }, [paperTrades, paperReady, paperError]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setStatus("loading");
      setProgress("Connecting to Weird Gloop 90-day history and live OSRS quotes…");
      setRows([]);
      setCandidates([]);
      setFailed(0);
      setErrorText("");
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
          for (const result of results) {
            const row = batch.find((r) => r.item.id === result.id)!;
            if ("error" in result) failures++;
            else
              additions.push({
                ...row,
                history: result.history,
                quoteHistory: result.quoteHistory,
                volume24: result.volume24,
              });
            loaded++;
          }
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
        setErrorText(
          error instanceof Error ? error.message : "The public price feeds could not be reached.",
        );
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

  const visible = useMemo(
    () =>
      computed.filter((row) => {
        if (filters.members === "members" && !row.item.members) return false;
        if (filters.members === "f2p" && row.item.members !== false) return false;
        if (!row.item.name.toLowerCase().includes(filters.q.trim().toLowerCase())) return false;
        return row.volume24 >= filters.volume;
      }),
    [computed, filters],
  );
  const matches = useMemo<MatchRow[]>(
    () =>
      visible
        .filter((row) => {
          const pattern = row.pattern.pattern;
          if (!pattern) return false;
          const minimumRoi = filters.roi.trim() === "" ? 0 : Number(filters.roi);
          return (
            (!Number.isFinite(minimumRoi) || pattern.netRoi >= minimumRoi) &&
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
    [visible, filters.roi, filters.netLimit, nowMs],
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
      if (alerted.current.has(key)) continue;
      alerted.current.add(key);
      new Notification(open === "open" ? "OSRS buy window open" : "OSRS buy window approaching", {
        body: `${m.item.name} · ${gp(m.quote.low)} low-side quote is within the historical buy band.`,
      });
    }
  }, [alertsOn, status, nowMs, sortedMatches]);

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
      setAlertStatus("Alerts on · this tab must stay open");
    } else setAlertStatus("Alerts not permitted");
  }

  const refresh = () => {
    setStatus("loading");
    setRefreshKey((k) => k + 1);
  };

  const featurePattern = featured?.pattern.pattern ?? null;
  const gameUpdates = gameNews.data?.updates ?? [];
  const paperTotals = paperTrades.map(paperTradeTotals);
  const paperRealized = paperTotals.reduce((sum, totals) => sum + (totals.realizedNetGp ?? 0), 0);

  const setProfileField = <K extends keyof TradingProfile>(field: K, value: TradingProfile[K]) => {
    setProfileError("");
    setProfile((current) => ({ ...current, [field]: value }));
  };

  const addPaperSignal = (match: RankedMatch) => {
    const pattern = match.pattern.pattern!;
    const trade = createPaperTrade({
      itemId: match.item.id,
      itemName: match.item.name,
      mode: profile.mode,
      signal: {
        buyGp: pattern.buyGp,
        sellGp: pattern.sellGp,
        netGp: pattern.netProfitGp,
        netRoi: pattern.netRoi,
        holdHours: pattern.holdHours,
        confidence: pattern.confidenceScore,
        buyLimit: match.pattern.buyLimit ?? null,
      },
    });
    setPaperTrades((current) => [trade, ...current]);
  };

  const updatePaperTrade = (trade: PaperTrade) =>
    setPaperTrades((current) => current.map((entry) => (entry.id === trade.id ? trade : entry)));

  const runPortfolioReplay = async () => {
    if (profile.bankrollGp <= 0) {
      setBacktestInfo("Set a bankroll above 0 gp to run a portfolio replay.");
      return;
    }
    setBacktestRunning(true);
    setBacktest(null);
    setBacktestInfo("Fitting patterns only on pre-fold Weird Gloop history…");
    await new Promise((resolve) => setTimeout(resolve, 0));
    try {
      const cycles: StrategyCycle[] = [];
      const sample = sortedMatches.slice(0, 40);
      for (const match of sample) {
        const history = match.history;
        const quoteHistory = match.quoteHistory;
        const buyLimit = match.pattern.buyLimit;
        if (!history || !quoteHistory || buyLimit == null) continue;
        const historical = walkForwardCycles(history, quoteHistory).filter((cycle) =>
          isStrategyHoldAllowed(
            profile.mode,
            profile.maxHoldHours,
            (cycle.sellAt - cycle.buyAt) / 3_600_000,
          ),
        );
        for (const cycle of historical) {
          cycles.push({
            ...cycle,
            itemId: match.item.id,
            itemName: match.item.name,
            buyLimit,
          });
        }
      }
      const result = simulatePortfolioBacktest(cycles, profile);
      setBacktest(result);
      setBacktestInfo(
        result
          ? `Replayed ${cycles.length.toLocaleString("en-US")} walk-forward observations from the top ${sample.length} current matches.`
          : "No usable, volume-backed walk-forward cycles were available for the selected matches.",
      );
    } catch (error) {
      setBacktestInfo(
        error instanceof Error ? `Replay failed: ${error.message}` : "Replay failed unexpectedly.",
      );
    } finally {
      setBacktestRunning(false);
    }
  };

  const resetPaperStorage = () => {
    try {
      localStorage.removeItem(PAPER_JOURNAL_KEY);
      setPaperTrades([]);
      setPaperError("");
    } catch (error) {
      setPaperError(
        error instanceof Error
          ? `Could not reset journal: ${error.message}`
          : "Could not reset journal.",
      );
    }
  };

  const resetProfileStorage = () => {
    try {
      localStorage.removeItem(TRADING_PROFILE_KEY);
      setProfile(DEFAULT_TRADING_PROFILE);
      setProfileError("");
    } catch (error) {
      setProfileError(
        error instanceof Error
          ? `Could not reset profile: ${error.message}`
          : "Could not reset profile.",
      );
    }
  };

  return (
    <div className="live">
      <header className="live-head">
        <div>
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
      <div className="live-filters">
        <div className="live-field">
          <label htmlFor="q">Search scanned items</label>
          <input
            id="q"
            className="live-control"
            placeholder="Item name"
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
          />
        </div>
        <div className="live-field">
          <label htmlFor="members">Membership</label>
          <select
            id="members"
            className="live-control"
            value={filters.members}
            onChange={(e) =>
              setFilters({ ...filters, members: e.target.value as Filters["members"] })
            }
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
            onChange={(e) => setFilters({ ...filters, netLimit: Number(e.target.value) })}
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
            step="0.5"
            className="live-control"
            value={filters.roi}
            onChange={(e) => setFilters({ ...filters, roi: e.target.value })}
          />
        </div>
        <div className="live-field">
          <label htmlFor="volume">Minimum 24h Weird Gloop volume</label>
          <input
            id="volume"
            type="number"
            step="100"
            className="live-control"
            value={filters.volume}
            onChange={(e) => setFilters({ ...filters, volume: Number(e.target.value) || 0 })}
          />
        </div>
        <div className="live-field">
          <label htmlFor="sort">Sort items</label>
          <select
            id="sort"
            className="live-control"
            value={filters.sort}
            onChange={(e) => setFilters({ ...filters, sort: e.target.value })}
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
              value={profile.bankrollGp}
              onChange={(event) => setProfileField("bankrollGp", Number(event.target.value))}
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
              value={profile.maxPositionPct}
              onChange={(event) => setProfileField("maxPositionPct", Number(event.target.value))}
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
              value={profile.slots}
              onChange={(event) => setProfileField("slots", Number(event.target.value))}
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
              value={profile.maxHoldHours}
              onChange={(event) => setProfileField("maxHoldHours", Number(event.target.value))}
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
              value={profile.volumeSharePct}
              onChange={(event) => setProfileField("volumeSharePct", Number(event.target.value))}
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
      {status === "error" && (
        <div className="live-error">
          <strong>Real market data could not be loaded.</strong> {errorText} No placeholder values
          are substituted.
        </div>
      )}
      <div className="live-state">
        <div>
          {progress}
          {failed > 0 ? ` · ${failed} history requests unavailable` : ""}
        </div>
        <div>{asOf ? `Latest observed quote ${quoteTime(asOf, timeZone)}` : ""}</div>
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
      <section className="live-stats">
        <div className="live-stat">
          <div className="live-label">Patterns meeting filters</div>
          <div className="live-value">{status === "ready" ? sortedMatches.length : "—"}</div>
          <div className="live-hint">90-day patterns · side-aware holdout</div>
        </div>
        <div className="live-stat">
          <div className="live-label">Median holdout net ROI</div>
          <div className="live-value">{status === "ready" ? pct(medianNetRoi) : "—"}</div>
          <div className="live-hint">Later-period reference trades · estimated GE tax deducted</div>
        </div>
        <div className="live-stat">
          <div className="live-label">Buy quotes in historical band</div>
          <div className="live-value">{status === "ready" ? inBand : "—"}</div>
          <div className="live-hint">
            Fresh low-side quote · at or below holdout 75th percentile
          </div>
        </div>
        <div className="live-stat">
          <div className="live-label">History series loaded</div>
          <div className="live-value">
            {rows.length} / {candidates.length}
          </div>
          <div className="live-hint">Top actual-volume markets</div>
        </div>
      </section>
      <section className="live-card live-backtest">
        <div className="live-title">
          <div>
            <h3>Walk-forward portfolio replay</h3>
            <p>
              Each 7-day test fold uses only earlier Gloop data to select its entry/hold pattern.
              Capital, position %, slots, GE limits, observed candle volumes, and per-item GE tax
              constrain replayed trades.
            </p>
          </div>
          <button
            className="live-button"
            type="button"
            disabled={status !== "ready" || backtestRunning}
            onClick={() => void runPortfolioReplay()}
          >
            {backtestRunning ? "Replaying…" : "Run replay on top 40 matches"}
          </button>
        </div>
        {backtestInfo && (
          <p className="live-meta" role="status">
            {backtestInfo}
          </p>
        )}
        {backtest && (
          <div className="live-stats">
            <div className="live-stat">
              <div className="live-label">Replay net</div>
              <div className="live-value">{gp(backtest.netGp)}</div>
            </div>
            <div className="live-stat">
              <div className="live-label">Return on bankroll</div>
              <div className="live-value">{pct(backtest.netRoi)}</div>
            </div>
            <div className="live-stat">
              <div className="live-label">Accepted trades / win rate</div>
              <div className="live-value">
                {backtest.trades} · {pct(backtest.winPct)}
              </div>
            </div>
            <div className="live-stat">
              <div className="live-label">Realized max drawdown</div>
              <div className="live-value">{gp(backtest.realizedMaxDrawdownGp)}</div>
            </div>
            <div className="live-stat">
              <div className="live-label">Net GP / slot-hour</div>
              <div className="live-value">
                {backtest.netGpPerSlotHour == null ? "—" : gp(backtest.netGpPerSlotHour)}
              </div>
            </div>
            <div className="live-stat">
              <div className="live-label">Slot-hours used</div>
              <div className="live-value">{backtest.slotHours.toFixed(1)}</div>
            </div>
            <div className="live-stat">
              <div className="live-label">Skipped: no free slot</div>
              <div className="live-value">{backtest.skippedNoSlot}</div>
            </div>
            <div className="live-stat">
              <div className="live-label">Skipped: same item already open</div>
              <div className="live-value">{backtest.skippedDuplicateItem}</div>
            </div>
            <div className="live-stat">
              <div className="live-label">Skipped: budget / volume</div>
              <div className="live-value">
                {backtest.skippedBudget} / {backtest.skippedVolume}
              </div>
            </div>
          </div>
        )}
        <p className="live-meta">
          Historical candle volume is only a conservative capacity proxy, not market depth or
          guaranteed fills. Replay omits spread/slippage and is not a forecast; skipped same-item
          overlaps and positions outside the selected top 40 are not traded.
        </p>
      </section>
      <section className="live-card live-paper-journal">
        <div className="live-title">
          <div>
            <h3>Paper-trading journal</h3>
            <p>
              Manual offers and fills stay in this browser; nothing is sent to the game or an
              exchange.
            </p>
          </div>
          <div className="live-kicker">
            {paperTrades.length} tracked · {gp(paperRealized)} realized net
          </div>
        </div>
        {paperError && (
          <p role="alert" className="live-error">
            {paperError}
          </p>
        )}
        <div className="live-actions">
          <button className="live-button" type="button" onClick={resetPaperStorage}>
            Clear local journal
          </button>
        </div>
        <div className="live-paper-list">
          {paperTrades.map((trade) => (
            <PaperTradeCard
              key={trade.id}
              trade={trade}
              onChange={updatePaperTrade}
              onRemove={() =>
                setPaperTrades((current) => current.filter((entry) => entry.id !== trade.id))
              }
            />
          ))}
          {paperTrades.length === 0 && (
            <div className="live-empty">
              <strong>No paper trades yet.</strong>
              <p>
                Save a signal below, then enter offers and manually record observed partial fills.
              </p>
            </div>
          )}
        </div>
      </section>
      <section className="live-feature">
        <article className="live-card">
          {featured ? (
            <>
              <div className="live-kicker">
                {status === "ready"
                  ? "Next matching buy window"
                  : "Next buy window so far · scan in progress"}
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
              <div className="live-pills">
                <span className="live-pill">
                  {pct(featurePattern?.netRoi)} net ROI · {pct(featurePattern?.roi)} gross
                </span>
                {filters.sort === "balanced" && (
                  <span className="live-pill">Combined score {featured.balancedScore}/100</span>
                )}
                <span className="live-pill">
                  +{gp(featurePattern?.netProfitGp)} net / item{" "}
                  <small>(gross {gp(featurePattern?.profitGp)})</small>
                </span>
                <span className="live-pill">
                  Quality score {featured.qualityScore}/100
                  <small> · heuristic, not a profit forecast</small>
                </span>
                <span className="live-pill">
                  {featured.pattern.buyLimit
                    ? `${qty(featured.pattern.buyLimit)} limit · ${gp(featured.pattern.netProfitLimitGp)} net / limit`
                    : "GE limit unavailable"}
                </span>
                <span
                  className={`live-pill ${featurePattern && featurePattern.riskScore >= 50 ? "risk" : ""}`}
                >
                  Confidence floor {featurePattern?.confidenceScore}% · risk{" "}
                  {featurePattern?.riskScore}/100
                </span>
                {featured.pattern.volumeLimitRatio == null ? (
                  <span className="live-pill">Liquidity proxy unavailable</span>
                ) : (
                  <span
                    className={`live-pill ${featured.pattern.volumeLimitRatio < 1 ? "watch" : ""}`}
                  >
                    {featured.pattern.volumeLimitRatio < 1 ? "Thin" : "Active"} ·{" "}
                    {featured.pattern.volumeLimitRatio.toFixed(1)}× one limit / 24h
                  </span>
                )}
                <span className="live-pill">{featurePattern?.trainingCycles} training matches</span>
                <span className="live-pill">
                  {Math.round((featurePattern?.repeat ?? 0) * 100)}% net-positive ·{" "}
                  {featurePattern?.wins}/{featurePattern?.count}
                </span>
                <span className="live-pill">
                  {hours(featurePattern?.holdHours ?? null)} pattern window
                </span>
              </div>
              <button
                className="live-button"
                type="button"
                onClick={() => addPaperSignal(featured)}
              >
                Save signal to paper journal
              </button>
              <p className="live-copy">
                Latest low-side buy reference {gp(featured.quote.low)} · high-side sell reference{" "}
                {gp(featured.quote.high)}. A quote is only treated as current for 30 minutes.
              </p>
            </>
          ) : (
            <div className="live-empty">
              <strong>
                {status === "ready"
                  ? "No gross-positive pattern matches these filters."
                  : "Waiting for the real history scan."}
              </strong>
              <p>
                {status === "ready"
                  ? "The scanned markets did not show a buy-high to sell-low holdout return above your threshold. No sample prices or estimated signals are inserted."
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
                  <button className="live-button" type="button" onClick={() => addPaperSignal(m)}>
                    Paper-trade this signal
                  </button>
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
          Net per-limit assumes the full published 4-hour buy limit fills, with no slippage or
          offer-fill guarantee. Browser alerts require permission and this tab to remain open.
          Sources:{" "}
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
