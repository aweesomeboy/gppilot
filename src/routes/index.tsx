import { TimeAgo } from "@/components/TimeAgo";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search, TrendingUp } from "lucide-react";
import { allMetrics, fmt, iconUrl, marketQuery, signed, type Metrics } from "@/lib/osrs";
import { ListFilters } from "@/components/ListFilters";
import { Button } from "@/components/ui/button";
import { emptyFilters, matchesMembership, matchesRanges } from "@/lib/list-filters";
import { Confidence, Momentum } from "@/components/Indicators";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "OSRS GE Tracker — Live Flips, Margins & Profit" },
      { name: "description", content: "Real-time Old School RuneScape Grand Exchange prices with 2% tax, buy limits, ROI, confidence and momentum." },
      { property: "og:title", content: "OSRS GE Tracker — Live Flips & Margins" },
      { property: "og:description", content: "Spot high-margin OSRS flips with live Grand Exchange data." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(marketQuery),
  component: Tracker,
  errorComponent: ({ error }) => {
    const r = useRouter();
    return <div className="p-10 text-center">Couldn't load prices: {String((error as Error)?.message ?? error)} <Button variant="ghost" className="text-gold underline" onClick={() => r.invalidate()}>Retry</Button></div>;
  },
  notFoundComponent: () => <div className="p-10 text-center">Not found</div>,
});

type SortKey = "profit" | "roi" | "margin" | "volume" | "potential" | "confidence" | "momentum" | "high" | "low" | "alchProfit";
const PER = 50;

function Tracker() {
  const { data } = useSuspenseQuery(marketQuery);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("profit");
  const [dir, setDir] = useState<1 | -1>(-1);
  const [page, setPage] = useState(0);
  const [filters, setFilters] = useState(emptyFilters);

  const rows = useMemo(() => {
    const s = q.toLowerCase();
    return allMetrics(data.items)
      .filter((m) => m.high != null && m.low != null)
      .filter((m) => !s || m.name.toLowerCase().includes(s))
      .filter((m) => matchesMembership(m.members, filters.membership))
      .filter((m) => !filters.profitable || (m.profit != null && m.profit > 0))
      .filter((m) => matchesRanges(m, filters.ranges))
      .sort((a, b) => ((a[sort] ?? -Infinity) - (b[sort] ?? -Infinity)) * dir);
  }, [data, q, sort, dir, filters]);

  const pages = Math.max(1, Math.ceil(rows.length / PER));
  const currentPage = Math.min(page, pages - 1);
  const view = rows.slice(currentPage * PER, currentPage * PER + PER);
  const th = (k: SortKey, label: string) => (
    <th className="cursor-pointer whitespace-nowrap px-2 py-3 text-left font-medium hover:text-foreground" onClick={() => { if (sort === k) setDir((d) => (d === 1 ? -1 : 1)); else { setSort(k); setDir(-1); } setPage(0); }}>
      <span className={sort === k ? "text-gold" : ""}>{label}{sort === k && (dir === -1 ? " ↓" : " ↑")}</span>
    </th>
  );

  return (
    <main className="mx-auto max-w-7xl px-4 py-10">
      <div className="mb-8 text-center">
        <h1 className="flex items-center justify-center gap-3 font-display text-3xl font-bold"><span className="rounded-md bg-up/15 p-1.5 text-up"><TrendingUp /></span>Grand Exchange Tracker</h1>
        <p className="mt-2 text-sm text-muted-foreground">Live prices from the RuneScape Wiki. Profit includes 2% GE tax (capped 5m). Limits are per 4 hours.</p>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative min-w-64 flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Search table" className="w-full rounded-lg border border-input bg-card py-2 pl-10 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring" />
        </div>
        <span className="text-xs text-muted-foreground">{rows.length.toLocaleString()} items · updated <TimeAgo t={Math.floor(data.at / 1000)} /></span>
      </div>

      <ListFilters value={filters} onChange={(next) => { setFilters(next); setPage(0); }} count={rows.length} fields={[
        { key: "high", label: "Buy price", unit: "gp" }, { key: "profit", label: "Net profit", unit: "gp" }, { key: "roi", label: "ROI", unit: "%" },
        { key: "volume", label: "Daily volume" }, { key: "limit", label: "4h buy limit" }, { key: "potential", label: "Profit per limit", unit: "gp" },
        { key: "confidence", label: "Confidence", unit: "0–100" }, { key: "momentum", label: "Momentum", unit: "%" }, { key: "alchProfit", label: "Alch profit", unit: "gp" },
      ]} />
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b-2 border-gold/60 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-3 text-left font-medium">Name</th>
              {th("high", "Buy Price")}{th("low", "Sell Price")}{th("margin", "Margin")}
              <th className="px-2 py-3 text-left font-medium">Tax</th>
              {th("profit", "Profit")}{th("roi", "ROI %")}{th("volume", "Volume")}
              <th className="px-2 py-3 text-left font-medium">Limit</th>
              {th("potential", "Potential")}{th("alchProfit", "Alch")}{th("confidence", "Confidence")}{th("momentum", "Momentum")}
              <th className="px-2 py-3 text-left font-medium">Last Trade</th>
            </tr>
          </thead>
          <tbody>{!view.length && <tr><td colSpan={14} className="p-6 text-center text-muted-foreground">No items match these filters.</td></tr>}{view.map((m) => <Row key={m.id} m={m} />)}</tbody>
        </table>
      </div>

      <div className="mt-4 flex items-center justify-center gap-2 text-sm">
        <Button variant="ghost" aria-label="Previous page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)} className="rounded p-2 hover:bg-accent disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></Button>
        <span className="tabular-nums">Page {currentPage + 1} of {pages}</span>
        <Button variant="ghost" aria-label="Next page" disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)} className="rounded p-2 hover:bg-accent disabled:opacity-30"><ChevronRight className="h-4 w-4" /></Button>
      </div>
    </main>
  );
}

function Row({ m }: { m: Metrics }) {
  const pos = (m.profit ?? 0) >= 0;
  return (
    <tr className="border-b border-border/60 odd:bg-muted/30 hover:bg-accent/60">
      <td className="px-3 py-1.5">
        <Link to="/item/$slug" params={{ slug: m.slug }} className="flex items-center gap-2 text-gold hover:underline">
          <img src={iconUrl(m.icon)} alt="" loading="lazy" className="h-6 w-6 object-contain" />{m.name}
        </Link>
      </td>
      <td className="whitespace-nowrap px-2 font-mono tabular-nums"><ArrowDown className="mr-1 inline h-3 w-3 text-up" />{fmt(m.high)}</td>
      <td className="whitespace-nowrap px-2 font-mono tabular-nums"><ArrowUp className="mr-1 inline h-3 w-3 text-down" />{fmt(m.low)}</td>
      <td className="px-2 font-mono">{fmt(m.margin, true)}</td>
      <td className="px-2 font-mono text-muted-foreground">-{fmt(m.tax, true)}</td>
      <td className={`px-2 font-mono ${pos ? "text-up" : "text-down"}`}>{signed(m.profit)}</td>
      <td className="px-2"><span className={`rounded-full px-2 py-0.5 text-xs ${pos ? "bg-up/15 text-up" : "bg-down/15 text-down"}`}>{m.roi == null ? "—" : `${m.roi.toFixed(2)}%`}</span></td>
      <td className="px-2 font-mono">{fmt(m.volume, true)}</td>
      <td className="px-2 font-mono">{fmt(m.limit)}</td>
      <td className="px-2 font-mono text-up">{signed(m.potential)}</td>
      <td className={`px-2 font-mono ${(m.alchProfit ?? 0) > 0 ? "text-up" : "text-muted-foreground"}`}>{signed(m.alchProfit)}</td>
      <td className="px-2"><Confidence v={m.confidence} /></td>
      <td className="px-2"><Momentum v={m.momentum} /></td>
      <td className="whitespace-nowrap px-2 text-xs text-muted-foreground"><TimeAgo t={m.lastTrade} /></td>
    </tr>
  );
}

