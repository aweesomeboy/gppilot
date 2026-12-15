import {
  MARKET_CATEGORIES,
  ALCH_CATEGORIES,
  CATEGORY_LABELS,
  categorySort,
  type MarketCategory,
} from "@/lib/market-categories";
import { TimeAgo } from "@/components/TimeAgo";
import { MarketAiSummary } from "@/components/MarketAiSummary";
import { SetsScreener } from "@/components/SetsScreener";
import { MarketPortfolio } from "@/components/MarketPortfolio";
import { portfolioTotals, usePortfolioTrades } from "@/lib/portfolio-tracker";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useState, type KeyboardEvent } from "react";
import {
  Activity,
  ArrowDownUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Coins,
  Flame,
  Package,
  Search,
  Shield,
  TrendingUp,
  Vault,
} from "lucide-react";
import { fmt, iconUrl, marketQuery, NATURE_RUNE_ID, signed } from "@/lib/osrs";
import { ListFilters, type FilterField } from "@/components/ListFilters";
import { Button } from "@/components/ui/button";
import { emptyFilters } from "@/lib/list-filters";
import { Confidence, Momentum } from "@/components/Indicators";
import {
  affordableQuantity,
  compareNumbers,
  filterFlips,
  filterMarketTab,
  screenerItems,
  type BuyMode,
  type MarketTab,
  type RiskProfile,
  type ScreenerItem,
} from "@/lib/market-screener";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Flipstone — OSRS Market Screener & Arbitrage Hub" },
      {
        name: "description",
        content:
          "Screen live OSRS flips, making and breaking sets, high alchemy profits, Death’s Coffer savings and price surges with price, profit, volume and budget filters.",
      },
      { property: "og:title", content: "Flipstone — OSRS Market Screener & Arbitrage Hub" },
      {
        property: "og:description",
        content:
          "Live Grand Exchange opportunities across flipping, set exchanges, alchemy, coffer savings and market flux.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(marketQuery),
  component: MarketHub,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return (
      <div className="p-10 text-center">
        Couldn't load prices: {error instanceof Error ? error.message : "Price source unavailable"}{" "}
        <Button variant="ghost" onClick={() => router.invalidate()}>
          Retry
        </Button>
      </div>
    );
  },
});

const TABS = [
  { key: "flips", label: "Flips", icon: ArrowDownUp },
  { key: "alch", label: "High Alch", icon: Flame },
  { key: "coffer", label: "Death’s Coffer", icon: Vault },
  { key: "flux", label: "Market Flux", icon: Activity },
  { key: "sets", label: "Sets", icon: Package },
] as const;
const PER_PAGE = 50;
type Column = {
  key: keyof ScreenerItem;
  label: string;
  format?: "gp" | "signed" | "percent" | "number" | "spike";
  tone?: boolean;
  hint?: string;
};
const COLUMNS: Record<MarketTab, Column[]> = {
  flips: [
    { key: "low", label: "Patient buy", format: "gp" },
    { key: "high", label: "Patient sell", format: "gp" },
    { key: "tax", label: "GE tax", format: "gp" },
    { key: "profit", label: "Net profit", format: "signed", tone: true },
    {
      key: "instantProfit",
      label: "Instant net",
      format: "signed",
      tone: true,
      hint: "Buy at the latest high quote and sell at the latest low quote, after tax",
    },
    {
      key: "breakEvenSell",
      label: "Break-even sell",
      format: "gp",
      hint: "Minimum sale price after GE tax to recover the patient buy quote",
    },
    {
      key: "stressProfit5",
      label: "Net at −5%",
      format: "signed",
      tone: true,
      hint: "Scenario: patient sell quote falls 5%; not a forecast",
    },
    { key: "roi", label: "ROI", format: "percent", tone: true },
    { key: "limit", label: "4h limit", format: "number" },
    { key: "potential", label: "Profit / limit", format: "signed", tone: true },
    { key: "budgetedFlipProfit", label: "Budgeted 4h GP", format: "signed", tone: true },
    {
      key: "gpPerLimitHour",
      label: "GP / limit-hour est.",
      format: "signed",
      tone: true,
      hint: "Budgeted profit per buy-slot-hour; assumes the full limit fills once per four hours and ignores sell-offer time",
    },
    { key: "quantity", label: "Affordable qty", format: "number" },
    { key: "fluxChange", label: "5m vs 24h", format: "percent", tone: true },
    { key: "volumeSpike", label: "Volume spike", format: "spike" },
    { key: "volume", label: "Volume / 24h", format: "number" },
    { key: "confidence", label: "Confidence" },
    { key: "momentum", label: "Momentum" },
  ],
  alch: [
    { key: "buyPrice", label: "Buy price", format: "gp" },
    { key: "highalch", label: "Alch value", format: "gp" },
    { key: "alchCost", label: "Item + nature", format: "gp" },
    { key: "alchProfit", label: "Profit / alch", format: "signed", tone: true },
    { key: "alchRoi", label: "Alch ROI", format: "percent", tone: true },
    {
      key: "alchHourly",
      label: "Profit / hour (est.)",
      format: "signed",
      tone: true,
      hint: "1,200 casts/hour; assumes enough items and a fire staff",
    },
    { key: "limit", label: "4h limit", format: "number" },
    { key: "alchLimitProfit", label: "4h profit (budgeted)", format: "signed", tone: true },
    { key: "quantity", label: "Affordable qty", format: "number" },
    { key: "volume", label: "Volume / 24h", format: "number" },
  ],
  coffer: [
    { key: "buyPrice", label: "Buy price", format: "gp" },
    { key: "guidePrice", label: "GE guide", format: "gp" },
    { key: "cofferCredit", label: "105% credit", format: "gp" },
    { key: "cofferSaving", label: "GP saved / item", format: "signed", tone: true },
    {
      key: "cofferDiscount",
      label: "Fee discount",
      format: "percent",
      tone: true,
      hint: "Savings as a percentage of coffer credit, not investment ROI",
    },
    { key: "limit", label: "4h limit", format: "number" },
    { key: "cofferPotential", label: "Potential savings", format: "signed", tone: true },
    { key: "quantity", label: "Affordable qty", format: "number" },
    { key: "volume", label: "Volume / 24h", format: "number" },
  ],
  flux: [
    { key: "high", label: "Instant buy", format: "gp" },
    { key: "low", label: "Instant sell", format: "gp" },
    { key: "fluxChange", label: "5m vs 24h", format: "percent", tone: true },
    { key: "momentum", label: "Momentum" },
    { key: "recentVolume", label: "5m trades", format: "number" },
    { key: "volumeSpike", label: "Volume spike", format: "spike" },
    { key: "volume", label: "Volume / 24h", format: "number" },
    { key: "confidence", label: "Confidence" },
  ],
};
const FIELDS: Record<MarketTab, FilterField[]> = {
  flips: [
    { key: "low", label: "Buy price", unit: "gp" },
    { key: "profit", label: "Net profit", unit: "gp" },
    { key: "instantProfit", label: "Instant net", unit: "gp" },
    { key: "breakEvenSell", label: "Break-even sell", unit: "gp" },
    { key: "stressProfit5", label: "Net at −5%", unit: "gp" },
    { key: "roi", label: "ROI", unit: "%" },
    { key: "volume", label: "Daily volume" },
    { key: "limit", label: "4h buy limit" },
    { key: "potential", label: "Profit per limit", unit: "gp" },
    { key: "budgetedFlipProfit", label: "Budgeted 4h GP", unit: "gp" },
    { key: "gpPerLimitHour", label: "GP / buy-slot-hour", unit: "gp" },
    { key: "fluxChange", label: "5m vs 24h", unit: "%" },
    { key: "volumeSpike", label: "Volume spike", unit: "×" },
    { key: "confidence", label: "Confidence", unit: "0–100" },
    { key: "momentum", label: "Momentum", unit: "%" },
  ],
  alch: [
    { key: "buyPrice", label: "Buy price", unit: "gp" },
    { key: "profit", label: "Profit per alch", unit: "gp" },
    { key: "roi", label: "Alch ROI", unit: "%" },
    { key: "alchHourly", label: "Hourly profit", unit: "gp" },
    { key: "limit", label: "4h buy limit" },
    { key: "volume", label: "Daily volume" },
  ],
  coffer: [
    { key: "buyPrice", label: "Buy price", unit: "gp" },
    { key: "profit", label: "Savings per item", unit: "gp" },
    { key: "cofferDiscount", label: "Fee discount", unit: "%" },
    { key: "cofferPotential", label: "Potential savings", unit: "gp" },
    { key: "limit", label: "4h buy limit" },
    { key: "volume", label: "Daily volume" },
  ],
  flux: [
    { key: "fluxChange", label: "Price change", unit: "%" },
    { key: "volumeSpike", label: "Volume spike", unit: "×" },
    { key: "recentVolume", label: "5m volume" },
    { key: "volume", label: "Daily volume" },
    { key: "confidence", label: "Confidence", unit: "0–100" },
    { key: "momentum", label: "Momentum", unit: "%" },
  ],
};
const DEFAULT_SORT: Record<MarketTab, keyof ScreenerItem> = {
  flips: "gpPerLimitHour",
  alch: "alchProfit",
  coffer: "cofferDiscount",
  flux: "volumeSpike",
};
const selectClass =
  "h-9 rounded-md border border-input bg-card px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring";

function MarketHub() {
  const { data } = useSuspenseQuery(marketQuery);
  const [tab, setTab] = useState<MarketTab | "sets">("flips");
  const [category, setCategory] = useState<MarketCategory>("all");
  const [q, setQ] = useState("");
  const [cashInput, setCashInput] = useState("");
  const [risk, setRisk] = useState<RiskProfile>("balanced");
  const [mode, setMode] = useState<BuyMode>("instant");
  const [radar, setRadar] = useState("all");
  const [filters, setFilters] = useState(emptyFilters);
  const [sort, setSort] = useState<keyof ScreenerItem>(DEFAULT_SORT.flips);
  const [direction, setDirection] = useState<1 | -1>(-1);
  const [page, setPage] = useState(0);
  const { trades, setTrades, storageError } = usePortfolioTrades();
  const cashNumber = Number(cashInput);
  const cashInvalid = cashInput !== "" && (!Number.isFinite(cashNumber) || cashNumber < 0);
  const cash = cashInput === "" || cashInvalid ? null : Math.floor(cashNumber);
  const budgetForScreener =
    cash == null ? null : Math.max(0, cash - portfolioTotals(trades, data.items).invested);
  const metrics = useMemo(
    () => screenerItems(data.items, budgetForScreener, mode),
    [data, budgetForScreener, mode],
  );
  const nature = data.items.find((item) => item.id === NATURE_RUNE_ID)?.high ?? null;
  const summary = useMemo(
    () => ({
      volume: metrics.reduce((sum, m) => sum + m.volume, 0),
      flips: metrics.filter((m) => (m.profit ?? 0) > 0).length,
      alchs: metrics.filter((m) => (m.alchProfit ?? 0) > 0).length,
      signals: metrics.filter((m) => m.signal != null).length,
    }),
    [metrics],
  );
  const rows = useMemo(() => {
    const filtered =
      tab === "sets"
        ? []
        : tab === "flips"
          ? filterFlips(metrics, {
              cash: budgetForScreener,
              cashInvalid,
              risk,
              filters,
              query: q,
              category,
            })
          : filterMarketTab(metrics, tab, {
              cash: budgetForScreener,
              cashInvalid,
              filters,
              query: q,
              radar,
              category,
            });
    return filtered.sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name) * direction
        : compareNumbers(a[sort], b[sort], direction),
    );
  }, [
    metrics,
    tab,
    q,
    budgetForScreener,
    cashInvalid,
    filters,
    risk,
    radar,
    sort,
    direction,
    category,
  ]);
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const currentPage = Math.min(page, pages - 1);
  const columns = tab === "sets" ? [] : COLUMNS[tab];
  const chooseTab = (next: MarketTab | "sets") => {
    setCategory("all");
    setRadar("all");
    setTab(next);
    setSort(next === "sets" ? "profit" : DEFAULT_SORT[next]);
    setDirection(-1);
    setPage(0);
    setFilters((old) => ({ ...old, ranges: {} }));
  };
  const tabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? TABS.length - 1
          : (index + (event.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length;
    const target = TABS[next];
    if (target) {
      chooseTab(target.key);
      document.getElementById(`tab-${target.key}`)?.focus();
    }
  };
  const sortBy = (key: keyof ScreenerItem) => {
    setSort(key);
    setDirection(sort === key && direction === -1 ? 1 : -1);
    setPage(0);
  };
  const isArbitrage = tab === "alch" || tab === "coffer";
  return (
    <main className="mx-auto w-full min-w-0 px-4 py-6 sm:px-6 sm:py-8">
      <div className="mb-6 grid min-w-0 gap-3 sm:flex sm:items-end sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase text-gold">
            <Activity className="h-4 w-4" />
            Live Grand Exchange
          </div>
          <h1 className="break-words font-display text-2xl font-bold sm:text-3xl">
            Market Screener & Arbitrage Hub
          </h1>
        </div>
        <div className="text-xs text-muted-foreground">
          RuneScape Wiki prices · updated <TimeAgo t={Math.floor(data.at / 1000)} />
        </div>
      </div>
      <div
        aria-label="Market summary"
        className="mb-5 flex gap-3 overflow-x-auto snap-x snap-mandatory pb-2 sm:mb-7 sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 lg:grid-cols-4"
      >
        {[
          {
            label: "Trades / 24h",
            value: fmt(summary.volume, true),
            icon: Activity,
            cls: "text-foreground",
            sub: `${data.items.length.toLocaleString()} tracked items`,
          },
          {
            label: "Positive-margin flips",
            value: fmt(summary.flips),
            icon: TrendingUp,
            cls: "text-up",
            sub: "After 2% GE tax",
          },
          {
            label: "Profitable alchs",
            value: fmt(summary.alchs),
            icon: Flame,
            cls: "text-gold",
            sub: `Nature rune ${fmt(nature)} gp · ${mode} buy`,
          },
          {
            label: "Flux signals",
            value: fmt(summary.signals),
            icon: Activity,
            cls: "text-down",
            sub: "≥5% move · ≥2× volume",
          },
        ].map(({ label, value, icon: Icon, cls, sub }) => (
          <div
            key={label}
            className="min-w-0 w-56 shrink-0 snap-start rounded-lg border border-border bg-card p-3 sm:w-auto sm:p-4"
          >
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-xs text-muted-foreground">
              <span className="min-w-0">{label}</span>
              <Icon className={`h-4 w-4 shrink-0 ${cls}`} />
            </div>
            <div className={`mt-2 font-mono text-2xl font-semibold ${cls}`}>{value}</div>
            <div className="mt-1 text-xs text-muted-foreground">{sub}</div>
          </div>
        ))}
      </div>
      <div
        role="tablist"
        aria-label="Market screeners"
        className="mb-5 flex gap-1 overflow-x-auto border-b border-border pb-2"
      >
        {TABS.map(({ key, label, icon: Icon }, index) => (
          <Button
            key={key}
            id={`tab-${key}`}
            role="tab"
            aria-selected={tab === key}
            aria-controls={`panel-${key}`}
            tabIndex={tab === key ? 0 : -1}
            variant="ghost"
            onKeyDown={(event) => tabKey(event, index)}
            onClick={() => chooseTab(key)}
            className={`h-11 shrink-0 justify-center px-4 ${tab === key ? "bg-gold/10 text-gold" : "text-muted-foreground"}`}
          >
            <Icon />
            {label}
            {key !== "sets" && (
              <span className="hidden font-mono text-xs sm:inline">
                {key === "flips"
                  ? summary.flips
                  : key === "alch"
                    ? summary.alchs
                    : key === "flux"
                      ? summary.signals
                      : metrics.filter((m) => (m.cofferSaving ?? 0) > 0).length}
              </span>
            )}
          </Button>
        ))}
      </div>
      <MarketPortfolio
        items={data.items}
        cash={cash}
        signals={metrics}
        trades={trades}
        setTrades={setTrades}
        storageError={storageError}
      />
      <section role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "sets" ? (
          <SetsScreener items={data.items} />
        ) : (
          <>
            <div className="mb-4 grid min-w-0 gap-3 border-b border-border pb-4 sm:grid-cols-3">
              {(tab === "flips" || tab === "alch") && (
                <label className="flex min-w-0 flex-col gap-1.5 text-xs text-muted-foreground">
                  Category
                  <select
                    aria-label="Opportunity category"
                    value={category}
                    className={`${selectClass} w-full min-w-0`}
                    onChange={(event) => {
                      const next = (tab === "alch" ? ALCH_CATEGORIES : MARKET_CATEGORIES).find(
                        (value) => value === event.target.value,
                      );
                      if (!next) return;
                      setCategory(next);
                      setSort(categorySort(next, tab));
                      setDirection(-1);
                      setPage(0);
                    }}
                  >
                    {(tab === "alch" ? ALCH_CATEGORIES : MARKET_CATEGORIES).map((key) => (
                      <option key={key} value={key}>
                        {CATEGORY_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex min-w-0 flex-col gap-1.5 text-xs text-muted-foreground">
                Sort by
                <select
                  aria-label="Sort opportunities"
                  value={sort}
                  className={`${selectClass} w-full min-w-0`}
                  onChange={(event) => {
                    const next = [...columns.map((column) => column.key), "name" as const].find(
                      (key) => key === event.target.value,
                    );
                    if (next) {
                      setSort(next);
                      setPage(0);
                    }
                  }}
                >
                  <option value="name">Item name</option>
                  {columns.map((column) => (
                    <option key={column.key} value={column.key}>
                      {column.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-xs text-muted-foreground">
                Order
                <select
                  aria-label="Sort direction"
                  value={direction}
                  className={`${selectClass} w-full min-w-0`}
                  onChange={(event) => {
                    setDirection(event.target.value === "1" ? 1 : -1);
                    setPage(0);
                  }}
                >
                  <option value="-1">Highest first</option>
                  <option value="1">Lowest first</option>
                </select>
              </label>
              {category !== "all" && (
                <div className="flex items-center gap-2 sm:col-span-3">
                  <span className="text-xs text-gold">{CATEGORY_LABELS[category]}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setCategory("all");
                      setSort(DEFAULT_SORT[tab]);
                      setDirection(-1);
                      setPage(0);
                    }}
                  >
                    Clear category
                  </Button>
                </div>
              )}
            </div>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <label className="relative min-w-0 flex-1 basis-64">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  aria-label="Search market"
                  value={q}
                  onChange={(event) => {
                    setQ(event.target.value);
                    setPage(0);
                  }}
                  placeholder="Search items…"
                  className="h-10 w-full rounded-md border border-input bg-card pl-10 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                />
              </label>
              {tab === "flips" && (
                <label className="flex items-center gap-2 text-sm">
                  <Shield className="h-4 w-4 text-muted-foreground" />
                  <select
                    aria-label="Risk profile"
                    value={risk}
                    onChange={(event) => {
                      setRisk(event.target.value as RiskProfile);
                      setPage(0);
                    }}
                    className={selectClass}
                  >
                    <option value="conservative">Conservative</option>
                    <option value="balanced">Balanced</option>
                    <option value="aggressive">Aggressive</option>
                  </select>
                </label>
              )}
              {isArbitrage && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span>Buy mode</span>
                  {(["instant", "patient"] as const).map((next) => (
                    <Button
                      key={next}
                      size="sm"
                      variant={mode === next ? "secondary" : "ghost"}
                      aria-pressed={mode === next}
                      onClick={() => {
                        setMode(next);
                        setPage(0);
                      }}
                    >
                      {next === "instant" ? "Instant" : "Patient"}
                    </Button>
                  ))}
                </div>
              )}
              {tab === "flux" && (
                <select
                  aria-label="Radar direction"
                  value={radar}
                  onChange={(event) => {
                    setRadar(event.target.value);
                    setPage(0);
                  }}
                  className={selectClass}
                >
                  <option value="all">Dumps & pumps</option>
                  <option value="dump">Dumps only</option>
                  <option value="pump">Pumps only</option>
                </select>
              )}
            </div>
            <div className="mb-4 flex flex-wrap items-center gap-2 border-y border-border py-3">
              <span className="mr-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Coins className="h-4 w-4" />
                Cash stack
              </span>
              {[
                { label: "Any", value: "" },
                { label: "1M", value: "1000000" },
                { label: "5M", value: "5000000" },
                { label: "20M", value: "20000000" },
                { label: "100M", value: "100000000" },
              ].map(({ label, value }) => (
                <Button
                  key={label}
                  size="sm"
                  variant={cashInput === value ? "secondary" : "ghost"}
                  aria-pressed={cashInput === value}
                  onClick={() => {
                    setCashInput(value);
                    setPage(0);
                  }}
                >
                  {label}
                </Button>
              ))}
              <label className="flex max-w-full items-center gap-2 text-xs text-muted-foreground">
                <input
                  aria-label="Custom cash stack"
                  type="number"
                  min="0"
                  step="1"
                  value={cashInput}
                  onChange={(event) => {
                    setCashInput(event.target.value);
                    setPage(0);
                  }}
                  placeholder="Custom amount"
                  aria-invalid={cashInvalid}
                  className="h-8 w-40 min-w-0 rounded-md border border-input bg-card px-2 font-mono text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
                />
                GP
              </label>
              {cashInvalid && (
                <span role="alert" className="text-xs text-down">
                  Enter a non-negative cash amount.
                </span>
              )}
            </div>
            <div className="mb-4 text-xs leading-relaxed text-muted-foreground">
              {tab === "flips" && (
                <>
                  Patient buy → patient sell. Instant net assumes buying at the latest high and
                  selling at the latest low. “Net at −5%” is a stress scenario, not a forecast.
                  GP/buy-slot-hour ranks budget-sized profit divided by four, assuming one buy slot
                  is tied up for the full 4h limit; sell-offer time and actual fill times are
                  unknown. Tax: 2%, capped at 5M gp per item; sales below 50 gp are exempt.{" "}
                  {risk === "conservative"
                    ? "Conservative: confidence ≥70, volume ≥1,000/day, absolute ROI ≤10%."
                    : risk === "balanced"
                      ? "Balanced: confidence ≥40, volume ≥100/day, absolute ROI ≤30%."
                      : "Aggressive: no confidence, volume or ROI restriction."}
                </>
              )}
              {tab === "alch" && (
                <>
                  Nature rune: <span className="font-mono text-gold">{fmt(nature)} gp</span>{" "}
                  (instant buy). 1,200 casts/hour, Magic 55 and a fire staff assumed. No GE tax on
                  alchemy; hourly profit is theoretical, not fill-limited. Affordable quantity
                  includes rune cost.
                </>
              )}
              {tab === "coffer" && (
                <>
                  Credit = 105% of GE guide price, capped at 2.1B/item. Minimum guide value: 10,000
                  gp. Known restricted items excluded; newly released items may also be refused.
                  Credit cannot be withdrawn as cash.{" "}
                  <a
                    href="https://oldschool.runescape.wiki/w/Death%27s_Coffer"
                    target="_blank"
                    rel="noreferrer"
                    className="text-gold underline"
                  >
                    Check eligibility
                  </a>{" "}
                  and confirm in-game valuation before sacrificing. Guide prices via Weird Gloop,
                  cached up to 1h.
                </>
              )}
              {tab === "flux" && (
                <>
                  Radar: last completed 5-minute average vs 24h average, ≥5% move, ≥2× average 5m
                  volume and ≥10 trades. A dump is not a guaranteed rebound; a pump is not a buy
                  recommendation.
                </>
              )}
              <span className="ml-1">
                4h estimates assume limit fills; observed volume is not guaranteed liquidity.
              </span>
            </div>
            {tab === "coffer" && !metrics.some((m) => m.guidePrice != null) && (
              <div role="status" className="mb-3 border-l-2 border-gold bg-gold/10 p-3 text-sm">
                GE guide prices are unavailable; coffer opportunities cannot be valued right now.
              </div>
            )}
            {tab === "flux" && !metrics.some((m) => m.recentVolume != null) && (
              <div role="status" className="mb-3 border-l-2 border-gold bg-gold/10 p-3 text-sm">
                Short-window market data is unavailable; radar signals cannot be calculated right
                now.
              </div>
            )}
            <ListFilters
              value={filters}
              onChange={(next) => {
                setFilters(next);
                setPage(0);
              }}
              count={rows.length}
              fields={FIELDS[tab]}
              showProfitable={tab !== "flux"}
            />
            <MarketAiSummary
              rows={rows}
              tab={tab}
              at={data.at}
              cash={budgetForScreener}
              mode={mode}
            />
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {rows.length.toLocaleString()} results ·{" "}
                {budgetForScreener == null
                  ? "No budget cap"
                  : `${fmt(budgetForScreener)} gp available`}
              </span>
              <span>
                {tab === "coffer"
                  ? "Savings are fee credit, not sale profit"
                  : tab === "flux"
                    ? "Signals from observed trades"
                    : "Estimates from latest quotes"}
              </span>
            </div>
            <div
              role="region"
              aria-label="Market opportunities table"
              tabIndex={0}
              className="overflow-x-auto rounded-lg border border-border bg-card"
            >
              <table className="w-full border-separate border-spacing-0 text-sm xl:text-xs">
                <caption className="sr-only">
                  {TABS.find((item) => item.key === tab)?.label} opportunities
                </caption>
                <thead className="border-b-2 border-gold/50 bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th
                      scope="col"
                      aria-sort={
                        sort === "name" ? (direction === 1 ? "ascending" : "descending") : "none"
                      }
                      className="pinned-cell px-3 py-2 text-left"
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => sortBy("name")}
                        className="px-0"
                      >
                        Item
                        <ArrowUpDown className="h-3 w-3" />
                      </Button>
                    </th>
                    {tab === "flux" && (
                      <th scope="col" className="px-3 text-left">
                        Signal
                      </th>
                    )}
                    {columns.map((column) => (
                      <th
                        key={column.key}
                        scope="col"
                        aria-sort={
                          sort === column.key
                            ? direction === 1
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="px-2 py-2 text-right"
                      >
                        <Button
                          variant="ghost"
                          size="sm"
                          title={column.hint}
                          onClick={() => sortBy(column.key)}
                          className={`h-auto min-h-9 w-full justify-end gap-1 whitespace-normal px-0 text-right text-xs leading-tight ${sort === column.key ? "text-gold" : ""}`}
                        >
                          <span>{column.label}</span>
                          {sort === column.key ? (
                            direction === -1 ? (
                              " ↓"
                            ) : (
                              " ↑"
                            )
                          ) : (
                            <ArrowUpDown className="h-3 w-3 shrink-0" />
                          )}
                        </Button>
                      </th>
                    ))}
                    <th scope="col" className="whitespace-nowrap px-3 text-right">
                      Last trade
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(currentPage * PER_PAGE, (currentPage + 1) * PER_PAGE).map((m) => (
                    <tr
                      key={m.id}
                      className="border-b border-border/60 odd:bg-muted/20 hover:bg-accent/50"
                    >
                      <td className="pinned-cell px-3 py-2">
                        <Link
                          to="/item/$slug"
                          params={{ slug: m.slug }}
                          className="flex w-40 items-center gap-2 text-gold hover:underline sm:w-48"
                        >
                          <img
                            src={iconUrl(m.icon)}
                            alt=""
                            loading="lazy"
                            className="h-7 w-7 shrink-0 object-contain [image-rendering:pixelated]"
                          />
                          <div className="min-w-0 break-words">
                            <span>{m.name}</span>
                            <span className="block text-[10px] text-muted-foreground">
                              {m.members ? "Members" : "F2P"}
                            </span>
                          </div>
                        </Link>
                      </td>
                      {tab === "flux" && (
                        <td className="px-3">
                          <span
                            className={`whitespace-nowrap rounded px-2 py-1 text-xs font-semibold ${m.signal === "dump" ? "bg-down/15 text-down" : "bg-up/15 text-up"}`}
                          >
                            {m.signal === "dump" ? "↓ Dump" : "↑ Pump"}
                          </span>
                        </td>
                      )}
                      {columns.map((column) => (
                        <td
                          key={column.key}
                          className="whitespace-nowrap px-2 py-2 text-right font-mono tabular-nums"
                        >
                          <MarketValue
                            item={m}
                            column={column}
                            tab={tab}
                            cash={budgetForScreener}
                          />
                        </td>
                      ))}
                      <td className="whitespace-nowrap px-3 text-right text-xs text-muted-foreground">
                        <TimeAgo t={m.lastTrade} />
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td
                        colSpan={columns.length + (tab === "flux" ? 3 : 2)}
                        className="p-10 text-center text-muted-foreground"
                      >
                        {tab === "flux"
                          ? "No radar signals match the current filters."
                          : "No opportunities match the current filters."}
                        <Button
                          variant="link"
                          onClick={() => {
                            setFilters(emptyFilters());
                            setQ("");
                            setCashInput("");
                            setRisk("aggressive");
                            setCategory("all");
                            setRadar("all");
                            setPage(0);
                          }}
                        >
                          Reset filters
                        </Button>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex items-center justify-center gap-3 text-sm">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Previous page"
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                <ChevronLeft />
              </Button>
              <span className="tabular-nums">
                Page {currentPage + 1} of {pages}
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Next page"
                disabled={currentPage >= pages - 1}
                onClick={() => setPage(currentPage + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}

function MarketValue({
  item,
  column,
  tab,
  cash,
}: {
  item: ScreenerItem;
  column: Column;
  tab: MarketTab;
  cash: number | null;
}) {
  if (column.key === "confidence") return <Confidence v={item.confidence} />;
  if (column.key === "momentum") return <Momentum v={item.momentum} />;
  let value = item[column.key];
  if (column.key === "quantity")
    value = affordableQuantity(
      tab === "flips" ? item.low : tab === "alch" ? item.alchCost : item.buyPrice,
      item.limit,
      cash,
    );
  if (column.key === "alchLimitProfit") {
    const quantity = affordableQuantity(item.alchCost, item.limit, cash);
    value = quantity != null && item.alchProfit != null ? quantity * item.alchProfit : null;
  }
  if (typeof value !== "number" || !Number.isFinite(value))
    return <span className="text-muted-foreground">—</span>;
  const text =
    column.format === "percent"
      ? `${value > 0 ? "+" : ""}${value.toFixed(2)}%`
      : column.format === "spike"
        ? `${value.toFixed(2)}×`
        : column.format === "signed"
          ? signed(value)
          : fmt(value, column.format !== "number");
  return (
    <span
      title={fmt(value, false)}
      className={
        column.tone
          ? value > 0
            ? "text-up"
            : value < 0
              ? "text-down"
              : "text-muted-foreground"
          : column.format === "spike" && value >= 2
            ? "text-gold"
            : "text-foreground"
      }
    >
      {text}
    </span>
  );
}
