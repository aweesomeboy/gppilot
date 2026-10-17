import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { alertHit, useRecipePrefs, type RecipeAlert } from "@/lib/recipe-prefs";
import { ArrowRight, Bell, BellRing, BookOpen, Star, ChevronDown, ChevronRight, Search } from "lucide-react";
import { fmt, geTax, iconUrl, marketQuery, signed, slugify } from "@/lib/osrs";
import { RECIPES } from "@/lib/recipes";
import type { MarketItem } from "@/lib/osrs.functions";

export const Route = createFileRoute("/recipes")({
  head: () => ({
    meta: [
      { title: "OSRS Recipe Profit Calculator — Skilling & Set Margins" },
      { name: "description", content: "Find the most profitable OSRS recipes, from herblore to armour sets, using live GE prices and 2% tax." },
      { property: "og:title", content: "OSRS Recipe Profit Calculator" },
      { property: "og:description", content: "Live profit for skilling recipes and set conversions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(marketQuery),
  component: Recipes,
  errorComponent: ({ error }) => {
    const r = useRouter();
    return <div className="p-10 text-center">{String((error as Error)?.message ?? error)} <button className="text-gold underline" onClick={() => r.invalidate()}>Retry</button></div>;
  },
  notFoundComponent: () => <div className="p-10 text-center">Not found</div>,
});

type Line = { item: MarketItem; qty: number; price: number };

function Recipes() {
  const { data } = useSuspenseQuery(marketQuery);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [patient, setPatient] = useState(false);
  const [cat, setCat] = useState("All");
  const prefs = useRecipePrefs();
  const cats = ["All", "★ Favorites", "Alerts", ...Array.from(new Set(RECIPES.map((r) => r.category)))];

  const rows = useMemo(() => {
    const byName = new Map<string, MarketItem>();
    for (const i of data.items) {
      const k = i.name.toLowerCase(), prev = byName.get(k);
      // duplicate names exist (e.g. untradeable variants) — prefer the one with live prices
      if (!prev || (prev.high == null && i.high != null)) byName.set(k, i);
    }
    return RECIPES.flatMap((r) => {
      const res = (list: typeof r.inputs, buy: boolean) =>
        list.map((l) => {
          const item = byName.get(l.name.toLowerCase());
          if (!item) return null;
          // instant: buy at high, sell at low. patient: buy at low, sell at high.
          const price = buy ? (patient ? item.low : item.high) : patient ? item.high : item.low;
          return price == null ? null : ({ item, qty: l.qty, price } as Line);
        });
      const ins = res(r.inputs, true), outs = res(r.outputs, false);
      if (ins.includes(null) || outs.includes(null)) return [];
      const inputs = ins as Line[], outputs = outs as Line[];
      const cost = inputs.reduce((s, l) => s + l.price * l.qty, 0);
      const value = outputs.reduce((s, l) => s + l.price * l.qty, 0);
      const tax = outputs.reduce((s, l) => s + geTax(l.price) * l.qty, 0);
      const extraGp = r.extra?.gp ?? 0;
      const profit = value - cost - tax - extraGp;
      return [{ ...r, inputs, outputs, cost, value, tax, profit, extraGp, roi: (profit / (cost + extraGp)) * 100, members: [...inputs, ...outputs].some((l) => l.item.members) }];
    })
      .map((r) => ({ ...r, hit: alertHit(prefs.alerts[r.name], r.profit, r.roi) }))
      .filter((r) => cat === "All" || (cat === "★ Favorites" ? prefs.favs.includes(r.name) : cat === "Alerts" ? !!prefs.alerts[r.name] : r.category === cat))
      .filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => b.profit - a.profit);
  }, [data, q, patient, cat, prefs.favs, prefs.alerts]);

  // Toast when a recipe newly crosses its alert threshold (checked on every live price refresh)
  const prevHits = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!prefs.loaded) return;
    const hits = new Set(rows.filter((r) => r.hit).map((r) => r.name));
    const prev = prevHits.current;
    for (const r of rows) {
      if (r.hit && (!prev || !prev.has(r.name))) {
        toast.success(`Alert: ${r.name}`, { description: `Profit ${signed(r.profit)} gp · ROI ${r.roi.toFixed(2)}%` });
        if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification(`OSRS alert: ${r.name}`, { body: `Profit ${signed(r.profit)} gp · ROI ${r.roi.toFixed(2)}%` });
      }
    }
    prevHits.current = new Set([...(prev ?? []), ...hits].filter((n) => hits.has(n)));
  }, [rows, prefs.loaded]);

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <div className="mb-8 text-center">
        <h1 className="flex items-center justify-center gap-3 font-display text-3xl font-bold"><span className="rounded-md bg-gold/15 p-1.5 text-gold"><BookOpen /></span>Recipe Profit Calculator</h1>
        <p className="mt-2 text-sm text-muted-foreground">Discover profitable recipes, from skilling to set making, with live GE prices.</p>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search recipes..." className="w-full rounded-lg border border-input bg-card py-2 pl-10 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring" />
        </div>
        <div className="flex rounded-lg border border-input bg-card p-0.5 text-sm">
          {[false, true].map((p) => (
            <button key={String(p)} onClick={() => setPatient(p)} className={`rounded-md px-3 py-1.5 ${patient === p ? "bg-gold/15 text-gold" : "text-muted-foreground"}`}>{p ? "Patient (offers)" : "Instant"}</button>
          ))}
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        {cats.map((c) => (
          <button key={c} onClick={() => setCat(c)} className={`rounded-full border px-3 py-1 text-xs ${cat === c ? "border-gold bg-gold/15 text-gold" : "border-border text-muted-foreground hover:text-foreground"}`}>{c}</button>
        ))}
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="whitespace-nowrap border-b-2 border-gold/60 text-xs text-muted-foreground">
            <tr><th className="w-8" /><th className="w-8" /><th className="px-2 py-3 text-left font-medium">Recipe</th><th className="px-2 text-left font-medium">Inputs → Outputs</th><th className="px-2 text-right font-medium">Input Cost</th><th className="px-2 text-right font-medium">Profit</th><th className="px-2 text-right font-medium">ROI</th><th className="px-2 text-left font-medium">Skill</th><th className="px-3 text-left font-medium">Type</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isOpen = open === r.name, pos = r.profit >= 0;
              return (
                <Fragment key={r.name}>
                  <tr onClick={() => setOpen(isOpen ? null : r.name)} className={`cursor-pointer border-b border-border/60 hover:bg-accent/60 ${r.hit ? "bg-gold/10" : ""}`}>
                    <td className="pl-3 text-muted-foreground">{isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                    <td className="px-1" onClick={(e) => { e.stopPropagation(); prefs.toggleFav(r.name); }}><button aria-label={prefs.favs.includes(r.name) ? "Remove favorite" : "Add favorite"} className="p-1"><Star className={`h-4 w-4 ${prefs.favs.includes(r.name) ? "fill-gold text-gold" : "text-muted-foreground hover:text-gold"}`} /></button></td>
                    <td className="px-2 py-2 font-medium"><span className="inline-flex items-center gap-1.5">{r.name}{prefs.alerts[r.name] && (r.hit ? <BellRing className="h-3.5 w-3.5 text-gold" /> : <Bell className="h-3.5 w-3.5 text-muted-foreground" />)}</span></td>
                    <td className="px-2"><div className="flex items-center gap-1">{r.inputs.map((l) => <img key={l.item.id} title={l.item.name} src={iconUrl(l.item.icon)} className="h-6 w-6 object-contain" alt="" />)}<ArrowRight className="mx-1 h-3 w-3 text-muted-foreground" />{r.outputs.map((l) => <img key={l.item.id} title={l.item.name} src={iconUrl(l.item.icon)} className="h-6 w-6 object-contain" alt="" />)}</div></td>
                    <td className="px-2 text-right font-mono">{fmt(r.cost + r.extraGp)}</td>
                    <td className={`px-2 text-right font-mono ${pos ? "text-up" : "text-down"}`}>{signed(r.profit)}</td>
                    <td className="px-2 text-right"><span className={`rounded-full px-2 py-0.5 text-xs ${pos ? "bg-up/15 text-up" : "bg-down/15 text-down"}`}>{r.roi.toFixed(2)}%</span></td>
                    <td className="px-2 text-xs text-muted-foreground">{r.skill ?? "—"}</td>
                    <td className="px-3 text-xs text-muted-foreground">{r.members ? "P2P" : "F2P"}</td>
                  </tr>
                  {isOpen && (
                    <tr className="border-b border-border/60 bg-muted/20"><td colSpan={9} className="p-0">
                      <div className="sticky left-0 w-[calc(100vw-2rem-2px)] p-3 md:w-auto md:p-4">
                      <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-1.5 rounded-lg border border-border bg-background/60 px-4 py-2.5 text-xs text-muted-foreground">
                        {r.skill && <span>Required level: <b className="text-foreground">{r.skill}</b></span>}
                        <span>Time per craft: <b className="text-foreground">{r.time ? r.time.toFixed(1) + "s" : "Instant (NPC/GE)"}</b></span>
                        <span>Profit per hour: <b className={`font-mono ${pos ? "text-up" : "text-down"}`}>{r.time ? signed(r.profit / r.time * 3600) + " gp" : "— volume-limited"}</b></span>
                        {r.tools?.length ? <span>Tools: <b className="text-foreground">{r.tools.join(", ")}</b></span> : null}
                        {r.extra && <span>{r.extra.label}: <b className="text-foreground">{fmt(r.extra.gp)} gp per craft</b></span>}
                      </div>
                      <AlertEditor value={prefs.alerts[r.name]} hit={r.hit} onSave={(a) => prefs.setAlert(r.name, a)} />
                      <div className="grid gap-4 md:grid-cols-2">
                        <Panel title="Inputs" lines={r.inputs} verb="Buy" footer={[["Total Input Cost", fmt(r.cost) + " gp"], ...(r.extra ? [[r.extra!.label, fmt(r.extra!.gp) + " gp"] as [string, string]] : [])]} />
                        <Panel title="Outputs" lines={r.outputs} verb="Sell" footer={[["Total Output Value", fmt(r.value) + " gp"], ["Total Input Cost", "-" + fmt(r.cost) + " gp"], ["GE Tax (2%)", "-" + fmt(r.tax) + " gp"], ...(r.extra ? [[r.extra!.label, "-" + fmt(r.extra!.gp) + " gp"] as [string, string]] : []), ["Profit", fmt(r.profit) + " gp"]]} />
                      </div>
                      </div>
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
}

function Panel({ title, lines, verb, footer }: { title: string; lines: Line[]; verb: string; footer: [string, string][] }) {
  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="border-b border-border px-4 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</div>
      {lines.map((l) => (
        <div key={l.item.id} className="flex items-center gap-3 border-b border-border/60 px-4 py-2.5">
          <img src={iconUrl(l.item.icon)} alt="" className="h-8 w-8 object-contain" />
          <div>
            <Link to="/item/$slug" params={{ slug: slugify(l.item.name) }} className="font-medium hover:text-gold">{l.item.name}</Link>
            <div className="text-sm text-muted-foreground">{verb} <b className="text-foreground">{l.qty}</b> at <b className="text-foreground">{fmt(l.price)}</b> gp each</div>
            <div className="text-xs text-muted-foreground">Daily volume: {fmt(l.item.highVol + l.item.lowVol)} · Limit {fmt(l.item.limit)}</div>
          </div>
        </div>
      ))}
      <div className="space-y-1 px-4 py-3 text-sm">
        {footer.map(([k, v], i) => (
          <div key={k} className={`flex justify-between ${k === "Profit" ? "border-t border-border pt-2 font-semibold text-up" : "text-muted-foreground"}`}><span>{k}</span><span className="font-mono">{v}</span></div>
        ))}
      </div>
    </div>
  );
}

function AlertEditor({ value, hit, onSave }: { value: RecipeAlert | undefined; hit: boolean; onSave: (a: RecipeAlert | null) => void }) {
  const [p, setP] = useState(value?.minProfit?.toString() ?? "");
  const [roi, setRoi] = useState(value?.minRoi?.toString() ?? "");
  const num = (v: string) => (v.trim() === "" || isNaN(Number(v)) ? undefined : Number(v));
  const save = () => {
    const a = { minProfit: num(p), minRoi: num(roi) };
    onSave(a);
    if (a.minProfit == null && a.minRoi == null) { toast("Alert removed"); return; }
    toast("Alert saved", { description: "You'll be notified here when this recipe crosses your threshold." });
    if (typeof Notification !== "undefined" && Notification.permission === "default") Notification.requestPermission();
  };
  const input = "w-28 rounded-md border border-input bg-card px-2 py-1 font-mono text-xs outline-none focus:ring-2 focus:ring-ring";
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-background/60 px-4 py-2.5 text-xs text-muted-foreground" onClick={(e) => e.stopPropagation()}>
      <Bell className="h-4 w-4 text-gold" /><span className="font-semibold text-foreground">Alert me when</span>
      <label className="flex items-center gap-1.5">profit ≥ <input inputMode="numeric" value={p} onChange={(e) => setP(e.target.value)} placeholder="gp" className={input} /></label>
      <span>and</span>
      <label className="flex items-center gap-1.5">ROI ≥ <input inputMode="decimal" value={roi} onChange={(e) => setRoi(e.target.value)} placeholder="%" className={input} /></label>
      <button onClick={save} className="rounded-md bg-gold/15 px-3 py-1 font-medium text-gold hover:bg-gold/25">Save alert</button>
      {value && <button onClick={() => { setP(""); setRoi(""); onSave(null); toast("Alert removed"); }} className="hover:text-foreground">Remove</button>}
      {value && <span className={hit ? "text-up" : ""}>{hit ? "● Threshold met" : "Waiting for threshold"}</span>}
    </div>
  );
}
