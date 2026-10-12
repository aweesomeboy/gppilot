import { createFileRoute, notFound, Link, useRouter } from "@tanstack/react-router";
import { queryOptions, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { ago, allMetrics, fmt, iconUrl, marketQuery, signed, slugify } from "@/lib/osrs";
import { getTimeseries } from "@/lib/osrs.functions";
import { Confidence, Momentum, Pressure } from "@/components/Indicators";

type Step = "5m" | "1h" | "6h" | "24h";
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
    const d = loaderData ? `Live ${loaderData.name} prices, profit after 2% tax, buy limit, alch value and charts.` : "Item not found.";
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

function ItemPage() {
  const { slug } = Route.useParams();
  const { data } = useSuspenseQuery(marketQuery);
  const m = useMemo(() => allMetrics(data.items).find((i) => i.slug === slug)!, [data, slug]);
  const [step, setStep] = useState<Step>("1h");
  const ts = useQuery(seriesQuery(m.id, step));

  const chart = (ts.data ?? []).map((p) => ({
    t: p.timestamp * 1000, high: p.avgHighPrice, low: p.avgLowPrice, buyVol: p.highPriceVolume, sellVol: p.lowPriceVolume,
  }));
  const fmtTime = (t: number) => {
    const d = new Date(t);
    return step === "24h" || step === "6h" ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  };
  const hiLo = chart.reduce((a, p) => ({ max: Math.max(a.max, p.high ?? 0), min: Math.min(a.min, p.low ?? Infinity) }), { max: 0, min: Infinity });
  const breakEven = m.low != null ? Math.ceil(m.low / 0.98) : null;
  const pos = (m.profit ?? 0) >= 0;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <Link to="/" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Back to tracker</Link>

      <section className="flex flex-wrap items-start gap-5 rounded-xl border border-border bg-card p-6">
        <div className="grid h-20 w-20 place-items-center rounded-lg bg-muted"><img src={iconUrl(m.icon)} alt={m.name} className="h-12 w-12 object-contain [image-rendering:pixelated] scale-150" /></div>
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-3xl font-bold">{m.name}</h1>
            <span className={`rounded px-2 py-0.5 text-xs ${m.members ? "bg-gold/15 text-gold" : "bg-muted text-muted-foreground"}`}>{m.members ? "Members" : "F2P"}</span>
          </div>
          <p className="mt-1 text-sm italic text-muted-foreground">"{m.examine}"</p>
          <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
            <span>ID {m.id}</span>
            <a className="inline-flex items-center gap-1 hover:text-gold" target="_blank" rel="noreferrer" href={`https://oldschool.runescape.wiki/w/Special:Lookup?type=item&id=${m.id}`}>Wiki <ExternalLink className="h-3 w-3" /></a>
          </div>
        </div>
        <div className="text-right">
          <div className="text-xs text-muted-foreground">Profit / flip</div>
          <div className={`font-mono text-3xl font-bold ${pos ? "text-up" : "text-down"}`}>{signed(m.profit, false)}</div>
          <div className="text-sm text-muted-foreground">ROI {m.roi?.toFixed(2) ?? "—"}% · Max/4h {signed(m.potential)}</div>
        </div>
      </section>

      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Instant buy (high)" value={`${fmt(m.high)} gp`} sub={ago(m.highTime)} tone="up" />
        <Stat label="Instant sell (low)" value={`${fmt(m.low)} gp`} sub={ago(m.lowTime)} tone="down" />
        <Stat label="Margin" value={`${fmt(m.margin)} gp`} sub={`Tax -${fmt(m.tax)} gp (2%, cap 5m)`} />
        <Stat label="Break-even sell" value={`${fmt(breakEven)} gp`} sub="Sell price needed after tax" />
        <Stat label="Buy limit" value={fmt(m.limit)} sub="Resets every 4 hours" />
        <Stat label="24h volume" value={fmt(m.volume)} sub={`${fmt(m.highVol)} bought · ${fmt(m.lowVol)} sold`} />
        <Stat label="24h avg buy / sell" value={`${fmt(m.avgHigh, true)} / ${fmt(m.avgLow, true)}`} sub="Volume-weighted" />
        <Stat label="Chart range" value={`${fmt(hiLo.min === Infinity ? null : hiLo.min, true)} – ${fmt(hiLo.max || null, true)}`} sub={`Low – high (${step} view)`} />
      </section>

      <section className="mt-4 grid gap-3 md:grid-cols-3">
        <Card title="Confidence"><Confidence v={m.confidence} /><p className="mt-2 text-xs text-muted-foreground">Score {m.confidence}/100 from volume, trade freshness and spread sanity.</p></Card>
        <Card title="Momentum"><div className="text-lg"><Momentum v={m.momentum} /></div><p className="mt-2 text-xs text-muted-foreground">Current mid-price vs 24h average.</p></Card>
        <Card title="Volume pressure"><Pressure v={m.pressure} /><p className="mt-2 text-xs text-muted-foreground">Share of 24h trades filled at the instant-buy price.</p></Card>
      </section>

      <section className="mt-4 grid gap-3 md:grid-cols-4">
        <Stat label="High alch" value={`${fmt(m.highalch)} gp`} />
        <Stat label="Low alch" value={`${fmt(m.lowalch)} gp`} />
        <Stat label="Alch profit" value={signed(m.alchProfit, false)} sub="High alch − buy − nature rune" tone={(m.alchProfit ?? 0) > 0 ? "up" : "down"} />
        <Stat label="Store value" value={`${fmt(m.value)} gp`} />
      </section>

      <section className="mt-4 rounded-xl border border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold">Price history</h2>
          <div className="flex rounded-lg border border-input p-0.5 text-xs">
            {(["5m", "1h", "6h", "24h"] as Step[]).map((s) => (
              <button key={s} onClick={() => setStep(s)} className={`rounded-md px-3 py-1 ${step === s ? "bg-gold/15 text-gold" : "text-muted-foreground"}`}>{{ "5m": "1D", "1h": "1W", "6h": "1M", "24h": "1Y" }[s]}</button>
            ))}
          </div>
        </div>
        <div className="h-80">
          {ts.isLoading ? <div className="grid h-full place-items-center text-sm text-muted-foreground">Loading chart…</div> : (
            <ResponsiveContainer>
              <ComposedChart data={chart}>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis dataKey="t" tickFormatter={fmtTime} stroke="var(--muted-foreground)" fontSize={11} minTickGap={40} />
                <YAxis yAxisId="p" stroke="var(--muted-foreground)" fontSize={11} tickFormatter={(v) => fmt(v, true)} domain={["auto", "auto"]} width={60} />
                <YAxis yAxisId="v" orientation="right" hide />
                <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8 }} labelFormatter={(t) => new Date(t).toLocaleString()} formatter={(v: number, n) => [fmt(v), n]} />
                <Bar yAxisId="v" dataKey="buyVol" name="Buy volume" stackId="v" fill="var(--up)" opacity={0.25} />
                <Bar yAxisId="v" dataKey="sellVol" name="Sell volume" stackId="v" fill="var(--down)" opacity={0.25} />
                <Line yAxisId="p" dataKey="high" name="Buy price" stroke="var(--up)" dot={false} strokeWidth={2} connectNulls />
                <Line yAxisId="p" dataKey="low" name="Sell price" stroke="var(--down)" dot={false} strokeWidth={2} connectNulls />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>
    </main>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "up" | "down" }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`mt-1 font-mono text-lg font-semibold ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : ""}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="rounded-lg border border-border bg-card p-4"><div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</div>{children}</div>;
}
