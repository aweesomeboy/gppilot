import { TimeAgo } from "@/components/TimeAgo";
import { createFileRoute, notFound, Link, useRouter } from "@tanstack/react-router";
import { queryOptions, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Fragment, useMemo, useRef, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { ArrowDownWideNarrow, ArrowLeft, ArrowRight, ChevronDown, ChevronRight, ExternalLink, Star } from "lucide-react";
import { allMetrics, fmt, iconUrl, marketQuery, signed, slugify } from "@/lib/osrs";
import { getTimeseries } from "@/lib/osrs.functions";
import { calcRecipes, type CalcLine } from "@/lib/recipe-calc";
import { Confidence, Momentum } from "@/components/Indicators";
import { RecipeBatchPlanner } from "@/components/RecipeBatchPlanner";
import { UnpricedRecipes } from "@/components/UnpricedRecipes";
import { recipesForItem } from "@/lib/recipes";
import { Button } from "@/components/ui/button";
import { ZoomIn, ZoomOut, RotateCcw, Settings2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { liveWindow, nearestChartPoint, visiblePriceDomain } from "@/lib/chart-window";
import { useChartZoom } from "@/hooks/use-chart-zoom";

type Step = "5m" | "1h" | "6h" | "24h";
type Range = "Live" | "1W" | "1M" | "6M" | "1Y" | "5Y" | "All";
const RANGES: Record<Range, { step: Step; n?: number }> = {
  Live: { step: "5m" }, "1W": { step: "1h", n: 168 }, "1M": { step: "6h", n: 120 }, "6M": { step: "24h", n: 180 }, "1Y": { step: "24h" }, "5Y": { step: "24h" }, All: { step: "24h" },
};
const seriesQuery = (id: number, step: Step) =>
  queryOptions({ queryKey: ["ts", id, step], queryFn: () => getTimeseries({ data: { id, step } }), staleTime: 60_000 });

export const Route = createFileRoute("/item/$slug")({
  loader: async ({ context, params }) => {
    const { items } = await context.queryClient.ensureQueryData(marketQuery);
    const it = items.find((i) => slugify(i.name) === params.slug);
    if (!it) throw notFound();
    return { name: it.name, examine: it.examine, icon: it.icon };
  },
  head: ({ loaderData }) => {
    const t = loaderData ? `${loaderData.name} — OSRS GE Price, Margin & Flip Data` : "Item unavailable — OSRS Flipstone";
    const d = loaderData ? `Live ${loaderData.name} prices, profit after 2% tax, buy limit, alch value, recipes and charts.` : "Item not found.";
    const img = loaderData?.icon ? iconUrl(loaderData.icon) : null;
    return {
      meta: [
        { title: t }, { name: "description", content: d },
        { property: "og:title", content: t }, { property: "og:description", content: d },
        { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
        ...(img ? [{ property: "og:image", content: img }, { name: "twitter:image", content: img }] : []),
      ],
    };
  },
  component: ItemPage,
  errorComponent: ({ error }) => {
    const r = useRouter();
    return <div className="p-10 text-center">{String((error as Error)?.message ?? error)} <button className="text-gold underline" onClick={() => r.invalidate()}>Retry</button></div>;
  },
  notFoundComponent: () => <div className="p-10 text-center">Item not found. <Link to="/" className="text-gold underline">Back to tracker</Link></div>,
});

const Icon = ({ icon, name, size = "h-7 w-7" }: { icon: string; name: string; size?: string }) => (
  <img src={iconUrl(icon)} alt={name} loading="lazy" className={`${size} object-contain [image-rendering:pixelated]`} />
);

function trend(mom: number | null) {
  if (mom == null || Math.abs(mom) < 1) return { label: "Stable", cls: "border-border bg-muted text-muted-foreground", sym: "=" };
  return mom > 0 ? { label: "Uptrend", cls: "border-up/40 bg-up/10 text-up", sym: "↑" } : { label: "Downtrend", cls: "border-down/40 bg-down/10 text-down", sym: "↓" };
}

function ItemPage() {
  const { slug } = Route.useParams();
  const { data } = useSuspenseQuery(marketQuery);
  const m = useMemo(() => allMetrics(data.items).find((i) => i.slug === slug)!, [data, slug]);
  const [showDetails, setShowDetails] = useState(true);
  const tr = trend(m.momentum);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <Link to="/" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Back to tracker</Link>

      <section className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-lg border border-border bg-card p-4 sm:flex sm:gap-5 sm:p-6">
        <Icon icon={m.icon} name={m.name} size="h-16 w-16" />
        <div className="min-w-0 flex-1">
          <div className="grid min-w-0 gap-1 sm:flex sm:items-baseline sm:gap-3">
            <h1 className="break-words font-display text-2xl font-bold sm:text-3xl">{m.name}</h1>
            <span className="font-mono text-xs text-muted-foreground">· id {m.id}</span>
          </div>
          <div className="mt-1 text-lg text-muted-foreground">Buy <span className="text-foreground">{fmt(m.low)}</span> · Sell <span className="text-foreground">{fmt(m.high)}</span></div>
          <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold uppercase tracking-wide">
            <span className={`rounded border px-2 py-0.5 ${m.members ? "border-gold/40 bg-gold/10 text-gold" : "border-border bg-muted text-muted-foreground"}`}>{m.members ? "Members" : "F2P"}</span>
            <span className={`rounded border px-2 py-0.5 ${tr.cls}`}>{tr.sym} {tr.label}</span>
            <a className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 normal-case text-muted-foreground hover:text-gold" target="_blank" rel="noreferrer" href={`https://oldschool.runescape.wiki/w/Special:Lookup?type=item&id=${m.id}`}>Wiki <ExternalLink className="h-3 w-3" /></a>
          </div>
          <p className="mt-2 text-sm italic text-muted-foreground">"{m.examine}"</p>
        </div>
        <div className="col-span-2 min-w-0 border-t border-border pt-3 text-left sm:border-0 sm:pt-0 sm:text-right">
          <div className="text-xs text-muted-foreground">Profit / flip</div>
          <div className={`font-mono text-3xl font-bold ${(m.profit ?? 0) >= 0 ? "text-up" : "text-down"}`}>{signed(m.profit, false)}</div>
          <div className="text-sm text-muted-foreground">Max/4h {signed(m.potential)} · Last trade <TimeAgo t={m.lastTrade} /></div>
          <div className="mt-2 flex gap-3 text-xs sm:justify-end"><Confidence v={m.confidence} /><Momentum v={m.momentum} /></div>
        </div>
      </section>

      <PriceChart key={m.id} id={m.id} name={m.name} icon={m.icon} high={m.high} low={m.low} momentum={m.momentum} />

      <button onClick={() => setShowDetails((s) => !s)} className="mt-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        {showDetails ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}{showDetails ? "Hide" : "Show"} item details
      </button>
      {showDetails && (
        <section className="mt-2 rounded-xl border border-border bg-card p-6">
          <div className="mb-4 border-l-2 border-gold pl-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Item details</div>
          <div className="grid gap-x-12 md:grid-cols-2">
            <div>
              <Row l="Daily Volume" v={fmt(m.volume)} />
              <Row l="24h High" v={fmt(m.avgHigh)} tone="up" />
              <Row l="24h Low" v={fmt(m.avgLow)} tone="down" />
              <Row l="Margin" v={fmt(m.margin)} />
              <Row l="Profit (after tax)" v={fmt(m.profit)} tone={(m.profit ?? 0) >= 0 ? "up" : "down"} />
              <Row l="ROI" v={m.roi == null ? "—" : `${m.roi.toFixed(2)}%`} tone={(m.roi ?? 0) >= 0 ? "up" : "down"} />
              <Row l="Low Alch" v={fmt(m.lowalch)} />
            </div>
            <div>
              <Row l="Item ID" v={String(m.id)} />
              <Row l="Type" v={m.members ? "Members" : "F2P"} />
              <Row l="Buy Limit (4h)" v={fmt(m.limit)} />
              <Row l="High Alch" v={fmt(m.highalch)} />
              <Row l="Alch profit" v={signed(m.alchProfit, false)} tone={(m.alchProfit ?? 0) > 0 ? "up" : "down"} />
              <Row l="GE Tax (2%)" v={fmt(m.tax)} />
              <Row l="Store Value" v={fmt(m.value)} />
            </div>
          </div>
        </section>
      )}

      <RecipesUsing name={m.name} />
    </main>
  );
}

function Row({ l, v, tone }: { l: string; v: string; tone?: "up" | "down" }) {
  return (
    <div className="flex items-center justify-between border-b border-border/60 py-2.5 text-sm last:border-0">
      <span className="text-muted-foreground">{l}</span>
      <span className={`font-mono font-semibold ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : ""}`}>{v}</span>
    </div>
  );
}

function PriceChart({ id, name, icon, high, low, momentum }: { id: number; name: string; icon: string; high: number | null; low: number | null; momentum: number | null }) {
  const [range, setRange] = useState<Range>("Live");
  const [showBuy, setShowBuy] = useState(true);
  const [showSell, setShowSell] = useState(true);
  const [showVolume, setShowVolume] = useState(true);
  const [showMargin, setShowMargin] = useState(false);
  const [selectedTime, setSelectedTime] = useState<number | null>(null);
  const [pinned, setPinned] = useState(false);
  const gesture = useRef<{ x: number; y: number; moved: boolean; multi: boolean } | null>(null);
  const pointers = useRef(new Set<number>());
  const { step, n } = RANGES[range];
  const ts = useQuery({ ...seriesQuery(id, step), refetchInterval: range === "Live" ? 60_000 : false });
  const raw = ts.data ?? [];
  const fullDomain: [number, number] = range === "Live" ? liveWindow(ts.dataUpdatedAt || Date.now()) : [
    (raw.at(n ? -n : 0)?.timestamp ?? 0) * 1000,
    (raw.at(-1)?.timestamp ?? 1) * 1000,
  ];
  const sliced = range === "Live" ? raw : n ? raw.slice(-n) : raw;
  const bounds: [number, number] = [Math.min(fullDomain[0], (sliced[0]?.timestamp ?? fullDomain[0] / 1000) * 1000), fullDomain[1]];
  const zoom = useChartZoom(fullDomain, `${id}:${range}:${ts.isLoading}`, bounds);
  const chart = sliced.map((p) => ({ t: p.timestamp * 1000, high: p.avgHighPrice, low: p.avgLowPrice, buyVol: p.highPriceVolume, sellVol: -p.lowPriceVolume }));
  const priceDomain = visiblePriceDomain(chart, zoom.domain, showBuy, showSell) ?? [0, 1];
  const visibleChart = chart.filter((point) => point.t >= zoom.domain[0] && point.t <= zoom.domain[1]);
  const selected = selectedTime == null ? undefined : nearestChartPoint(chart, selectedTime, zoom.domain);
  const selectAt = (clientX: number) => {
    const element = zoom.ref.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (clientX - rect.left - 60) / Math.max(1, rect.width - 120)));
    setSelectedTime(zoom.domain[0] + fraction * (zoom.domain[1] - zoom.domain[0]));
  };
  const volumeMax = Math.max(1, ...visibleChart.flatMap((point) => [point.buyVol, -point.sellVol]));
  const buyVol = visibleChart.reduce((s, p) => s + p.buyVol, 0);
  const sellVol = visibleChart.reduce((s, p) => s - p.sellVol, 0);
  const total = buyVol + sellVol;
  const buyPct = total ? Math.round((buyVol / total) * 100) : 50;
  const fmtTime = (t: number) => {
    const d = new Date(t);
    return step === "5m" ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };
  const tr = trend(momentum);

  return (
    <section className="mt-4 border-y border-border py-4" aria-label={`${name} market chart`}>
      <div className="mb-3 flex items-center justify-center gap-2">
        <Icon icon={icon} name={name} />
        <span className="font-display text-lg font-bold">{name}</span>
      </div>
      <div className="mb-3 grid min-w-0 gap-3 sm:flex sm:flex-wrap sm:items-center sm:justify-center">
        <div className="flex min-w-0 gap-1 overflow-x-auto rounded-lg border border-input p-0.5 text-xs">
          {(Object.keys(RANGES) as Range[]).map((r) => (
            <Button variant="ghost" size="sm" key={r} onClick={() => { setRange(r); setSelectedTime(null); setPinned(false); if (range === r) zoom.reset(); }} aria-pressed={range === r} className={`h-11 shrink-0 ${range === r ? "border border-gold/50 bg-gold/15 text-gold" : "text-muted-foreground"}`}>{r === "Live" ? "• Live · 24h" : r}</Button>
          ))}
        </div>
        <div className="flex items-center justify-center gap-1">
        <span className="mr-2 font-mono text-xs text-muted-foreground" aria-live="polite">{zoom.scale.toFixed(1)}×</span>
        <Button variant="ghost" size="icon" aria-label="Zoom in" title="Zoom in" disabled={ts.isLoading || zoom.scale >= 48} onClick={() => zoom.changeZoom(1.5)}><ZoomIn /></Button>
        <Button variant="ghost" size="icon" aria-label="Zoom out" title="Zoom out" disabled={zoom.scale <= 1} onClick={() => zoom.changeZoom(1 / 1.5)}><ZoomOut /></Button>
        <Button variant="ghost" size="icon" aria-label="Reset graph zoom" title="Reset graph zoom" disabled={!zoom.isTransformed} onClick={() => { zoom.reset(); setSelectedTime(null); setPinned(false); }}><RotateCcw /></Button>
        <Popover>
          <PopoverTrigger asChild><Button variant="outline" size="icon" aria-label="Chart settings" title="Chart settings"><Settings2 /></Button></PopoverTrigger>
          <PopoverContent align="end" className="w-64 space-y-4">
            <div className="text-xs font-semibold uppercase text-muted-foreground">Chart settings</div>
            <label className="flex items-center justify-between text-sm">Buy price<Switch aria-label="Show buy price" checked={showBuy} onCheckedChange={setShowBuy} disabled={!showSell && showBuy} /></label>
            <label className="flex items-center justify-between text-sm">Sell price<Switch aria-label="Show sell price" checked={showSell} onCheckedChange={setShowSell} disabled={!showBuy && showSell} /></label>
            <label className="flex items-center justify-between text-sm">Volume<Switch aria-label="Show volume" checked={showVolume} onCheckedChange={setShowVolume} /></label>
            <label className="flex items-center justify-between text-sm">Margin lines<Switch aria-label="Show margin lines" checked={showMargin} onCheckedChange={setShowMargin} /></label>
          </PopoverContent>
        </Popover>
        </div>
      </div>
      <div className="mb-2 flex justify-center gap-4 text-xs">
        <Button variant="ghost" size="sm" aria-pressed={showBuy} disabled={!showSell && showBuy} onClick={() => setShowBuy(!showBuy)} className={showBuy ? "text-up" : "text-muted-foreground"}>— Buy price</Button>
        <Button variant="ghost" size="sm" aria-pressed={showSell} disabled={!showBuy && showSell} onClick={() => setShowSell(!showSell)} className={showSell ? "text-down" : "text-muted-foreground"}>— Sell price</Button>
      </div>
      {(range === "5Y" || range === "All") && <p className="mb-2 text-xs text-muted-foreground">The price source provides up to 365 daily points, so this shows the last year.</p>}
      {ts.isLoading ? <div className="grid h-96 place-items-center text-sm text-muted-foreground">Loading chart…</div> : ts.isError ? <div className="grid h-96 place-items-center text-sm text-muted-foreground">Prices unavailable. <Button variant="outline" onClick={() => ts.refetch()}>Retry graph</Button></div> : (
        <>
          <div className="mb-2 grid min-h-24 grid-cols-2 gap-x-3 gap-y-2 [&>span]:min-w-0 [&>span]:break-words border-y border-border py-2 font-mono text-xs sm:min-h-12 sm:grid-cols-5" aria-label="Selected observation" aria-live="polite">
            <span className="col-span-2 text-muted-foreground sm:col-span-1">{selected ? new Date(selected.t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"}</span>
            <span className="text-up">Buy {fmt(selected?.high ?? null)}</span>
            <span className="text-down">Sell {fmt(selected?.low ?? null)}</span>
            <span className="text-up">Buy vol {fmt(selected?.buyVol ?? null)}</span>
            <span className="text-down">Sell vol {fmt(selected ? -selected.sellVol : null)}</span>
          </div>
          <div ref={zoom.ref} role="region" aria-label="Interactive price and volume graphs" data-view-start={zoom.domain[0]} data-view-end={zoom.domain[1]} className="touch-none select-none cursor-grab active:cursor-grabbing"
            onPointerDown={(event) => {
              pointers.current.add(event.pointerId);
              if (pointers.current.size > 1 && gesture.current) gesture.current.multi = true;
              else gesture.current = { x: event.clientX, y: event.clientY, moved: false, multi: false };
            }}
            onPointerMove={(event) => {
              const current = gesture.current;
              if (pointers.current.has(event.pointerId) && current && Math.hypot(event.clientX - current.x, event.clientY - current.y) > 6) current.moved = true;
              if (!pinned && !pointers.current.size && event.pointerType === "mouse") selectAt(event.clientX);
            }}
            onPointerUp={(event) => {
              const current = gesture.current;
              if (current && !current.moved && !current.multi) { selectAt(event.clientX); setPinned(true); }
              pointers.current.delete(event.pointerId);
              if (!pointers.current.size) gesture.current = null;
            }}
            onPointerCancel={(event) => { pointers.current.delete(event.pointerId); if (!pointers.current.size) gesture.current = null; }}
            onPointerLeave={() => { if (!pinned) setSelectedTime(null); }}>
          <div className="h-[360px] sm:h-[440px]">
            <ResponsiveContainer>
              <ComposedChart data={chart} syncId="px" syncMethod="value" margin={{ right: 0 }}>
                <CartesianGrid stroke="var(--border)" />
                <XAxis dataKey="t" type="number" domain={zoom.domain} allowDataOverflow tickFormatter={fmtTime} stroke="var(--muted-foreground)" fontSize={11} minTickGap={40} />
                <YAxis stroke="var(--muted-foreground)" fontSize={11} tickFormatter={(v) => fmt(v, true)} domain={priceDomain} allowDataOverflow width={60} />
                <YAxis yAxisId="right" orientation="right" stroke="var(--muted-foreground)" fontSize={11} tickFormatter={(v) => fmt(v, true)} domain={priceDomain} allowDataOverflow width={60} />
                {selected && <ReferenceLine x={selected.t} stroke="var(--muted-foreground)" strokeDasharray="3 3" />}
                {showMargin && high != null && <ReferenceLine y={high} stroke="var(--up)" strokeDasharray="4 4" />}
                {showMargin && low != null && <ReferenceLine y={low} stroke="var(--down)" strokeDasharray="4 4" />}
                <Line dataKey="high" hide={!showBuy} name="Buy price" stroke="var(--up)" dot={false} strokeWidth={1.5} connectNulls isAnimationActive={false} />
                <Line dataKey="low" hide={!showSell} name="Sell price" stroke="var(--down)" dot={false} strokeWidth={1.5} connectNulls isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          {showVolume && <div className="h-28">
            <ResponsiveContainer>
              <ComposedChart data={visibleChart} syncId="px" syncMethod="value" stackOffset="sign" margin={{ right: 0 }}>
                <CartesianGrid stroke="var(--border)" />
                <XAxis dataKey="t" type="number" domain={zoom.domain} allowDataOverflow tickFormatter={fmtTime} stroke="var(--muted-foreground)" fontSize={11} minTickGap={40} />
                <YAxis stroke="var(--muted-foreground)" fontSize={11} domain={[-volumeMax, volumeMax]} tickFormatter={(v) => fmt(Math.abs(v), true)} width={60} />
                <YAxis yAxisId="right" orientation="right" stroke="var(--muted-foreground)" fontSize={11} domain={[-volumeMax, volumeMax]} tickFormatter={(v) => fmt(Math.abs(v), true)} width={60} />
                <ReferenceLine y={0} stroke="var(--muted-foreground)" />
                {selected && <ReferenceLine x={selected.t} stroke="var(--muted-foreground)" strokeDasharray="3 3" />}
                <Bar dataKey="buyVol" name="Buy volume" stackId="v" fill="var(--up)" isAnimationActive={false} />
                <Bar dataKey="sellVol" name="Sell volume" stackId="v" fill="var(--down)" isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>}
          </div>
          <div className="mx-auto mt-4 max-w-md text-center">
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Buy / sell pressure</div>
            <div className="flex items-center gap-2 font-mono text-sm">
              <span className="text-up">{buyPct}%</span>
              <div className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-down">
                <div className="h-full bg-up" style={{ width: `${buyPct}%` }} />
                <div className="absolute inset-y-[-2px] left-1/2 w-0.5 bg-foreground" />
              </div>
              <span className="text-down">{100 - buyPct}%</span>
            </div>
            <div className="mt-2 grid grid-cols-3 text-xs">
              <div><div className="text-muted-foreground">BUY VOL</div><div className="font-mono font-bold text-up">{fmt(buyVol, true)}</div></div>
              <div><div className="text-muted-foreground">RATIO</div><div className="font-mono font-bold text-foreground">1:{buyVol ? (sellVol / buyVol).toFixed(1) : "—"}</div></div>
              <div><div className="text-muted-foreground">SELL VOL</div><div className="font-mono font-bold text-down">{fmt(sellVol, true)}</div></div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function Lines({ list }: { list: CalcLine[] }) {
  return (
    <div className="flex items-center justify-end gap-1">
      {list.map((l) => (
        <span key={l.item.id} className="relative" title={`${l.qty} × ${l.item.name}`}>
          <Icon icon={l.item.icon} name={l.item.name} />
          {l.qty > 1 && <span className="absolute -bottom-1 -right-1 rounded bg-muted px-1 font-mono text-[10px] leading-4">{l.qty}</span>}
        </span>
      ))}
    </div>
  );
}

function RecipesUsing({ name }: { name: string }) {
  const { data } = useSuspenseQuery(marketQuery);
  const [pBuy, setPBuy] = useState(true);
  const [pSell, setPSell] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [batchSizes, setBatchSizes] = useState<Record<string, string>>({});
  const [fav, setFav] = useState<Set<string>>(new Set());
  const [asc, setAsc] = useState(false);
  const key = name.toLowerCase();
  const rows = useMemo(
    () => calcRecipes(data.items, pBuy, pSell, (r) => [...r.inputs, ...r.outputs].some((l) => l.name.toLowerCase() === key))
      .sort((a, b) => (asc ? a.profit - b.profit : b.profit - a.profit)),
    [data, key, pBuy, pSell, asc],
  );
  const related = useMemo(() => recipesForItem(name), [name]);
  const pricedNames = new Set(rows.map((recipe) => recipe.name));
  const unpriced = related.filter((recipe) => !pricedNames.has(recipe.name));
  const skillBadges = (s?: string) => (s ?? "").split(" + ").map((x) => x.match(/^([A-Za-z]+) (\d+)$/)).filter(Boolean) as RegExpMatchArray[];

  return (
    <section className="mt-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-xl font-bold">Recipes Using {name}</h2><a href={`https://oldschool.runescape.wiki/w/${encodeURIComponent(name.replaceAll(" ", "_"))}#Creation`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-gold">OSRS Wiki <ExternalLink className="h-3 w-3" /></a></div>
      {!related.length && <p className="text-sm text-muted-foreground">No crafting recipe recorded in the current catalogue.</p>}
      {rows.length > 0 && <div className="[container-type:inline-size] overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[900px] border-separate border-spacing-0 text-sm">
          <thead className="border-b-2 border-gold/70 bg-muted/40 text-left">
            <tr>
              <th className="w-8" /><th className="w-8 py-3"><Star className="mx-auto h-4 w-4 text-muted-foreground" /></th><th className="w-10" />
              <th className="pinned-cell py-3">Recipe</th><th className="text-right">Inputs</th><th className="w-8" /><th>Outputs</th>
              <th className="text-right">Input Cost</th>
              <th className="cursor-pointer text-right text-gold" onClick={() => setAsc((a) => !a)}><span className="inline-flex items-center gap-1">Profit <ArrowDownWideNarrow className={`h-4 w-4 ${asc ? "rotate-180" : ""}`} /></span></th>
              <th className="text-center">ROI</th><th>Skills</th><th className="pr-4">Members</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isOpen = open === r.name, main = r.outputs[0]?.item;
              if (!main) return null;
              return (
                <Fragment key={r.name}>
                  <tr className="cursor-pointer border-b border-border/60 odd:bg-muted/10 hover:bg-muted/30" onClick={() => setOpen(isOpen ? null : r.name)}>
                    <td className="pl-3 text-muted-foreground">{isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                    <td className="text-center" onClick={(e) => { e.stopPropagation(); setFav((f) => { const n = new Set(f); n.has(r.name) ? n.delete(r.name) : n.add(r.name); return n; }); }}>
                      <Star className={`mx-auto h-4 w-4 ${fav.has(r.name) ? "fill-gold text-gold" : "text-muted-foreground"}`} />
                    </td>
                    <td><Icon icon={main.icon} name={main.name} /></td>
                    <td className="pinned-cell px-2 py-2"><div className="w-40 break-words sm:w-52">{r.name}</div>{r.method && <div className="text-xs text-gold/80">{r.method}</div>}</td>
                    <td><Lines list={r.inputs} /></td>
                    <td className="text-center text-muted-foreground"><ArrowRight className="mx-auto h-4 w-4" /></td>
                    <td><div className="flex [&>div]:justify-start"><Lines list={r.outputs} /></div></td>
                    <td className="text-right font-mono">{fmt(r.cost)}<span className="text-[10px] text-muted-foreground"> gp</span></td>
                    <td className={`text-right font-mono font-semibold ${r.profit >= 0 ? "text-up" : "text-down"}`}>{signed(r.profit)}</td>
                    <td className="text-center"><span className={`rounded-full px-2 py-0.5 font-mono text-xs ${r.profit >= 0 ? "bg-up/15 text-up" : "bg-down/15 text-down"}`}>{r.roi > 0 ? "+" : ""}{r.roi.toFixed(2)}%</span></td>
                    <td><div className="flex gap-1">{skillBadges(r.skill).map((s) => (
                      <span key={s[1]} className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-xs" title={`${s[1]} ${s[2]}`}>
                        <img src={iconUrl(`${s[1]}_icon.png`)} alt={s[1]} className="h-3.5 w-3.5" />{s[2]}
                      </span>))}
                      {!skillBadges(r.skill).length && r.skill && <span className="text-xs text-muted-foreground">{r.skill}</span>}
                    </div></td>
                    <td className="pr-4 text-xs"><span className={r.members ? "text-gold" : "text-muted-foreground"}>★</span> {r.members ? "MEM" : "F2P"}</td>
                  </tr>
                  {isOpen && (
                    <tr className="border-b border-border/60 bg-background/40">
                      <td colSpan={12} className="p-0">
                        <div className="sticky left-0 box-border w-[100cqw] min-w-0 p-3 md:p-4">
                        {r.notes && <p className="mb-3 text-xs text-muted-foreground">{r.notes}</p>}
                        {r.source && <a href={r.source} target="_blank" rel="noreferrer" className="mb-3 inline-flex items-center gap-1 text-xs text-gold">OSRS Wiki recipe <ExternalLink className="h-3 w-3" /></a>}
                        <div className="grid gap-4 md:grid-cols-2">
                          <Panel title="Inputs" toggle={pBuy ? "Patient Buy" : "Instant Buy"} onToggle={() => setPBuy((v) => !v)}>
                            {r.inputs.map((l) => <LineRow key={l.item.id} l={l} verb="Buy" />)}
                            <Total rows={[["Total Input Cost:", `${fmt(r.cost)} gp`]]} />
                          </Panel>
                          <Panel title="Outputs" toggle={pSell ? "Patient Sell" : "Instant Sell"} onToggle={() => setPSell((v) => !v)}>
                            {r.outputs.map((l) => <LineRow key={l.item.id} l={l} verb="Sell" />)}
                            <Total rows={[
                              ["Total Output Value:", `${fmt(r.value)} gp`],
                              ["Total Input Cost:", `-${fmt(r.cost)} gp`],
                              ["GE Tax (2%):", `-${fmt(r.tax)} gp`],
                              ...(r.extraGp ? [[`${r.extra!.label}:`, `-${fmt(r.extraGp)} gp`] as [string, string]] : []),
                            ]} profit={r.profit} />
                          </Panel>
                        </div>
                        <RecipeBatchPlanner recipe={r} size={batchSizes[r.name] ?? "1"} onSizeChange={(size) => setBatchSizes((prev) => ({ ...prev, [r.name]: size }))} />
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>}
      <UnpricedRecipes recipes={unpriced} items={data.items} />
    </section>
  );
}

function Panel({ title, toggle, onToggle, children }: { title: string; toggle: string; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</span>
        <button onClick={onToggle} className="rounded bg-gold/15 px-2 py-0.5 text-xs text-gold">{toggle}</button>
      </div>
      {children}
    </div>
  );
}
function LineRow({ l, verb }: { l: CalcLine; verb: string }) {
  return (
    <Link to="/item/$slug" params={{ slug: slugify(l.item.name) }} className="flex items-center gap-3 border-b border-border/60 px-4 py-2 hover:bg-muted/30">
      <Icon icon={l.item.icon} name={l.item.name} size="h-8 w-8" />
      <div>
        <div>{l.item.name}</div>
        <div className="text-xs text-muted-foreground">{verb} <b className="text-foreground">{l.qty}</b> at <b className="text-foreground">{fmt(l.price)}</b> gp each</div>
        <div className="text-[11px] text-muted-foreground">Daily volume: {fmt(l.item.highVol + l.item.lowVol)}</div>
      </div>
    </Link>
  );
}
function Total({ rows, profit }: { rows: [string, string][]; profit?: number }) {
  return (
    <div className="px-4 py-2 text-sm">
      {rows.map(([a, b]) => <div key={a} className="flex justify-between py-0.5 text-muted-foreground"><span>{a}</span><span className="font-mono text-foreground">{b}</span></div>)}
      {profit != null && <div className="mt-1 flex justify-between border-t border-border pt-2 font-semibold"><span>Profit:</span><span className={`font-mono ${profit >= 0 ? "text-up" : "text-down"}`}>{fmt(profit)} gp</span></div>}
    </div>
  );
}
