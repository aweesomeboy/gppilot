import { useQuery, useSuspenseQuery, queryOptions } from "@tanstack/react-query";
import { createFileRoute, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Clock3, Search, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmt, iconUrl, marketQuery } from "@/lib/osrs";
import { getTimeseries } from "@/lib/osrs.functions";
import { analyzeTimeArbitrage, formatTimeArbitrageRange } from "@/lib/time-arbitrage";
import type { MarketItem } from "@/lib/osrs.functions";

const historyQuery = (id: number) =>
  queryOptions({
    queryKey: ["time-arbitrage", id],
    queryFn: () => getTimeseries({ data: { id, step: "1h" } }),
    staleTime: 60_000,
  });

export const Route = createFileRoute("/time-arbitrage")({
  head: () => ({
    meta: [
      { title: "OSRS Time-of-Day Arbitrage Explorer — Flipstone" },
      {
        name: "description",
        content:
          "Explore historical OSRS Grand Exchange price patterns by UTC hour with a forward holdout and GE tax.",
      },
      { property: "og:title", content: "OSRS Time-of-Day Arbitrage Explorer" },
      {
        property: "og:description",
        content: "Evidence-based hourly price pattern analysis with historical holdout results.",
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
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<MarketItem | null>(null);
  const searchResults = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (term.length < 2) return [];
    return data.items.filter((item) => item.name.toLowerCase().includes(term)).slice(0, 8);
  }, [data.items, query]);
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
          Historical analysis
        </div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Time-of-day arbitrage</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          Find a recurring UTC-hour schedule for one item. GP Pilot picks the buy and sell hours
          from an earlier week, then checks that unchanged schedule against the following seven days
          of observed prices.
        </p>
      </header>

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
      {selected && analysis && <AnalysisPanel item={selected} analysis={analysis} />}
    </main>
  );
}

function AnalysisPanel({
  item,
  analysis,
}: {
  item: MarketItem;
  analysis: NonNullable<ReturnType<typeof analyzeTimeArbitrage>>;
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

  const dates = formatTimeArbitrageRange(analysis.trainingStart, analysis.testStart);
  const testDates = formatTimeArbitrageRange(analysis.testStart, analysis.testEnd);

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
    return (
      <div role="status" className="rounded-lg border border-border bg-card p-5">
        <h2 className="font-semibold">No positive training pattern found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The strongest supported pair was {hourLabel(analysis.bestTraining.buyHourUtc)} to{" "}
          {hourLabel(analysis.bestTraining.sellHourUtc)}; it averaged{" "}
          {fmt(analysis.bestTraining.training.meanNetGp)} gp per matched window after tax in the
          training period. No pair was sent forward for evaluation.
        </p>
      </div>
    );
  }

  const { candidate } = analysis;
  if (analysis.status === "insufficient-test-pairs") {
    return (
      <div role="status" className="rounded-lg border border-gold/30 bg-gold/5 p-5">
        <h2 className="font-semibold">Too few later matches to evaluate</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The training period selected {hourLabel(candidate.buyHourUtc)} to{" "}
          {hourLabel(candidate.sellHourUtc)}, but the later period contains only{" "}
          {analysis.testSamples} matching windows; at least three are required. No holdout average
          is reported.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-1 flex items-center gap-2 text-sm font-semibold">
          <TrendingUp className="h-4 w-4 text-gold" />
          Historical UTC schedule
        </div>
        <p className="mb-4 text-xs text-muted-foreground">
          Repeat daily: buy at {hourLabel(candidate.buyHourUtc)} and sell at{" "}
          {hourLabel(candidate.sellHourUtc)} UTC. The schedule was fixed before its holdout test.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Metric
            label="Buy hour (UTC)"
            value={hourLabel(candidate.buyHourUtc)}
            note={`Mean hourly buy price ${fmt(candidate.training.meanBuyGp)} gp`}
          />
          <Metric
            label="Sell hour (UTC)"
            value={hourLabel(candidate.sellHourUtc)}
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
          <Metric label="Out-of-sample period" value={testDates} note="Hourly observations; UTC" />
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
          mean no quoted observation.
        </p>
        <div className="max-h-[28rem] overflow-auto rounded-md border border-border">
          <table className="w-full min-w-[440px] text-sm">
            <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
              <tr>
                <th className="p-2 text-left font-medium">Hour UTC</th>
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
