import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { alertHit, useRecipePrefs, type RecipeAlert } from "@/lib/recipe-prefs";
import { ArrowRight, Bell, BellRing, BookOpen, Star, ChevronDown, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { fmt, iconUrl, marketQuery, signed, slugify } from "@/lib/osrs";
import { RECIPES } from "@/lib/recipes";
import { compareDecants, matchesDecantFilters, recipeVolume } from "@/lib/recipe-volume";
import { calcRecipes } from "@/lib/recipe-calc";
import { Button } from "@/components/ui/button";
import { ListFilters } from "@/components/ListFilters";
import { emptyFilters, matchesMembership, matchesRanges, rangeBound, recipeSkills } from "@/lib/list-filters";
import { RecipeBatchPlanner } from "@/components/RecipeBatchPlanner";
import { UnpricedRecipes } from "@/components/UnpricedRecipes";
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
    return <div className="p-10 text-center">{String((error as Error)?.message ?? error)} <Button variant="ghost" className="text-gold underline" onClick={() => r.invalidate()}>Retry</Button></div>;
  },
  notFoundComponent: () => <div className="p-10 text-center">Not found</div>,
});

type Line = { item: MarketItem; qty: number; price: number };

const num = (v: string) => (v.trim() === "" || isNaN(Number(v)) ? undefined : Number(v));

function Recipes() {
  const { data } = useSuspenseQuery(marketQuery);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [batchSizes, setBatchSizes] = useState<Record<string, string>>({});
  const [patient, setPatient] = useState(false);
  const [modes, setModes] = useState<Record<string, { buy: boolean; sell: boolean }>>({});
  const toggleMode = (name: string, side: "buy" | "sell") => setModes((prev) => {
    const mode = prev[name] ?? { buy: patient, sell: patient };
    return { ...prev, [name]: { ...mode, [side]: !mode[side] } };
  });
  const [filters, setFilters] = useState(emptyFilters);
  const skillOptions = useMemo(() => [...new Set(RECIPES.flatMap((r) => recipeSkills(r.skill).map((s) => s.name)))].sort(), []);
  const [cat, setCat] = useState("All");
  const decanting = cat === "Decanting";
  const [decantSort, setDecantSort] = useState("best");
  const [decantMinProfit, setDecantMinProfit] = useState("");
  const [decantMaxProfit, setDecantMaxProfit] = useState("");
  const [decantMinVol, setDecantMinVol] = useState("");
  const [decantMaxVol, setDecantMaxVol] = useState("");
  const decantFiltersOn = Boolean(decantMinProfit.trim() || decantMaxProfit.trim() || decantMinVol.trim() || decantMaxVol.trim());
  const clearDecantFilters = () => { setDecantMinProfit(""); setDecantMaxProfit(""); setDecantMinVol(""); setDecantMaxVol(""); };
  const decInput = "w-20 max-w-full rounded-md border border-input bg-card px-2 py-1 font-mono text-foreground outline-none focus:ring-2 focus:ring-ring";
  const rankNote = decantSort === "profit" ? "profit per batch" : decantSort === "volume" ? "observed daily batch volume" : "volume-adjusted profit — net profit per batch × observed daily batches, limited by the quieter side";
  const prefs = useRecipePrefs();
  const cats = ["All", "★ Favorites", "Alerts", ...Array.from(new Set(RECIPES.map((r) => r.category)))];

  const { rows, matched } = useMemo(() => {
    const variants = [
      calcRecipes(data.items, false, false), calcRecipes(data.items, false, true),
      calcRecipes(data.items, true, false), calcRecipes(data.items, true, true),
    ];
    const byMode = variants.map((list) => new Map(list.map((r) => [r.name, r])));
    const found = RECIPES.flatMap((recipe) => {
      const mode = modes[recipe.name] ?? { buy: patient, sell: patient };
      const row = byMode[Number(mode.buy) * 2 + Number(mode.sell)]?.get(recipe.name);
      return row ? [row] : [];
    })
      .map((r) => ({ ...r, hit: alertHit(prefs.alerts[r.name], r.profit, r.roi) }))
      .filter((r) => cat === "All" || (cat === "★ Favorites" ? prefs.favs.includes(r.name) : cat === "Alerts" ? !!prefs.alerts[r.name] : r.category === cat))
      .filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => decanting ? decantSort === "profit" ? b.profit - a.profit : decantSort === "volume" ? recipeVolume(b).batches - recipeVolume(a).batches : compareDecants(a, b) : b.profit - a.profit);
    const f = { minProfit: num(decantMinProfit), maxProfit: num(decantMaxProfit), minBatches: num(decantMinVol), maxBatches: num(decantMaxVol) };
    return { rows: found.filter((r) => {
      const skills = recipeSkills(r.skill);
      const relevant = filters.skill === "all" ? skills : skills.filter((s) => s.name === filters.skill);
      return matchesMembership(r.members, filters.membership) && (!filters.profitable || r.profit > 0)
        && (filters.skill === "all" || relevant.length > 0)
        && matchesRanges({ profit: r.profit, roi: r.roi, cost: r.cost + r.extraGp, time: r.time, level: relevant.length ? Math.max(...relevant.map((s) => s.level)) : undefined }, filters.ranges)
        && (!decanting || matchesDecantFilters(r, f));
    }), matched: found.length };
  }, [data, q, patient, modes, cat, filters, decanting, decantSort, decantMinProfit, decantMaxProfit, decantMinVol, decantMaxVol, prefs.favs, prefs.alerts]);

  // Leading rows, with the profit and volume figures that put them in this order
  const top = useMemo(() => rows.slice(0, 3).map((r) => ({ ...r, volume: recipeVolume(r) })), [rows]);
  const firstTop = top[0];
  const unpriced = useMemo(() => {
    const priced = new Set(calcRecipes(data.items, patient, patient).map((recipe) => recipe.name));
    const byName = new Map(data.items.map((item) => [item.name.toLowerCase(), item]));
    return RECIPES.filter((recipe) => !priced.has(recipe.name))
      .filter((recipe) => {
        const skills = recipeSkills(recipe.skill);
        const relevant = filters.skill === "all" ? skills : skills.filter((s) => s.name === filters.skill);
        const members = recipe.members ?? [...recipe.inputs, ...recipe.outputs].some((line) => byName.get(line.name.toLowerCase())?.members);
        return !filters.profitable && matchesMembership(members, filters.membership)
          && (filters.skill === "all" || relevant.length > 0)
          && matchesRanges({ time: recipe.time, level: relevant.length ? Math.max(...relevant.map((s) => s.level)) : undefined }, filters.ranges)
          && (!decanting || [decantMinProfit, decantMaxProfit, decantMinVol, decantMaxVol].every((v) => rangeBound(v) == null));
      })
      .filter((recipe) => cat === "All" || (cat === "★ Favorites" ? prefs.favs.includes(recipe.name) : cat === "Alerts" ? Boolean(prefs.alerts[recipe.name]) : recipe.category === cat))
      .filter((recipe) => !q || recipe.name.toLowerCase().includes(q.toLowerCase()));
  }, [data.items, patient, cat, q, filters, decanting, decantMinProfit, decantMaxProfit, decantMinVol, decantMaxVol, prefs.favs, prefs.alerts]);
  const topLoses = firstTop != null && firstTop.profit <= 0;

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
      <div className="mb-3 grid min-w-0 gap-3 sm:flex sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search recipes..." className="w-full rounded-lg border border-input bg-card py-2 pl-10 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring" />
        </div>
        <div className="flex rounded-lg border border-input bg-card p-0.5 text-sm">
          {[false, true].map((p) => (
            <Button variant="ghost" key={String(p)} onClick={() => { setPatient(p); setModes({}); }} className={`rounded-md px-3 py-1.5 ${patient === p ? "bg-gold/15 text-gold" : "text-muted-foreground"}`}>{p ? "Patient (offers)" : "Instant"}</Button>
          ))}
        </div>
      </div>
      <div className="mb-3 flex gap-2 overflow-x-auto pb-2">
        {cats.map((c) => (
          <Button variant="ghost" key={c} onClick={() => setCat(c)} className={`shrink-0 rounded-full border px-3 py-1 text-xs ${cat === c ? "border-gold bg-gold/15 text-gold" : "border-border text-muted-foreground hover:text-foreground"}`}>{c}</Button>
        ))}
      </div>
      <ListFilters value={filters} onChange={setFilters} count={rows.length} skills={skillOptions} fields={[
        { key: "profit", label: "Net profit per craft", unit: "gp" }, { key: "roi", label: "ROI", unit: "%" }, { key: "cost", label: "Material cost + fees", unit: "gp" },
        { key: "time", label: "Processing time per craft", unit: "seconds" }, { key: "level", label: "Required skill level" },
      ]} />
      {decanting && <div className="mb-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-lg font-semibold">Decanting opportunities</h2><label className="flex items-center gap-2 text-xs text-muted-foreground">Sort by<select aria-label="Sort decanting" value={decantSort} onChange={(e) => setDecantSort(e.target.value)} className="rounded-md border border-input bg-card px-2 py-2 text-foreground"><option value="best">Best profit × volume</option><option value="profit">Profit per batch</option><option value="volume">Daily batch volume</option></select></label></div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground"><span className="flex items-center gap-1.5 font-semibold text-foreground"><SlidersHorizontal className="h-3.5 w-3.5 text-gold" />Filter</span><label className="flex items-center gap-1.5">Min profit <input aria-label="Minimum profit per batch" inputMode="numeric" value={decantMinProfit} onChange={(e) => setDecantMinProfit(e.target.value)} placeholder="gp" className={decInput} /> gp</label><label className="flex items-center gap-1.5">Max profit <input aria-label="Maximum profit per batch" inputMode="numeric" value={decantMaxProfit} onChange={(e) => setDecantMaxProfit(e.target.value)} placeholder="gp" className={decInput} /> gp</label><label className="flex items-center gap-1.5">Batches / 24h <input aria-label="Minimum batches per 24 hours" inputMode="numeric" value={decantMinVol} onChange={(e) => setDecantMinVol(e.target.value)} placeholder="min" className={decInput} /> – <input aria-label="Maximum batches per 24 hours" inputMode="numeric" value={decantMaxVol} onChange={(e) => setDecantMaxVol(e.target.value)} placeholder="max" className={decInput} /></label>{decantFiltersOn && <Button variant="ghost" onClick={clearDecantFilters} className="hover:text-foreground">Clear</Button>}<span className="ml-auto whitespace-nowrap">{rows.length} of {matched} shown</span></div>
        {top.length > 0 && <div className="rounded-lg border border-gold/30 bg-gold/5 px-3 py-2 text-xs"><span className="font-semibold text-foreground">Why these rank first</span><p className="mt-0.5 text-muted-foreground">Ranked by {rankNote}.{topLoses ? " No decant is profitable at current prices, so this list is ordered by the smallest loss." : ""}</p><ol className="mt-1.5 flex flex-wrap gap-x-6 gap-y-1.5">{top.map((r, i) => <li key={r.name} className="min-w-0"><span className="text-gold">{i + 1}.</span> <b className="text-foreground">{r.name}</b> <span className="text-muted-foreground">profit</span> <b className="font-mono text-foreground">{signed(r.profit)} gp</b> <span className="text-muted-foreground">·</span> <b className="font-mono text-foreground">{fmt(r.volume.batches)}</b> <span className="text-muted-foreground">batches/24h</span> <span className="text-muted-foreground">·</span> <b className="font-mono text-gold">{fmt(r.volume.potential)} gp</b> <span className="text-muted-foreground">adjusted</span></li>)}</ol></div>}
      </div>}
      <div className="[container-type:inline-size] overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[820px] border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-10 bg-card whitespace-nowrap border-b-2 border-gold/60 text-xs text-muted-foreground">
            <tr><th className="w-8" /><th className="w-8" /><th className="pinned-cell px-2 py-3 text-left font-medium">Recipe</th><th className="px-2 text-left font-medium">Inputs → Outputs</th><th className="px-2 text-right font-medium">Input Cost</th><th className="px-2 text-right font-medium">Profit</th><th className="px-2 text-right font-medium">ROI</th>{decanting && <><th className="px-2 text-right font-medium">Input vol / 24h</th><th className="px-2 text-right font-medium">Output vol / 24h</th><th className="px-2 text-right font-medium" title="Positive net profit per batch × observed daily batch volume, limited by the quieter side. Not guaranteed earnings.">Volume-adjusted profit*</th></>}<th className="px-2 text-left font-medium">Skill</th><th className="px-3 text-left font-medium">Type</th></tr>
          </thead>
          <tbody>
            {!rows.length && <tr><td colSpan={decanting ? 12 : 9} className="px-4 py-8 text-left text-muted-foreground">{decanting && decantFiltersOn ? <>No decanting opportunity matches these filters. <Button variant="ghost" onClick={clearDecantFilters} className="text-gold underline">Clear filters</Button></> : "No recipes found."}</td></tr>}
            {rows.map((r) => {
              const isOpen = open === r.name, pos = r.profit >= 0;
              const volume = recipeVolume(r);
              const mode = modes[r.name] ?? { buy: patient, sell: patient };
              return (
                <Fragment key={r.name}>
                  <tr onClick={() => setOpen(isOpen ? null : r.name)} className={`cursor-pointer border-b border-border/60 hover:bg-accent/60 ${r.hit ? "bg-gold/10" : ""}`}>
                    <td className="pl-3 text-muted-foreground">{isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                    <td className="px-1" onClick={(e) => { e.stopPropagation(); prefs.toggleFav(r.name); }}><Button variant="ghost" aria-label={prefs.favs.includes(r.name) ? "Remove favorite" : "Add favorite"} className="p-1"><Star className={`h-4 w-4 ${prefs.favs.includes(r.name) ? "fill-gold text-gold" : "text-muted-foreground hover:text-gold"}`} /></Button></td>
                    <td className="pinned-cell w-44 px-2 py-2 font-medium"><span className="inline-flex w-40 items-center gap-1.5 sm:w-52"><img src={iconUrl(r.outputs[0]?.item.icon ?? "")} alt="" className="h-7 w-7 shrink-0 object-contain" />{r.name}{prefs.alerts[r.name] && (r.hit ? <BellRing className="h-3.5 w-3.5 text-gold" /> : <Bell className="h-3.5 w-3.5 text-muted-foreground" />)}</span>{r.method && <div className="pl-8 text-xs text-gold/80">{r.method}</div>}</td>
                    <td className="px-2"><div className="flex items-center gap-1">{r.inputs.map((l) => <span key={l.item.id} title={`${l.qty} × ${l.item.name}`} className="relative mr-1 inline-flex shrink-0"><img src={iconUrl(l.item.icon)} className="h-7 w-7 object-contain" alt="" />{l.qty > 1 && <span className="absolute -bottom-1 -right-1 rounded bg-muted px-1 font-mono text-[10px]">{l.qty}</span>}</span>)}<ArrowRight className="mx-1 h-3 w-3 text-muted-foreground" />{r.outputs.map((l) => <span key={l.item.id} title={`${l.qty} × ${l.item.name}`} className="relative mr-1 inline-flex shrink-0"><img src={iconUrl(l.item.icon)} className="h-7 w-7 object-contain" alt="" />{l.qty > 1 && <span className="absolute -bottom-1 -right-1 rounded bg-muted px-1 font-mono text-[10px]">{l.qty}</span>}</span>)}</div></td>
                    <td className="px-2 text-right font-mono">{fmt(r.cost + r.extraGp)}</td>
                    <td className={`px-2 text-right font-mono ${pos ? "text-up" : "text-down"}`}>{signed(r.profit)}</td>
                    <td className="px-2 text-right"><span className={`rounded-full px-2 py-0.5 text-xs ${pos ? "bg-up/15 text-up" : "bg-down/15 text-down"}`}>{r.roi.toFixed(2)}%</span></td>
                    {decanting && <><td className="px-2 text-right font-mono">{fmt(volume.inputVolume)}</td><td className="px-2 text-right font-mono">{fmt(volume.outputVolume)}</td><td className="px-2 text-right"><div className="font-mono text-gold">{fmt(volume.potential)} gp</div><div className="whitespace-nowrap text-[10px] text-muted-foreground">{fmt(volume.batches)} batches / 24h</div></td></>}
                    <td className="px-2 text-xs text-muted-foreground"><div className="flex flex-wrap gap-1">{r.skill ? r.skill.split(" + ").map((skill) => {
                      const match = skill.match(/^([A-Za-z]+) (\d+)(.*)$/);
                      return match ? <span key={skill} title={skill} className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-1"><img src={iconUrl(`${match[1]}_icon.png`)} alt={match[1]} className="h-3.5 w-3.5 object-contain" />{match[2]}{match[3]}</span> : <span key={skill}>{skill}</span>;
                    }) : "—"}</div></td>
                    <td className="px-3 text-xs text-muted-foreground">{r.members ? "P2P" : "F2P"}</td>
                  </tr>
                  {isOpen && (
                    <tr className="border-b border-border/60 bg-muted/20"><td colSpan={decanting ? 12 : 9} className="p-0">
                      <div className="sticky left-0 box-border w-[100cqw] min-w-0 p-3 md:p-4">
                      <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2 px-1 py-2.5 [&>span]:min-w-0 [&>span]:break-words text-xs text-muted-foreground">
                        {r.skill && <span>Required level: <b className="text-foreground">{r.skill}</b></span>}
                        <span>Time per craft: <b className="text-foreground">{r.time == null ? "Unknown / batch-dependent" : r.time ? r.time.toFixed(1) + "s" : "Instant (NPC/GE)"}</b></span>
                        <span>Profit per hour: <b className={`font-mono ${pos ? "text-up" : "text-down"}`}>{r.time ? signed(r.profit / r.time * 3600) + " gp" : "— volume-limited"}</b></span>
                        {r.tools?.length ? <span>Tools: <b className="text-foreground">{r.tools.join(", ")}</b></span> : null}
                        {r.extra && <span>{r.extra.label}: <b className="text-foreground">{fmt(r.extra.gp)} gp per craft</b></span>}
                      </div>
                      {r.notes && <p className="mb-3 text-xs text-muted-foreground">{r.notes}</p>}
                      {r.source && <a href={r.source} target="_blank" rel="noreferrer" className="mb-3 inline-block text-xs text-gold">OSRS Wiki recipe ↗</a>}
                      <AlertEditor value={prefs.alerts[r.name]} hit={r.hit} onSave={(a) => prefs.setAlert(r.name, a)} />
                      {r.category === "Decanting" ? <><DecantBreakdown inputs={r.inputs} outputs={r.outputs} buy={mode.buy} sell={mode.sell} onBuy={() => toggleMode(r.name, "buy")} onSell={() => toggleMode(r.name, "sell")} /><dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs"><dt className="text-muted-foreground">Total input cost</dt><dd className="text-right font-mono">{fmt(r.cost)} gp</dd><dt className="text-muted-foreground">Total output value</dt><dd className="text-right font-mono">{fmt(r.value)} gp</dd><dt className="text-muted-foreground">GE tax (2%)</dt><dd className="text-right font-mono">−{fmt(r.tax)} gp</dd><dt className="font-semibold">Net profit / batch</dt><dd className={`text-right font-mono font-semibold ${pos ? "text-up" : "text-down"}`}>{signed(r.profit)} gp</dd></dl></> : <div className="grid gap-4 md:grid-cols-2">
                        <Panel title="Inputs" patient={mode.buy} onToggle={() => toggleMode(r.name, "buy")} lines={r.inputs} verb="Buy" footer={[["Total Input Cost", fmt(r.cost) + " gp"], ...(r.extra ? [[r.extra.label, fmt(r.extra.gp) + " gp"] as [string, string]] : [])]} />
                        <Panel title="Outputs" patient={mode.sell} onToggle={() => toggleMode(r.name, "sell")} lines={r.outputs} verb="Sell" footer={[["Total Output Value", fmt(r.value) + " gp"], ["Total Input Cost", "-" + fmt(r.cost) + " gp"], ["GE Tax (2%)", "-" + fmt(r.tax) + " gp"], ...(r.extra ? [[r.extra.label, "-" + fmt(r.extra.gp) + " gp"] as [string, string]] : []), ["Profit", fmt(r.profit) + " gp"]]} />
                      </div>}
                      <RecipeBatchPlanner recipe={r} size={batchSizes[r.name] ?? "1"} onSizeChange={(size) => setBatchSizes((prev) => ({ ...prev, [r.name]: size }))} />
                      </div>
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {decanting && <p className="mt-2 text-xs text-muted-foreground">*Net profit × observed 24h batch volume, limited by the quieter side. Market activity estimate, not guaranteed fills or earnings.</p>}
      <UnpricedRecipes recipes={unpriced} items={data.items} />
      <p className="mt-4 text-xs text-muted-foreground">Recipe data: <a href="https://oldschool.runescape.wiki" target="_blank" rel="noreferrer" className="text-gold">OSRS Wiki</a> · <a href="https://creativecommons.org/licenses/by-nc-sa/3.0/" target="_blank" rel="noreferrer" className="text-gold">CC BY-NC-SA 3.0</a>. Current catalogue scans GE-listed item pages; some special or conditional methods may require checking the linked Wiki page.</p>
    </main>
  );
}

function Panel({ title, lines, verb, footer, patient, onToggle }: { title: string; lines: Line[]; verb: string; footer: [string, string][]; patient: boolean; onToggle: () => void }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/50 px-3 py-2"><span className="text-xs font-semibold uppercase text-muted-foreground">{title}</span><Button size="sm" variant="ghost" aria-pressed={patient} onClick={onToggle} className="h-7 bg-gold/15 px-2 text-xs text-gold">{patient ? "Patient" : "Instant"} {verb}</Button></div>
      {lines.map((l) => (
        <div key={l.item.id} className="flex items-center gap-3 border-b border-border/60 px-4 py-2.5">
          <img src={iconUrl(l.item.icon)} alt="" className="h-9 w-9 shrink-0 object-contain" />
          <div className="min-w-0 break-words">
            <Link to="/item/$slug" params={{ slug: slugify(l.item.name) }} className="font-medium hover:text-gold">{l.item.name}</Link>
            <div className="text-sm text-muted-foreground">{verb} <b className="text-foreground">{l.qty}</b> at <b className="text-foreground">{fmt(l.price)}</b> gp each</div>
            <div className="text-xs text-muted-foreground">Daily volume: {fmt(l.item.highVol + l.item.lowVol)} · Limit {fmt(l.item.limit)}</div>
          </div>
        </div>
      ))}
      <div className="space-y-1 bg-muted/30 px-3 py-3 text-sm">
        {footer.map(([k, v], i) => (
          <div key={k} className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 ${k === "Profit" ? "border-t border-border pt-2 font-semibold" : "text-muted-foreground"}`}><span className="min-w-0 break-words">{k}</span><span className={`text-right font-mono ${k === "Profit" ? (v.startsWith("-") ? "text-down" : "text-up") : "text-foreground"}`}>{v}</span></div>
        ))}
      </div>
    </div>
  );
}

function AlertEditor({ value, hit, onSave }: { value: RecipeAlert | undefined; hit: boolean; onSave: (a: RecipeAlert | null) => void }) {
  const [p, setP] = useState(value?.minProfit?.toString() ?? "");
  const [roi, setRoi] = useState(value?.minRoi?.toString() ?? "");
  const save = () => {
    const a = { minProfit: num(p), minRoi: num(roi) };
    onSave(a);
    if (a.minProfit == null && a.minRoi == null) { toast("Alert removed"); return; }
    toast("Alert saved", { description: "You'll be notified here when this recipe crosses your threshold." });
    if (typeof Notification !== "undefined" && Notification.permission === "default") Notification.requestPermission();
  };
  const input = "w-24 max-w-full rounded-md border border-input bg-card px-2 py-1 font-mono text-xs outline-none focus:ring-2 focus:ring-ring";
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3 px-1 py-2.5 text-xs text-muted-foreground" onClick={(e) => e.stopPropagation()}>
      <Bell className="h-4 w-4 text-gold" /><span className="font-semibold text-foreground">Alert me when</span>
      <label className="flex items-center gap-1.5">profit ≥ <input inputMode="numeric" value={p} onChange={(e) => setP(e.target.value)} placeholder="gp" className={input} /></label>
      <span>and</span>
      <label className="flex items-center gap-1.5">ROI ≥ <input inputMode="decimal" value={roi} onChange={(e) => setRoi(e.target.value)} placeholder="%" className={input} /></label>
      <Button variant="ghost" onClick={save} className="rounded-md bg-gold/15 px-3 py-1 font-medium text-gold hover:bg-gold/25">Save alert</Button>
      {value && <Button variant="ghost" onClick={() => { setP(""); setRoi(""); onSave(null); toast("Alert removed"); }} className="hover:text-foreground">Remove</Button>}
      {value && <span className={hit ? "text-up" : ""}>{hit ? "● Threshold met" : "Waiting for threshold"}</span>}
    </div>
  );
}


function DecantBreakdown({ inputs, outputs, buy, sell, onBuy, onSell }: { inputs: Line[]; outputs: Line[]; buy: boolean; sell: boolean; onBuy: () => void; onSell: () => void }) {
  return <div className="overflow-x-auto rounded-md border border-border"><table className="w-full text-xs"><thead className="bg-muted/50 text-left text-muted-foreground"><tr><th className="px-2 py-2">Item</th><th className="px-2 text-right">Qty</th><th className="px-2 text-right">Each / gp</th><th className="px-2 text-right">24h vol</th></tr></thead><tbody>{[{ lines: inputs, patient: buy, toggle: onBuy, verb: "Buy" }, { lines: outputs, patient: sell, toggle: onSell, verb: "Sell" }].map(({ lines, patient, toggle, verb }) => <Fragment key={verb}><tr className="border-t border-border bg-muted/20"><td colSpan={4} className="px-2 py-1"><Button size="sm" variant="ghost" aria-pressed={patient} onClick={toggle} className="text-gold">{patient ? "Patient" : "Instant"} {verb}</Button></td></tr>{lines.map((l) => <tr key={l.item.id} className="border-t border-border/60"><td className="px-2 py-3"><Link to="/item/$slug" params={{ slug: slugify(l.item.name) }} className="flex items-center gap-2 hover:text-gold"><img src={iconUrl(l.item.icon)} alt="" className="h-7 w-7 shrink-0 object-contain" /><span>{l.item.name}</span></Link></td><td className="px-2 text-right font-mono">{l.qty}</td><td className="px-2 text-right font-mono">{fmt(l.price)}</td><td className="px-2 text-right font-mono">{fmt(l.item.highVol + l.item.lowVol)}</td></tr>)}</Fragment>)}</tbody></table></div>;
}
