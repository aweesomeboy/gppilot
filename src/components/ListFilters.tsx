import { SlidersHorizontal, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { emptyFilters, type ListFilters as FilterState } from "@/lib/list-filters";

export type FilterField = { key: string; label: string; unit?: string };

export function ListFilters({ value, onChange, fields, skills, count, showProfitable = true }: {
  value: FilterState; onChange: (value: FilterState) => void; fields: FilterField[]; skills?: string[]; count: number; showProfitable?: boolean;
}) {
  const active = Object.values(value.ranges).filter((r) => r.min.trim() || r.max.trim()).length + Number(showProfitable && value.profitable) + Number(value.membership !== "all") + Number(value.skill !== "all");
  return <details className="mb-3 border-y border-border py-3" open>
    <summary className="cursor-pointer text-sm font-medium text-foreground"><SlidersHorizontal className="mr-2 inline h-4 w-4 text-gold" />Filters {active > 0 && <span className="text-gold">· {active} active</span>}<span className="ml-3 text-xs font-normal text-muted-foreground">{count.toLocaleString()} results</span></summary>
    <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
      <label className="flex items-center gap-2">Membership<select aria-label="Membership" value={value.membership} onChange={(e) => onChange({ ...value, membership: e.target.value })} className="rounded-md border border-input bg-card px-2 py-2"><option value="all">All</option><option value="f2p">F2P only</option><option value="p2p">Members only</option></select></label>
      {skills && <label className="flex items-center gap-2">Skill<select aria-label="Skill" value={value.skill} onChange={(e) => onChange({ ...value, skill: e.target.value })} className="rounded-md border border-input bg-card px-2 py-2"><option value="all">All skills</option>{skills.map((s) => <option key={s}>{s}</option>)}</select></label>}
      {showProfitable && <label className="flex items-center gap-2"><input type="checkbox" checked={value.profitable} onChange={(e) => onChange({ ...value, profitable: e.target.checked })} className="accent-gold" />Profitable only</label>}
      <Button size="sm" variant="ghost" onClick={() => onChange(emptyFilters())}><RotateCcw className="mr-1 h-3.5 w-3.5" />Reset filters</Button>
    </div>
    <div className="mt-3 grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
      {fields.map(({ key, label, unit }) => <fieldset key={key} className="min-w-0"><legend className="mb-1 text-xs text-muted-foreground">{label}{unit && ` (${unit})`}</legend><div className="flex items-center gap-2">{(["min", "max"] as const).map((side) => <input key={side} type="number" step="any" aria-label={`${side === "min" ? "Minimum" : "Maximum"} ${label}`} placeholder={side === "min" ? "Min" : "Max"} value={value.ranges[key]?.[side] ?? ""} onChange={(e) => onChange({ ...value, ranges: { ...value.ranges, [key]: { min: value.ranges[key]?.min ?? "", max: value.ranges[key]?.max ?? "", [side]: e.target.value } } })} className="w-full min-w-0 rounded-md border border-input bg-card px-2 py-1.5 font-mono text-xs text-foreground outline-none focus:ring-2 focus:ring-ring" />)}</div></fieldset>)}
    </div>
  </details>;
}