import { useQuery, queryOptions } from "@tanstack/react-query";
import {
  createFileRoute,
  Link,
  useNavigate,
  useRouter,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock3,
  ExternalLink,
  RefreshCw,
  Search,
  Star,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { fmt, iconUrl, slugify } from "@/lib/osrs";
import { getTimeArbitrage, type TimeArbitrageResult } from "@/lib/time-arbitrage.functions";
import {
  DEFAULT_HISTORICAL_WIN,
  HISTORICAL_WIN_CHOICES,
  HISTORICAL_ROI_CHOICES,
  matchesHistoricalThresholds,
  formatTimeArbitrageHour,
  summarizeTimeArbitrage,
  type TimeArbitrageItem,
} from "@/lib/time-arbitrage";

type Membership = "all" | "members" | "f2p";
type SortMode = "best" | "win" | "net" | "limit" | "volume" | "next-buy";
type TimeZoneMode = "local" | "utc";
type SearchFilters = {
  q: string;
  membership: Membership;
  minWin: (typeof HISTORICAL_WIN_CHOICES)[number];
  minRoi: (typeof HISTORICAL_ROI_CHOICES)[number];
  minVolume: 1_000 | 10_000 | 100_000;
  sort: SortMode;
};

const CACHE_TTL = 60 * 60 * 1000;
const TIME_ZONE_KEY = "osrs-time-arbitrage-time-zone";
const queryKey = ["time-arbitrage"] as const;
const arbitrageQuery = queryOptions({
  queryKey,
  queryFn: () => getTimeArbitrage({ data: { refresh: false } }),
  staleTime: CACHE_TTL,
  retry: false,
});
const chartConfig = {
  price: { label: "Median price", color: "var(--muted-foreground)" },
};

const parseChoice = <T extends string | number>(
  value: unknown,
  choices: readonly T[],
  fallback: T,
): T => {
  const parsed =
    typeof choices[0] === "number" && typeof value === "string" ? Number(value) : value;
  return choices.includes(parsed as T) ? (parsed as T) : fallback;
};

function validateSearch(search: Record<string, unknown>): Partial<SearchFilters> {
  return {
    q: typeof search["q"] === "string" ? search["q"].slice(0, 100) : "",
    membership: parseChoice(search["membership"], ["all", "members", "f2p"] as const, "all"),
    minWin: parseChoice(search["minWin"], HISTORICAL_WIN_CHOICES, DEFAULT_HISTORICAL_WIN),
    minRoi: parseChoice(search["minRoi"], HISTORICAL_ROI_CHOICES, 0),
    minVolume: parseChoice(search["minVolume"], [1_000, 10_000, 100_000] as const, 1_000),
    sort: parseChoice(
      search["sort"],
      ["best", "win", "net", "limit", "volume", "next-buy"] as const,
      "best",
    ),
  };
}

export const Route = createFileRoute("/time-arbitrage")({
  validateSearch,
  head: () => ({
    meta: [
      {
        title: "OSRS Time Arbitrage — buy at the cheap hour, sell at the peak hour",
      },
      {
        name: "description",
        content:
          "Find the usual cheap and peak hours for OSRS items using hourly Grand Exchange history and walk-forward backtests.",
      },
      { property: "og:title", content: "GpPilot — OSRS Time Arbitrage" },
      { property: "og:description", content: "Compare historical win rates, net ROI, and hourly OSRS trading patterns." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  pendingMs: 200,
  pendingComponent: TimeArbitrageLoading,
  component: TimeArbitragePage,
  errorComponent: TimeArbitrageError,
});

function TimeArbitrageError({ error }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <main className="mx-auto max-w-7xl px-4 py-8">
      <Card className="border-border">
        <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
          <h1 className="font-display text-2xl text-gold">Couldn’t load price history</h1>
          <p className="max-w-lg text-sm text-muted-foreground">
            {error instanceof Error ? error.message : "The hourly price source is unavailable."}
          </p>
          <Button variant="outline" onClick={() => router.invalidate()}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Retry
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}

function TimeArbitrageLoading() {
  return (
    <main className="mx-auto max-w-7xl space-y-4 px-4 py-6">
      <div className="space-y-2">
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-4 w-[28rem] max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-24 rounded-lg" />
        ))}
      </div>
      <p className="text-sm text-muted-foreground">Analysing hourly prices for 150 items…</p>
      <div className="hidden space-y-2 md:block">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-11 rounded-md" />
        ))}
      </div>
      <div className="space-y-2 md:hidden">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-28 rounded-lg" />
        ))}
      </div>
    </main>
  );
}

function TimeArbitragePage() {
  const parsedFilters = Route.useSearch();
  const filters: SearchFilters = {
    q: parsedFilters.q ?? "",
    membership: parsedFilters.membership ?? "all",
    minWin: parsedFilters.minWin ?? DEFAULT_HISTORICAL_WIN,
    minRoi: parsedFilters.minRoi ?? 0,
    minVolume: parsedFilters.minVolume ?? 1_000,
    sort: parsedFilters.sort ?? "best",
  };
  const navigate = useNavigate({ from: "/time-arbitrage" });
  const refreshRequested = useRef(false);
  const rowRefs = useRef(new Map<number, HTMLElement>());
  const mobileRefs = useRef(new Map<number, HTMLElement>());
  const query = useQuery({
    ...arbitrageQuery,
    queryFn: () => getTimeArbitrage({ data: { refresh: refreshRequested.current } }),
  });
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [timeZoneMode, setTimeZoneMode] = useState<TimeZoneMode>("local");
  const [hydrated, setHydrated] = useState(false);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const savedMode = window.localStorage.getItem(TIME_ZONE_KEY);
    if (savedMode === "utc" || savedMode === "local") setTimeZoneMode(savedMode);
    setHydrated(true);
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (hydrated) window.localStorage.setItem(TIME_ZONE_KEY, timeZoneMode);
  }, [hydrated, timeZoneMode]);

  const updateFilters = (change: Partial<SearchFilters>) => {
    void navigate({ search: (previous) => ({ ...previous, ...change }) });
  };

  const refresh = async () => {
    refreshRequested.current = true;
    try {
      await query.refetch();
    } finally {
      refreshRequested.current = false;
    }
  };

  if (query.isLoading && !query.data) return <TimeArbitrageLoading />;
  if (query.isError && !query.data) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-8">
        <ErrorCard error={query.error} onRetry={() => void refresh()} />
      </main>
    );
  }

  if (!query.data) return <TimeArbitrageLoading />;
  const result = query.data;
  const filtered = filterItems(result.items, filters, now);
  const timezone = timeZoneMode === "utc" || !hydrated ? "UTC" : undefined;
  const nextEvents = getUpcomingEvents(filtered, now);
  const currentLabel = now ? formatPlanDate(now, timezone) : "today";

  return (
    <main className="time-arbitrage-view mx-auto w-full max-w-[1440px] space-y-2.5 px-4 py-4 sm:px-8 sm:py-3">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl font-bold text-gold sm:text-3xl">
              Time Arbitrage
            </h1>
            <span className="rounded-full border border-border px-3 py-1 text-xs font-mono text-muted-foreground">
              UTC
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Plan for <span className="font-mono">{currentLabel}</span> · buy at the low hour, sell
            at the peak hour, repeat tomorrow
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          <span className="mr-1 font-mono text-xs text-muted-foreground">
            Updated {formatAge(now, result.at)}
          </span>
          <ToggleGroup
            type="single"
            value={timeZoneMode}
            onValueChange={(value) => {
              if (value === "local" || value === "utc") setTimeZoneMode(value);
            }}
            aria-label="Time display zone"
            className="rounded-md border border-border bg-card p-0.5"
          >
            <ToggleGroupItem
              value="local"
              aria-label="Show times in local time"
              className="h-8 px-3 text-xs data-[state=on]:bg-gold/15 data-[state=on]:text-gold"
            >
              Local
            </ToggleGroupItem>
            <ToggleGroupItem
              value="utc"
              aria-label="Show times in UTC"
              className="h-8 px-3 text-xs data-[state=on]:bg-gold/15 data-[state=on]:text-gold"
            >
              UTC
            </ToggleGroupItem>
          </ToggleGroup>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refresh()}
            disabled={query.isFetching}
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </header>

      {(query.isError || result.stale) && (
        <div className="rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-sm text-gold">
          Showing data from{" "}
          <span className="font-mono">
            {formatPlanDate(result.at, timezone)} {formatEventTime(result.at, timezone)}
          </span>{" "}
          because the latest refresh failed.
        </div>
      )}

      <Stats totals={summarizeTimeArbitrage(filtered)} />

      <NextUp
        events={nextEvents.withinWindow}
        next={nextEvents.next}
        now={now}
        timezone={timezone}
        onSelect={(id) => {
          setExpandedId(id);
          window.requestAnimationFrame(() => {
            const target = window.matchMedia("(min-width: 768px)").matches
              ? rowRefs.current.get(id)
              : mobileRefs.current.get(id);
            target?.scrollIntoView({ behavior: "smooth", block: "center" });
          });
        }}
      />

      <FilterBar filters={filters} onChange={updateFilters} />
      <p className="text-xs text-muted-foreground">
        Historical win rate is the share of simulated trades profitable after GE tax, not ROI.
        Minimum net ROI filters the average historical return. Historical results do not guarantee future profit or fills.
      </p>

      {filtered.length === 0 ? (
        <Card className="border-border">
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <p className="text-muted-foreground">No items match these filters</p>
            <Button
              variant="outline"
              onClick={() =>
                void navigate({
                  search: {
                    q: "",
                    membership: "all",
                    minWin: DEFAULT_HISTORICAL_WIN,
                    minRoi: 0,
                    minVolume: 1_000,
                    sort: "best",
                  },
                })
              }
            >
              Reset filters
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="hidden md:block">
            <ResultsTable
              items={filtered}
              expandedId={expandedId}
              setExpandedId={setExpandedId}
              rowRefs={rowRefs}
              now={now}
              timezone={timezone}
            />
          </div>
          <div className="space-y-2 md:hidden">
            {filtered.map((item) => (
              <MobileResultCard
                key={item.id}
                item={item}
                expanded={expandedId === item.id}
                onToggle={() => setExpandedId(expandedId === item.id ? null : item.id)}
                cardRefs={mobileRefs}
                now={now}
                timezone={timezone}
              />
            ))}
          </div>
        </>
      )}

      {result.skipped > 0 && (
        <p className="text-xs text-muted-foreground">{result.skipped} items skipped (no data)</p>
      )}
      <p className="pb-2 text-xs text-muted-foreground">
        Past results don’t guarantee future prices · hourly OSRS Wiki data · net after{" "}
        <span className="font-mono">2%</span> GE tax
      </p>
    </main>
  );
}

function ErrorCard({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <Card className="border-border">
      <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
        <h1 className="font-display text-2xl text-gold">Couldn’t load price history</h1>
        <p className="max-w-lg text-sm text-muted-foreground">
          {error instanceof Error ? error.message : "The hourly price source is unavailable."}
        </p>
        <Button variant="outline" onClick={onRetry}>
          <RefreshCw className="mr-2 h-4 w-4" />
          Retry
        </Button>
      </CardContent>
    </Card>
  );
}

function Stats({ totals }: { totals: TimeArbitrageResult["totals"] }) {
  const cards = [
    {
      label: "Trades measured",
      value: fmt(totals.trades),
      caption: "Unique buy → sell opportunities",
      color: "text-foreground",
    },
    {
      label: "Winning trades",
      value: `${Math.round(totals.winPct)}%`,
      caption: "Closed trades with profit",
      color: "text-up",
    },
    {
      label: "Avg net / trade",
      value: `${signedPercent(totals.avgNetPct)}`,
      caption: "Average profit per trade",
      color: totals.avgNetPct >= 0 ? "text-up" : "text-down",
    },
    {
      label: "Lost >5%",
      value: `${totals.lostOver5Pct.toFixed(1)}%`,
      caption: "Share of trades with >5% loss",
      color: "text-down",
    },
  ];

  return (
    <section
      className="grid grid-cols-2 gap-2.5 md:grid-cols-4 md:gap-3"
      aria-label="Backtest summary"
    >
      {cards.map((card) => (
        <Card key={card.label} className="rounded-lg border-border shadow-none">
          <CardContent className="p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground sm:text-xs">
              {card.label}
            </div>
            <div
              className={`mt-1 font-mono text-2xl font-bold tabular-nums ${card.color}`}
            >
              {card.value}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">{card.caption}</div>
          </CardContent>
        </Card>
      ))}
    </section>
  );
}

type UpcomingEvent = {
  item: TimeArbitrageItem;
  kind: "buy" | "sell";
  at: number;
};

function getUpcomingEvents(items: TimeArbitrageItem[], now: number) {
  if (!now) return { withinWindow: [] as UpcomingEvent[], next: null as UpcomingEvent | null };
  const upcoming = items
    .flatMap((item) => {
      const buy = item.buyHour == null ? null : nextOccurrence(item.buyHour, now);
      const sell = item.sellHour == null ? null : nextOccurrence(item.sellHour, now);
      return [
        ...(buy == null ? [] : [{ item, kind: "buy" as const, at: buy }]),
        ...(sell == null ? [] : [{ item, kind: "sell" as const, at: sell }]),
      ];
    })
    .sort((a, b) => a.at - b.at);
  const end = now + 3 * 60 * 60 * 1000;
  return {
    withinWindow: upcoming.filter((event) => event.at <= end).slice(0, 3),
    next: upcoming[0] ?? null,
  };
}

function NextUp({
  events,
  next,
  now,
  timezone,
  onSelect,
}: {
  events: UpcomingEvent[];
  next: UpcomingEvent | null;
  now: number;
  timezone: string | undefined;
  onSelect: (id: number) => void;
}) {
  return (
    <Card className="rounded-md border-gold/70 bg-card shadow-none">
      <CardContent className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex shrink-0 items-center gap-2 text-xs font-bold uppercase tracking-wide text-gold">
          <Clock3 className="h-4 w-4" />
          Next up
        </div>
        {events.length ? (
          <div className="grid min-w-0 flex-1 divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {events.map((event) => (
              <button
                type="button"
                key={`${event.item.id}-${event.kind}`}
                onClick={() => onSelect(event.item.id)}
                className="min-w-0 px-2 py-1 text-left text-xs text-gold hover:bg-gold/5 sm:px-4"
              >
                <span className="font-medium">{event.kind === "buy" ? "Buy" : "Sell"} </span>
                <span className="font-semibold">{event.item.name}</span>
                <span className="text-muted-foreground">
                  {" "}
                  <span className="font-mono">
                    {countdown(event.at - now)} ({formatEventTime(event.at, timezone)})
                  </span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
            Nothing in the next 3 hours.
            {next && (
              <>
                {" "}
                Next: <span className="text-gold">{next.item.name}</span> at{" "}
                <span className="font-mono">{formatEventTime(next.at, timezone)}</span>
              </>
            )}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function FilterBar({
  filters,
  onChange,
}: {
  filters: SearchFilters;
  onChange: (change: Partial<SearchFilters>) => void;
}) {
  return (
    <section
      className="arbitrage-filter-bar grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(10rem,1.4fr)_auto_minmax(10rem,1fr)_minmax(9rem,0.8fr)_minmax(9rem,0.8fr)_minmax(9rem,1fr)]"
      aria-label="Filter results"
    >
      <div className="relative min-w-0 flex-1 sm:min-w-48">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={filters.q}
          onChange={(event) => onChange({ q: event.target.value })}
          placeholder="Filter items…"
          aria-label="Filter items"
          className="pl-9"
        />
      </div>
      <ToggleGroup
        type="single"
        value={filters.membership}
        onValueChange={(value) => {
          if (value) onChange({ membership: value as Membership });
        }}
        aria-label="Membership filter"
        className="shrink-0 rounded-md border border-border bg-card p-0.5"
      >
        {(["all", "members", "f2p"] as const).map((membership) => (
          <ToggleGroupItem
            key={membership}
            value={membership}
            className="h-8 px-3 text-xs capitalize data-[state=on]:bg-gold/15 data-[state=on]:text-gold"
          >
            {membership === "f2p" ? "F2P" : membership === "all" ? "All" : "Members"}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Select
        value={String(filters.minWin)}
        onValueChange={(value) => onChange({ minWin: Number(value) as SearchFilters["minWin"] })}
      >
        <SelectTrigger className="w-full font-mono sm:w-full" aria-label="Minimum historical win rate">
          <SelectValue>{`Min win rate: ${filters.minWin === 0 ? "Any" : `${filters.minWin}%`}`}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {HISTORICAL_WIN_CHOICES.map((value) => (
            <SelectItem key={value} value={String(value)} className="font-mono">
              {value === 0 ? "Any" : `${value}%`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={String(filters.minRoi)}
        onValueChange={(value) => onChange({ minRoi: Number(value) as SearchFilters["minRoi"] })}
      >
        <SelectTrigger className="w-full font-mono sm:w-full" aria-label="Minimum net ROI">
          <SelectValue>{`Min net ROI: ${filters.minRoi === 0 ? "Any" : `${filters.minRoi}%`}`}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {HISTORICAL_ROI_CHOICES.map((value) => (
            <SelectItem key={value} value={String(value)} className="font-mono">
              {value === 0 ? "Any" : `${value}%`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={String(filters.minVolume)}
        onValueChange={(value) =>
          onChange({ minVolume: Number(value) as SearchFilters["minVolume"] })
        }
      >
        <SelectTrigger className="w-full font-mono sm:w-full" aria-label="Minimum 24-hour volume">
          <SelectValue>{`Min volume: ${fmt(filters.minVolume)}`}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {[1_000, 10_000, 100_000].map((value) => (
            <SelectItem key={value} value={String(value)} className="font-mono">
              {fmt(value)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={filters.sort} onValueChange={(value) => onChange({ sort: value as SortMode })}>
        <SelectTrigger className="w-full sm:w-full" aria-label="Sort items">
          <SelectValue>{`Sort: ${sortLabel(filters.sort)}`}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="best">Best overall</SelectItem>
          <SelectItem value="win">Win %</SelectItem>
          <SelectItem value="net">Avg net %</SelectItem>
          <SelectItem value="limit">Per limit</SelectItem>
          <SelectItem value="volume">Volume</SelectItem>
          <SelectItem value="next-buy">Next buy time</SelectItem>
        </SelectContent>
      </Select>
    </section>
  );
}

function sortLabel(sort: SortMode) {
  return {
    best: "Best overall",
    win: "Win %",
    net: "Avg net %",
    limit: "Per limit",
    volume: "Volume",
    "next-buy": "Next buy time",
  }[sort];
}

function filterItems(items: TimeArbitrageItem[], filters: SearchFilters, now: number) {
  const term = filters.q.trim().toLocaleLowerCase();
  return items
    .filter((item) => {
      if (term && !item.name.toLocaleLowerCase().includes(term)) return false;
      if (filters.membership === "members" && !item.members) return false;
      if (filters.membership === "f2p" && item.members) return false;
      return matchesHistoricalThresholds(item, filters.minWin, filters.minRoi) && item.volume24h >= filters.minVolume;
    })
    .sort((a, b) => {
      if (filters.sort === "win") return b.winPct - a.winPct;
      if (filters.sort === "net") return b.avgNetPct - a.avgNetPct;
      if (filters.sort === "limit") return (b.perLimit ?? -Infinity) - (a.perLimit ?? -Infinity);
      if (filters.sort === "volume") return b.volume24h - a.volume24h;
      if (filters.sort === "next-buy") {
        return nextOccurrence(a.buyHour ?? 0, now) - nextOccurrence(b.buyHour ?? 0, now);
      }
      const score = (item: TimeArbitrageItem) =>
        (item.winPct / 100) * item.avgNetPct * Math.log10(item.volume24h);
      return score(b) - score(a);
    });
}

function ResultsTable({
  items,
  expandedId,
  setExpandedId,
  rowRefs,
  now,
  timezone,
}: {
  items: TimeArbitrageItem[];
  expandedId: number | null;
  setExpandedId: (id: number | null) => void;
  rowRefs: { current: Map<number, HTMLElement> };
  now: number;
  timezone: string | undefined;
}) {
  return (
    <div className="arbitrage-results min-w-0 overflow-x-auto rounded-md border border-border bg-card">
      <Table className="min-w-[980px] table-fixed border-separate border-spacing-0">
        <TableHeader>
          <TableRow className="bg-card hover:bg-card">
            <TableHead className="pinned-cell w-[20%]">Item</TableHead>
            <TableHead className="w-[15%]">Record</TableHead>
            <TableHead className="w-[11%]">Buy</TableHead>
            <TableHead className="w-8 text-center" aria-label="Direction" />
            <TableHead className="w-[11%]">Sell</TableHead>
            <TableHead className="w-[13%]">Net / trade</TableHead>
            <TableHead className="w-[12%]">Per limit</TableHead>
            <TableHead className="w-[11%]">Volume 24h</TableHead>
            <TableHead className="w-10" aria-label="Expand" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => {
            const expanded = expandedId === item.id;
            const soon =
              item.buyHour != null && nextOccurrence(item.buyHour, now) - now <= 60 * 60 * 1000;
            return (
              <Fragment key={item.id}>
                <TableRow
                  ref={(element) => {
                    if (element) rowRefs.current.set(item.id, element);
                    else rowRefs.current.delete(item.id);
                  }}
                  tabIndex={0}
                  aria-expanded={expanded}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setExpandedId(expanded ? null : item.id);
                    }
                  }}
                  onClick={() => setExpandedId(expanded ? null : item.id)}
                  className={`cursor-pointer ${expanded ? "bg-accent/40" : ""} ${soon ? "border-l-2 border-l-gold" : ""}`}
                >
                  <TableCell className="pinned-cell font-medium">
                    <ItemLabel item={item} />
                  </TableCell>
                  <TableCell>
                    <Record item={item} />
                  </TableCell>
                  <TableCell>
                    <TimePrice
                      hour={item.buyHour}
                      price={item.expectedBuyGp}
                      timezone={timezone}
                      now={now}
                    />
                  </TableCell>
                  <TableCell className="text-center text-muted-foreground">
                    <ArrowRight className="mx-auto h-4 w-4" />
                  </TableCell>
                  <TableCell>
                    <TimePrice
                      hour={item.sellHour}
                      price={item.expectedSellGp}
                      timezone={timezone}
                      now={now}
                    />
                  </TableCell>
                  <TableCell>
                    <NetTrade item={item} />
                  </TableCell>
                  <TableCell className="font-mono tabular-nums">
                    <span
                      className={
                        item.perLimit != null && item.perLimit >= 0 ? "text-up" : "text-down"
                      }
                    >
                      {signedGp(item.perLimit)}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono tabular-nums">
                    {formatVolume(item.volume24h)}
                  </TableCell>
                  <TableCell className="text-center text-muted-foreground">
                    {expanded ? (
                      <ChevronUp className="mx-auto h-4 w-4 text-gold" />
                    ) : (
                      <ChevronDown className="mx-auto h-4 w-4" />
                    )}
                  </TableCell>
                </TableRow>
                {expanded && (
                  <TableRow className="bg-background hover:bg-background">
                    <TableCell colSpan={9} className="p-2 sm:p-3">
                      <Collapsible open>
                        <CollapsibleContent>
                          <ItemDetails item={item} timezone={timezone} now={now} />
                        </CollapsibleContent>
                      </Collapsible>
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function MobileResultCard({
  item,
  expanded,
  onToggle,
  cardRefs,
  now,
  timezone,
}: {
  item: TimeArbitrageItem;
  expanded: boolean;
  onToggle: () => void;
  cardRefs: { current: Map<number, HTMLElement> };
  now: number;
  timezone: string | undefined;
}) {
  const soon = item.buyHour != null && nextOccurrence(item.buyHour, now) - now <= 60 * 60 * 1000;
  return (
    <Card
      ref={(element) => {
        if (element) cardRefs.current.set(item.id, element);
        else cardRefs.current.delete(item.id);
      }}
      className={`rounded-lg border-border shadow-none ${soon ? "border-l-2 border-l-gold" : ""}`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="w-full p-3 text-left"
      >
        <div className="flex items-start justify-between gap-2">
          <ItemLabel item={item} />
          <span className="shrink-0 rounded border border-up/40 bg-up/10 px-2 py-0.5 font-mono text-xs text-up">
            {Math.round(item.winPct)}%
          </span>
        </div>
        <div className="mt-2 font-mono text-xs tabular-nums">
          Buy {formatHour(item.buyHour, timezone, now)} · {fmt(item.expectedBuyGp)} gp{" "}
          <span className="text-muted-foreground">→</span> Sell{" "}
          {formatHour(item.sellHour, timezone, now)} · {fmt(item.expectedSellGp)} gp
        </div>
        <div
          className={`mt-1 font-mono text-xs tabular-nums ${item.expectedNetGp != null && item.expectedNetGp >= 0 ? "text-up" : "text-down"}`}
        >
          {signedGp(item.expectedNetGp)} ({signedPercent(item.expectedNetPct)}) ·{" "}
          {signedGp(item.perLimit)} per limit
        </div>
        <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
          <Record item={item} compact />
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-gold" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </div>
      </button>
      {expanded && (
        <Collapsible open>
          <CollapsibleContent className="border-t border-border p-3">
            <ItemDetails item={item} timezone={timezone} now={now} />
          </CollapsibleContent>
        </Collapsible>
      )}
    </Card>
  );
}

function ItemLabel({ item }: { item: TimeArbitrageItem }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <img
        src={iconUrl(item.icon)}
        alt=""
        loading="lazy"
        className="h-7 w-7 shrink-0 object-contain [image-rendering:pixelated]"
      />
      <span className="min-w-0 truncate">{item.name}</span>
      {item.members && (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Star
                className="h-3.5 w-3.5 shrink-0 fill-gold text-gold"
                aria-label="Members item"
              />
            </TooltipTrigger>
            <TooltipContent>Members item</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
    </span>
  );
}

function Record({ item, compact = false }: { item: TimeArbitrageItem; compact?: boolean }) {
  return (
    <div className={compact ? "flex items-center gap-2" : "min-w-24"}>
      <div className="font-mono text-xs tabular-nums text-foreground" title={`${item.wins} wins from ${item.trades} simulated trades`} aria-label={`${item.wins} wins from ${item.trades} simulated trades`}>
        {item.wins}/{item.trades}
      </div>
      <div className="mt-1 flex items-center gap-1.5">
        <div className="h-1.5 min-w-10 flex-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-up"
            style={{ width: `${Math.min(100, item.winPct)}%` }}
          />
        </div>
        <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
          {Math.round(item.winPct)}%
        </span>
      </div>
    </div>
  );
}

function TimePrice({
  hour,
  price,
  timezone,
  now,
}: {
  hour: number | null;
  price: number | null;
  timezone: string | undefined;
  now: number;
}) {
  return (
    <div className="font-mono text-xs tabular-nums">
      <div>{formatHour(hour, timezone, now)}</div>
      <div className="text-foreground">{fmt(price)} gp</div>
    </div>
  );
}

function NetTrade({ item }: { item: TimeArbitrageItem }) {
  const positive = item.expectedNetGp != null && item.expectedNetGp >= 0;
  return (
    <div className={`font-mono text-xs tabular-nums ${positive ? "text-up" : "text-down"}`}>
      <span>{signedGp(item.expectedNetGp)} gp</span>{" "}
      <span className="ml-1">{signedPercent(item.expectedNetPct)}</span>
    </div>
  );
}

function ItemDetails({
  item,
  timezone,
  now,
}: {
  item: TimeArbitrageItem;
  timezone: string | undefined;
  now: number;
}) {
  const chartData = useMemo(
    () =>
      item.hourProfile
        .map((price, utcHour) => ({
          utcHour,
          hour: formatHour(utcHour, timezone, now),
          price,
          tag: utcHour === item.buyHour ? "BUY" : utcHour === item.sellHour ? "SELL" : "",
        }))
        .sort((a, b) => a.hour.localeCompare(b.hour)),
    [item.hourProfile, item.buyHour, item.sellHour, timezone, now],
  );
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2 lg:grid-cols-[minmax(0,2.2fr)_minmax(17rem,1fr)]">
      <Card className="min-w-0 overflow-hidden rounded-lg border-border shadow-none">
        <CardHeader className="p-3 pb-0">
          <CardTitle className="text-sm font-medium">
            Typical price by hour ({timezone === "UTC" ? "UTC" : "local"})
          </CardTitle>
        </CardHeader>
        <CardContent className="min-w-0 overflow-hidden p-2 pt-1">
          <div className="w-full overflow-x-auto">
            <ChartContainer
              config={chartConfig}
              className="h-48 min-w-[600px] w-full aspect-auto text-xs lg:h-52"
            >
              <BarChart data={chartData} margin={{ top: 24, right: 12, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis
                  dataKey="hour"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 10, fontFamily: "var(--font-mono)" }}
                />
                <YAxis
                  width={48}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 10, fontFamily: "var(--font-mono)" }}
                  tickFormatter={(value: number) => fmt(value, true)}
                />
                <ChartTooltip
                  cursor={false}
                  content={
                    <ChartTooltipContent
                      labelFormatter={(label) => String(label)}
                      formatter={(value) => (
                        <span className="font-mono">{fmt(Number(value))} gp</span>
                      )}
                    />
                  }
                />
                <Bar dataKey="price" radius={[2, 2, 0, 0]}>
                  {chartData.map((point) => (
                    <Cell
                      key={point.utcHour}
                      fill={
                        point.utcHour === item.buyHour
                          ? "var(--up)"
                          : point.utcHour === item.sellHour
                            ? "var(--gold)"
                            : "var(--muted-foreground)"
                      }
                      fillOpacity={
                        point.utcHour === item.buyHour || point.utcHour === item.sellHour ? 1 : 0.45
                      }
                    />
                  ))}
                  <LabelList dataKey="tag" position="top" content={<HourTagLabel />} />
                </Bar>
              </BarChart>
            </ChartContainer>
          </div>
        </CardContent>
      </Card>
      <Card className="rounded-lg border-border shadow-none">
        <CardContent className="space-y-1.5 p-3">
          <DetailLine label="Historical sample" value={`${item.trades} simulated trades`} />
          <DetailLine label="Average historical net ROI" value={signedPercent(item.avgNetPct)} />
          <DetailLine label="Average losing trade" value={item.averageLossPct == null ? "No losing trades" : signedPercent(item.averageLossPct)} negative />
          <DetailLine label="Worst trade" value={`${signedPercent(item.worstNetPct)}`} negative />
          <DetailLine label="Lost >5%" value={`${item.lostOver5Count} of ${item.trades}`} />
          <DetailLine label="Buy limit" value={fmt(item.buyLimit)} />
          <div>
            <div className="mb-1.5 text-xs text-muted-foreground">Last 14 days</div>
            <div className="flex flex-wrap gap-1" aria-label="Last 14 days backtest results">
              {item.last14.map((status, index) => (
                <span
                  key={`${item.id}-${index}`}
                  title={status === "none" ? "No trade" : status}
                  className={`h-3 w-3 rounded-sm ${
                    status === "win" ? "bg-up" : status === "loss" ? "bg-down" : "bg-muted"
                  }`}
                />
              ))}
            </div>
          </div>
          <Button
            asChild
            variant="outline"
            className="mt-1 h-9 w-full border-gold text-gold hover:bg-gold/10 hover:text-gold"
          >
            <Link
              to="/item/$slug"
              params={{ slug: slugify(item.name) }}
              className="inline-flex items-center justify-center gap-2"
            >
              Open item page <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function HourTagLabel({ x, y, value }: { x?: number; y?: number; value?: string }) {
  if (!value || x == null || y == null) return null;
  const buy = value === "BUY";
  return (
    <text
      x={x}
      y={y - 4}
      textAnchor="middle"
      fill={buy ? "var(--up)" : "var(--gold)"}
      fontSize={10}
      fontWeight={700}
    >
      {value}
    </text>
  );
}

function DetailLine({
  label,
  value,
  negative = false,
}: {
  label: string;
  value: string;
  negative?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-1.5 last:border-0">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={`font-mono text-xs tabular-nums ${negative ? "text-down" : ""}`}>
        {value}
      </span>
    </div>
  );
}

function nextOccurrence(hourUtc: number, now: number) {
  if (!now) return Number.MAX_SAFE_INTEGER;
  const date = new Date(now);
  date.setUTCHours(hourUtc, 0, 0, 0);
  if (date.getTime() <= now) date.setUTCDate(date.getUTCDate() + 1);
  return date.getTime();
}

function formatHour(hourUtc: number | null, timezone: string | undefined, now: number) {
  return formatTimeArbitrageHour(hourUtc, now, timezone);
}

function formatEventTime(timestamp: number, timezone?: string) {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    ...(timezone ? { timeZone: timezone } : {}),
  }).format(timestamp);
}

function formatPlanDate(timestamp: number, timezone?: string) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(timezone ? { timeZone: timezone } : {}),
  })
    .format(timestamp)
    .replace(",", "");
}

function formatAge(now: number, at: number) {
  if (!now) return "just now";
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes === 1) return "1 min ago";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ago`;
}

function countdown(milliseconds: number) {
  const minutes = Math.max(0, Math.floor(milliseconds / 60_000));
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `in ${hours} h ${remainder} min` : `in ${hours} h`;
}

function signedPercent(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
}

function signedGp(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${fmt(value)}`;
}

function formatVolume(volume: number) {
  return fmt(volume, true).toUpperCase();
}
